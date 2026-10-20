import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { startServer } from '../../app/server/server.mjs';
import { assertPhaseAllowed, phaseDataDirectory, assertPhaseIsolation, assertPreflightBypassAllowed } from './phase-guard.mjs';
import { extractArtifacts, validateCentralMetrics } from './extract-artifacts.mjs';
import { runFunctionalQa, runGeometricQa } from '../validation/browser-qa.mjs';
import { collectCpuSamples, sampleCpu, runPreflight, assessBaselineApplicability, evaluateProcessCompatibility } from './cpu-preflight.mjs';
import { captureOperationalState } from './operational-state.mjs';
import { inspectRuntime } from './runtime-integrity.mjs';
import { CollectionJournal, collectionState, runPersistentCollection } from './collection-state.mjs';
import { appendUniqueRecord, appendUniqueCsv, acquireCollectionLock } from './record-store.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const options = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const [key, value = 'true'] = arg.replace(/^--/, '').split('=');
  return [key, value];
}));
const phase = options.phase;
const chromeExe = path.join(root, '.tools/chrome/chrome.exe');
const nodeExe = path.join(root, '.tools/node/node.exe');
const lighthouseCli = path.join(root, 'node_modules/lighthouse/cli/index.js');
const configPath = path.join(root, 'experiment/config/lighthouse.config.cjs');
const profilesRoot = path.join(root, '.tools/profiles');
const expectedResources = new Set([
  '/R.html', '/L.html', '/D.html', '/J.html',
  '/assets/product.css', '/assets/product.js', '/assets/hero-front.jpg',
  '/assets/side.jpg', '/assets/back.jpg', '/assets/compartments.jpg'
]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');
let preflightConfig = null;
let activeBaseline = null;
let executionContext = null;
let stopRequested = false;

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function appendOperationalPreflight(eventId, entry) {
  const directory = path.join(root, 'experiment/manifests/preflight-events');
  await fs.mkdir(directory, { recursive: true });
  await fs.appendFile(path.join(directory, `${eventId}.jsonl`), JSON.stringify(entry) + '\n');
}

async function preflight(previousEndedAt, auditPhase, plan) {
  const preparedAt = Date.now();
  const waitMs = previousEndedAt
    ? Math.max(0, preflightConfig.firstAuditPreparationSeconds * 1000 - (preparedAt - previousEndedAt))
    : preflightConfig.firstAuditPreparationSeconds * 1000;
  if (waitMs) await sleep(waitMs);
  const eventId = `${auditPhase}-${plan.run_id.replace(/[^a-zA-Z0-9_-]/g, '_')}-${Date.now()}`;
  let lastOperationalState = null;
  try {
    const result = await runPreflight({
      baseline: activeBaseline.thresholds,
      config: preflightConfig,
      beforeAttempt: async () => {
        if (stopRequested || (phase === 'main' && fsSync.existsSync(path.join(root, 'data/operational/main/stop.request')))) {
          throw Object.assign(new Error('COLLECTION_STOPPED'), { code: 'COLLECTION_STOPPED' });
        }
        lastOperationalState = captureOperationalState();
        const applicability = assessBaselineApplicability(activeBaseline, lastOperationalState, preflightConfig);
        const processes = evaluateProcessCompatibility(activeBaseline.operationalState.end, lastOperationalState, preflightConfig);
        if (!processes.compatible) applicability.reasons.push('BASELINE_RELEVANT_PROCESSES_CHANGED');
        applicability.applicable = applicability.applicable && processes.compatible;
        if (!applicability.applicable) {
          throw Object.assign(new Error(`BASELINE_NOT_APPLICABLE: ${applicability.reasons.join(', ')}`), {
            code: 'BASELINE_NOT_APPLICABLE'
          });
        }
      },
      collectWindow: (_attempt, controls) => collectCpuSamples(preflightConfig.windowSampleCount, {
        intervalMs: preflightConfig.sampleIntervalMs, sample: sampleCpu, ...controls
      }),
      onAttempt: (entry) => appendOperationalPreflight(eventId, {
        recordedAtUtc: new Date().toISOString(), eventId, phase: auditPhase, runId: plan.run_id,
        baselineId: activeBaseline.baselineId, TMean: activeBaseline.thresholds.TMean,
        TPeak: activeBaseline.thresholds.TPeak, ...entry
      })
    });
    const gap = previousEndedAt ? (Date.now() - previousEndedAt) / 1000 : null;
    return { mean: result.mean, max: result.peak, samples: result.attempts.at(-1).samples,
      gap, attempt: result.selectedAttempt, decision: result.decision, attempts: result.attempts, eventId,
      operationalState: lastOperationalState };
  } catch (error) {
    await appendOperationalPreflight(eventId, {
      recordedAtUtc: new Date().toISOString(), eventId, phase: auditPhase, runId: plan.run_id,
      baselineId: activeBaseline.baselineId,
      decision: error.code === 'PREFLIGHT_CPU_TIMEOUT' ? 'timeout' : 'blocked',
      failureCode: error.code ?? 'PREFLIGHT_ERROR'
    });
    throw error;
  }
}

async function waitForChrome(port, child) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Chrome encerrou antes do DevTools: ${child.exitCode}`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) return await response.json();
    } catch {}
    await sleep(100);
  }
  throw new Error('Chrome DevTools endpoint timeout');
}

async function runProcess(command, args, { timeoutMs, cwd, env = process.env, onSpawn }) {
  const child = spawn(command, args, { cwd, env, windowsHide: true });
  if (onSpawn) child.once('spawn', onSpawn);
  const stdout = [];
  const stderr = [];
  child.stdout.on('data', (chunk) => stdout.push(chunk));
  child.stderr.on('data', (chunk) => stderr.push(chunk));
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill('SIGKILL');
  }, timeoutMs);
  const exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code));
  });
  clearTimeout(timer);
  return {
    exitCode: exitCode ?? -1,
    timedOut,
    stdout: Buffer.concat(stdout).toString('utf8'),
    stderr: Buffer.concat(stderr).toString('utf8')
  };
}

async function postCaptureQa(port, variant) {
  try {
    const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}` });
    const pages = await browser.pages();
    const page = pages.find((candidate) => candidate.url().endsWith(`/${variant}.html`));
    if (!page) throw new Error('Página auditada não encontrada');
    const sidecar = await page.evaluate(() => {
      const hero = document.getElementById('product-hero');
      const marks = performance.getEntriesByType('mark').map((entry) => ({ name: entry.name, startTime: entry.startTime }));
      return {
        url: location.href,
        title: document.title,
        hero: hero ? {
          src: new URL(hero.src).pathname,
          loading: hero.getAttribute('loading'),
          width: hero.getAttribute('width'),
          height: hero.getAttribute('height'),
          complete: hero.complete
        } : null,
        scriptInitCount: marks.filter((entry) => entry.name === 'product-js-initialization-complete').length,
        marks,
        scrollX,
        scrollY,
        readyState: document.readyState,
        expectedText: document.getElementById('product-title')?.textContent === 'Mochila Urbana 20 L',
        appReady: marks.some((entry) => entry.name === 'product-js-initialization-complete')
      };
    });
    browser.disconnect();
    sidecar.finalDomCheck = sidecar.hero?.complete && sidecar.expectedText &&
      sidecar.scriptInitCount === 1 && sidecar.scrollX === 0 && sidecar.scrollY === 0
      ? 'pass'
      : 'fail';
    return sidecar;
  } catch (error) {
    return { appReady: null, scriptInitCount: null, finalDomCheck: 'unavailable', error: error.message };
  }
}

async function locateArtifacts(runDir) {
  const names = await fs.readdir(runDir);
  const jsonFiles = names.filter((name) => name.endsWith('.json'));
  const lhr = [];
  for (const name of jsonFiles.filter((name) => !name.includes('trace') && !name.includes('devtoolslog') && !name.includes('args') && !name.includes('config') && !name.includes('sidecar') && !name.includes('manifest'))) {
    try {
      const parsed = JSON.parse(await fs.readFile(path.join(runDir, name), 'utf8'));
      if (parsed.lighthouseVersion && parsed.audits) lhr.push(name);
    } catch {}
  }
  return {
    lhr: lhr[0] ? path.join(runDir, lhr[0]) : null,
    html: names.find((name) => name.endsWith('.html')) ? path.join(runDir, names.find((name) => name.endsWith('.html'))) : null,
    trace: names.find((name) => name.endsWith('.trace.json')) ? path.join(runDir, names.find((name) => name.endsWith('.trace.json'))) : null,
    devtools: names.find((name) => name.endsWith('.devtoolslog.json')) ? path.join(runDir, names.find((name) => name.endsWith('.devtoolslog.json'))) : null
  };
}

async function relative(target) {
  return target ? path.relative(root, target).replaceAll('\\', '/') : null;
}

async function manifestArtifacts(runDir) {
  const files = [];
  for (const name of await fs.readdir(runDir)) {
    const target = path.join(runDir, name);
    const stat = await fs.stat(target);
    if (stat.isFile() && name !== 'artifacts-manifest.json') {
      const body = await fs.readFile(target);
      files.push({ path: await relative(target), bytes: body.length, sha256: sha256(body) });
    }
  }
  const target = path.join(runDir, 'artifacts-manifest.json');
  await fs.writeFile(target, JSON.stringify({ generatedAt: new Date().toISOString(), files }, null, 2) + '\n');
  return target;
}

function csvCell(value) {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

async function appendRecord(record) {
  const directory = phaseDataDirectory(root, record.phase);
  assertPhaseIsolation(record.phase, directory + path.sep + 'runs.jsonl');
  await fs.mkdir(directory, { recursive: true });
  const schema = JSON.parse(await fs.readFile(path.join(root, 'experiment/config/run.schema.json'), 'utf8'));
  appendUniqueRecord(directory, record, schema);
}

async function runAudit(plan, httpLog, auditPhase = phase, lifecycle = {}) {
  executionContext = await inspectRuntime(root, { requireFreeze: phase === 'main' });
  const pre = await preflight(runAudit.previousEndedAt, auditPhase, plan);
  if (stopRequested || (phase === 'main' && fsSync.existsSync(path.join(root, 'data/operational/main/stop.request')))) {
    throw Object.assign(new Error('COLLECTION_STOPPED'), { code: 'COLLECTION_STOPPED' });
  }
  lifecycle.prepared?.({
    app_commit: executionContext.appCommit, environment_id: executionContext.environmentId,
    baseline_id: activeBaseline.baselineId, baseline_B_pct: activeBaseline.statistics.B,
    baseline_P95_pct: activeBaseline.statistics.P95, preflight_T_mean_pct: activeBaseline.thresholds.TMean,
    preflight_T_peak_pct: activeBaseline.thresholds.TPeak, preflight_window_attempt: pre.attempt,
    preflight_decision: pre.decision, preflight_cpu_mean_pct: pre.mean, preflight_cpu_max_pct: pre.max,
    started_at_utc: new Date().toISOString()
  });
  const started = new Date();
  const safeRunId = plan.run_id.replace(/[^a-zA-Z0-9_-]/g, '_');
  const runDir = path.join(root, 'data/raw', auditPhase, safeRunId);
  assertPhaseIsolation(auditPhase, runDir);
  await fs.mkdir(path.dirname(runDir), { recursive: true });
  await fs.mkdir(runDir, { recursive: false });
  await fs.mkdir(profilesRoot, { recursive: true });
  const profile = await fs.mkdtemp(path.join(profilesRoot, `${safeRunId}-`));
  const debugPort = await freePort();
  const chromeArgs = [
    '--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--disable-default-apps', '--disable-extensions', '--no-sandbox', 'about:blank'
  ];
  const chromeStart = Date.now();
  const chrome = spawn(chromeExe, chromeArgs, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const chromeStdout = [];
  const chromeStderr = [];
  chrome.stdout.on('data', (chunk) => chromeStdout.push(chunk));
  chrome.stderr.on('data', (chunk) => chromeStderr.push(chunk));
  let sidecar = null;
  let cli = null;
  let extraction = null;
  let artifacts = {};
  const httpStart = httpLog.length;
  const outputPrefix = path.join(runDir, 'lighthouse');
  const url = `http://127.0.0.1:4173/${plan.variant}.html`;
  const cliArgs = [
    lighthouseCli, url, `--port=${debugPort}`, `--config-path=${configPath}`,
    '--output=json', '--output=html', `--output-path=${outputPrefix}`,
    '--save-assets', '--locale=en-US', '--quiet'
  ];
  const keepPageModule = path.join(root, 'experiment/runner/keep-audited-page.mjs');
  const cliEnvironment = {
    ...process.env,
    NODE_OPTIONS: [
      process.env.NODE_OPTIONS,
      `--import=${new URL(`file:///${keepPageModule.replaceAll('\\', '/')}`).href}`
    ].filter(Boolean).join(' ')
  };
  await fs.writeFile(path.join(runDir, 'lighthouse-args.json'), JSON.stringify({
    executable: '.tools/node/node.exe',
    arguments: cliArgs.map((arg) => path.isAbsolute(arg) ? path.relative(root, arg).replaceAll('\\', '/') : arg),
    chromeExecutable: '.tools/chrome/chrome.exe',
    chromeArguments: chromeArgs.map((arg) => arg.startsWith('--user-data-dir=') ? '--user-data-dir=<fresh-profile>' : arg),
    debugPort,
    nodeOptions: '--import=experiment/runner/keep-audited-page.mjs'
  }, null, 2) + '\n');
  await fs.copyFile(configPath, path.join(runDir, 'intended-lighthouse.config.cjs'));
  let failureCode = null;
  let failureDetail = null;
  let forcedTreeKill = false;
  try {
    await waitForChrome(debugPort, chrome);
    cli = await runProcess(nodeExe, cliArgs, { timeoutMs: 120_000, cwd: root, env: cliEnvironment,
      onSpawn: () => lifecycle.navigation?.() });
    await fs.writeFile(path.join(runDir, 'lighthouse.stdout.txt'), cli.stdout);
    await fs.writeFile(path.join(runDir, 'lighthouse.stderr.txt'), cli.stderr);
    sidecar = await postCaptureQa(debugPort, plan.variant);
    await fs.writeFile(path.join(runDir, 'post-capture-sidecar.json'), JSON.stringify(sidecar, null, 2) + '\n');
    artifacts = await locateArtifacts(runDir);
    if (cli.timedOut) throw Object.assign(new Error('Lighthouse CLI excedeu 120 s'), { code: 'LIGHTHOUSE_TIMEOUT' });
    if (cli.exitCode !== 0) throw Object.assign(new Error(`Lighthouse CLI exit ${cli.exitCode}`), { code: 'LIGHTHOUSE_EXIT' });
    if (!artifacts.lhr || !artifacts.html || !artifacts.trace || !artifacts.devtools) {
      throw Object.assign(new Error('Artefatos obrigatórios ausentes'), { code: 'MISSING_ARTIFACT' });
    }
    extraction = await extractArtifacts({
      lhrPath: artifacts.lhr,
      tracePath: artifacts.trace,
      devtoolsLogPath: artifacts.devtools
    });
    if (sidecar.finalDomCheck === 'unavailable') {
      const servedPaths = extraction.requests
        .map((item) => {
          try { return new URL(item.url).pathname; } catch { return null; }
        })
        .filter(Boolean);
      const expectedDocument = servedPaths.includes(`/${plan.variant}.html`);
      const appReady = extraction.diagnostics.script_init_count === 1;
      sidecar = {
        ...sidecar,
        source: 'post-capture Lighthouse trace, DevTools log and LHR',
        appReady,
        scriptInitCount: extraction.diagnostics.script_init_count,
        finalDomCheck: expectedDocument && appReady && extraction.diagnostics.document_http_status === 200
          ? 'pass'
          : 'fail',
        servedPaths
      };
      await fs.writeFile(path.join(runDir, 'post-capture-sidecar.json'), JSON.stringify(sidecar, null, 2) + '\n');
    }
    await fs.writeFile(path.join(runDir, 'resolved-lighthouse-config.json'), JSON.stringify(extraction.lhr.configSettings, null, 2) + '\n');
    for (const [name, rows] of [
      ['resource_requests.jsonl', extraction.requests],
      ['lcp_candidates.jsonl', extraction.lcpCandidates],
      ['layout_shifts.jsonl', extraction.layoutShifts]
    ]) {
      const serialized = rows.map((row) => JSON.stringify({ run_id: plan.run_id, ...row })).join('\n') + (rows.length ? '\n' : '');
      await fs.writeFile(path.join(runDir, name), serialized);
      const phaseDirectory = phaseDataDirectory(root, auditPhase);
      const aggregatePath = path.join(phaseDirectory, name);
      assertPhaseIsolation(auditPhase, aggregatePath);
      await fs.mkdir(phaseDirectory, { recursive: true });
      if (serialized) await fs.appendFile(aggregatePath, serialized);
    }
    const invalidMetrics = validateCentralMetrics(extraction.metrics);
    if (invalidMetrics.length) throw Object.assign(new Error(`Métricas centrais inválidas: ${invalidMetrics.join(', ')}`), { code: 'INVALID_METRIC' });
    if (extraction.unexpectedRequests.length) {
      throw Object.assign(new Error(`Chamadas externas inesperadas: ${extraction.unexpectedRequests.map((item) => item.url).join(', ')}`), { code: 'UNEXPECTED_RESOURCE' });
    }
    if (sidecar.finalDomCheck !== 'pass') {
      throw Object.assign(new Error('QA pós-captura não passou'), { code: 'POST_CAPTURE_QA' });
    }
  } catch (error) {
    failureCode = error.code || 'UNEXPECTED_ERROR';
    failureDetail = error.message;
  } finally {
    if (chrome.exitCode === null) chrome.kill();
    await Promise.race([
      new Promise((resolve) => chrome.once('exit', resolve)),
      sleep(5000)
    ]);
    if (chrome.exitCode === null) {
      forcedTreeKill = true;
      spawnSync('taskkill.exe', ['/PID', String(chrome.pid), '/T', '/F'], { windowsHide: true });
      await sleep(1000);
    }
    await fs.writeFile(path.join(runDir, 'chrome.stdout.txt'), Buffer.concat(chromeStdout));
    await fs.writeFile(path.join(runDir, 'chrome.stderr.txt'), Buffer.concat(chromeStderr));
    const resolvedProfile = path.resolve(profile);
    if (!resolvedProfile.startsWith(path.resolve(profilesRoot) + path.sep)) throw new Error('Unsafe profile path');
    await fs.rm(resolvedProfile, { recursive: true, force: true });
    const rootProcessCheck = spawnSync('tasklist.exe', ['/FI', `PID eq ${chrome.pid}`, '/FO', 'CSV', '/NH'], {
      windowsHide: true,
      encoding: 'utf8'
    });
    const rootStillRunning = /chrome\.exe/i.test(rootProcessCheck.stdout || '');
    await fs.writeFile(path.join(runDir, 'orphan-check.json'), JSON.stringify({
      checkedAt: new Date().toISOString(),
      rootPid: chrome.pid,
      rootStillRunning,
      forcedTreeKill,
      profileRemoved: !fsSync.existsSync(resolvedProfile)
    }, null, 2) + '\n');
    if (rootStillRunning && !failureCode) {
      failureCode = 'ORPHAN_CHROME_PROCESS';
      failureDetail = 'O processo raiz do Chrome permaneceu após encerramento.';
    }
  }
  const ended = new Date();
  runAudit.previousEndedAt = ended.getTime();
  await fs.writeFile(path.join(runDir, 'http-requests.jsonl'), httpLog.slice(httpStart).map((row) => JSON.stringify(row)).join('\n') + '\n');

  const toolchain = executionContext.toolchain;
  const configBody = await fs.readFile(configPath);
  const imageManifestBody = await fs.readFile(path.join(root, 'experiment/manifests/image-assets.json'));
  const gitCommit = executionContext.appCommit;
  const artifactManifestPath = path.join(runDir, 'artifacts-manifest.json');
  const record = {
    schema_version: '1.0', protocol_version: '1.1', study_id: 'sxo-lab-product-page', phase: auditPhase,
    session_id: plan.session_id, planned_block_id: plan.planned_block_id,
    attempt_block_id: plan.attempt_block_id, replacement_of: plan.replacement_of ?? null,
    run_id: plan.run_id, chronological_index: plan.chronological_index,
    position: plan.position, permutation_index: plan.permutation_index, variant: plan.variant,
    randomization_seed: plan.randomization_seed, rng_algorithm: 'PCG64',
    started_at_utc: started.toISOString(), ended_at_utc: ended.toISOString(),
    requested_url: url, final_url: extraction?.diagnostics.final_url ?? null,
    origin: 'http://127.0.0.1:4173', document_http_status: extraction?.diagnostics.document_http_status ?? null,
    protocol: extraction?.diagnostics.protocol ?? null, app_commit: gitCommit,
    asset_manifest_sha256: sha256(imageManifestBody), config_sha256: sha256(configBody),
    environment_id: executionContext.environmentId,
    lighthouse_version: toolchain.tools.lighthouse.version, chrome_version: toolchain.tools.chrome.version,
    node_version: toolchain.tools.node.version, python_version: toolchain.tools.python.version,
    numpy_version: toolchain.tools.numpy.version, scipy_version: toolchain.tools.scipy.version,
    chrome_binary_sha256: toolchain.tools.chrome.sha256, os_build: executionContext.environment.definition.platform,
    cpu_model: os.cpus()[0]?.model ?? null, ram_gib: os.totalmem() / 1024 ** 3,
    form_factor: 'mobile', viewport_width_css: 412, viewport_height_css: 823, dpr: 1.75,
    user_agent: 'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Mobile Safari/537.36',
    throttling_method: 'devtools', cpu_slowdown: 4, request_latency_ms: 562.5,
    download_kbps: 1474.56, upload_kbps: 675, cache_policy: 'no-store',
    compression_manifest_id: 'gzip-level-6-build', fresh_profile: true,
    ...(extraction?.metrics ?? { lcp_ms: null, cls: null, fcp_ms: null, tbt_ms: null, speed_index_ms: null, performance_score_0_1: null, performance_score_points: null }),
    ttfb_ms: extraction?.diagnostics.ttfb_ms ?? null,
    dom_content_loaded_ms: extraction?.diagnostics.dom_content_loaded_ms ?? null,
    load_event_ms: extraction?.diagnostics.load_event_ms ?? null,
    trace_start_ms: extraction?.diagnostics.trace_start_ms ?? null,
    trace_end_ms: extraction?.diagnostics.trace_end_ms ?? null,
    trace_duration_ms: extraction?.diagnostics.trace_duration_ms ?? null,
    lcp_element_id: extraction?.diagnostics.lcp_element_id ?? null,
    lcp_backend_node_id: extraction?.diagnostics.lcp_backend_node_id ?? null,
    lcp_resource_url: extraction?.diagnostics.lcp_resource_url ?? null,
    lcp_area_css_px2: extraction?.diagnostics.lcp_area_css_px2 ?? null,
    lcp_is_hero: extraction?.diagnostics.lcp_is_hero ?? null,
    hero_candidate_seen: extraction?.diagnostics.hero_candidate_seen ?? null,
    hero_request_start_ms: extraction?.diagnostics.hero_request_start_ms ?? null,
    hero_response_start_ms: extraction?.diagnostics.hero_response_start_ms ?? null,
    hero_response_end_ms: extraction?.diagnostics.hero_response_end_ms ?? null,
    hero_initial_priority: extraction?.diagnostics.hero_initial_priority ?? null,
    hero_final_priority: extraction?.diagnostics.hero_final_priority ?? null,
    hero_transfer_bytes: extraction?.diagnostics.hero_transfer_bytes ?? null,
    total_transfer_bytes: extraction?.diagnostics.total_transfer_bytes ?? null,
    page_request_count: extraction?.diagnostics.page_request_count ?? null,
    script_request_start_ms: extraction?.diagnostics.script_request_start_ms ?? null,
    script_response_end_ms: extraction?.diagnostics.script_response_end_ms ?? null,
    script_eval_start_ms: extraction?.diagnostics.script_eval_start_ms ?? null,
    script_eval_end_ms: extraction?.diagnostics.script_eval_end_ms ?? null,
    script_init_ms: extraction?.diagnostics.script_init_ms ?? null,
    script_init_count: sidecar?.scriptInitCount ?? extraction?.diagnostics.script_init_count ?? null,
    app_ready: sidecar?.appReady ?? null, final_dom_check: sidecar?.finalDomCheck ?? 'unavailable',
    layout_shift_event_count: extraction?.diagnostics.layout_shift_event_count ?? null,
    hero_cls_evidence: extraction?.diagnostics.hero_cls_evidence ?? 'unavailable',
    benchmark_index: extraction?.diagnostics.benchmark_index ?? null,
    baseline_id: activeBaseline.baselineId,
    baseline_B_pct: activeBaseline.statistics.B, baseline_P95_pct: activeBaseline.statistics.P95,
    preflight_T_mean_pct: activeBaseline.thresholds.TMean, preflight_T_peak_pct: activeBaseline.thresholds.TPeak,
    preflight_window_attempt: pre.attempt, preflight_decision: pre.decision,
    preflight_cpu_mean_pct: pre.mean, preflight_cpu_max_pct: pre.max,
    power_connected: pre.operationalState?.powerConnected ?? null,
    power_plan_id: pre.operationalState?.powerPlanId ?? null, cpu_temp_c: null, ambient_temp_c: null,
    gap_before_run_s: pre.gap, cli_exit_code: cli?.exitCode ?? null,
    cli_wall_time_s: (ended.getTime() - chromeStart) / 1000,
    status: failureCode ? 'invalid' : 'valid', block_status: failureCode ? 'invalid' : 'complete',
    primary_included: false,
    failure_code: failureCode, failure_detail: failureDetail,
    evidence_path: failureCode ? await relative(runDir) : null,
    warnings: [
      ...(extraction?.warnings ?? [])
    ],
    diagnostic_missing_reasons: extraction?.missing ?? {},
    lhr_path: await relative(artifacts.lhr), html_report_path: await relative(artifacts.html),
    trace_path: await relative(artifacts.trace), devtools_log_path: await relative(artifacts.devtools),
    sidecar_path: await relative(path.join(runDir, 'post-capture-sidecar.json')),
    artifacts_manifest_path: await relative(artifactManifestPath)
  };
  await fs.writeFile(path.join(runDir, 'run-result.json'), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
  await manifestArtifacts(runDir);
  return record;
}
runAudit.previousEndedAt = null;

function qaPlan(variant, index, sessionId) {
  return {
    session_id: sessionId, planned_block_id: `${phase}-b001`,
    attempt_block_id: `${phase}-a001`, replacement_of: null,
    run_id: `${phase}-${variant}-001`, chronological_index: index,
    position: index, permutation_index: 0, variant,
    randomization_seed: phase === 'smoke' ? 2026091301 : 2026091302
  };
}

async function plansForSimplePhase() {
  const sessionId = `${phase}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const variants = options.variant ? [options.variant] : ['R', 'L', 'D', 'J'];
  if (variants.some((variant) => !['R', 'L', 'D', 'J'].includes(variant))) throw new Error('Variante inválida');
  return variants.map((variant, index) => ({
    ...qaPlan(variant, index + 1, sessionId),
    run_id: `${phase}-${variant}-${sessionId.replace(/[^0-9TZ-]/g, '')}`
  }));
}

function notRunRecord(plan, reason, recordPhase = phase) {
  return {
    schema_version: '1.0', protocol_version: '1.1', study_id: 'sxo-lab-product-page',
    phase: recordPhase, session_id: plan.session_id, planned_block_id: plan.planned_block_id,
    attempt_block_id: plan.attempt_block_id, replacement_of: plan.replacement_of ?? null,
    run_id: plan.run_id, chronological_index: plan.chronological_index,
    position: plan.position, permutation_index: plan.permutation_index,
    variant: plan.variant, randomization_seed: plan.randomization_seed, rng_algorithm: 'PCG64',
    baseline_id: null, baseline_B_pct: null, baseline_P95_pct: null,
    preflight_T_mean_pct: null, preflight_T_peak_pct: null,
    preflight_window_attempt: null, preflight_decision: 'not_run',
    status: 'not_run', block_status: 'interrupted', primary_included: false,
    failure_code: 'BLOCK_INTERRUPTED', failure_detail: reason,
    warnings: [], diagnostic_missing_reasons: {}
  };
}

async function appendBlockRow(values) {
  const directory = phaseDataDirectory(root, phase);
  const target = path.join(directory, 'blocks.csv');
  assertPhaseIsolation(phase, target);
  appendUniqueCsv(target, ['planned_block_id','attempt_block_id','replacement_of','planned_sequence',
    'executed_sequence','status','failure_code'], values, 'attempt_block_id');
}

async function runCollection(httpLog) {
  const schedulePath = path.join(root, 'experiment/randomization', `${phase}.json`);
  const schedule = JSON.parse(await fs.readFile(schedulePath, 'utf8'));
  const target = phase === 'pilot' ? 12 : executionContext.freeze.sampleSizeBlocks;
  const directory = path.join(root, 'data/operational', phase);
  const journalDirectory = path.join(directory, 'journal');
  const exists = fsSync.existsSync(journalDirectory);
  const officialRows = path.join(root, 'data', phase, 'runs.jsonl');
  const rawDirectory = path.join(root, 'data/raw', phase);
  if (!exists && (fsSync.existsSync(officialRows) ||
      (fsSync.existsSync(rawDirectory) && fsSync.readdirSync(rawDirectory).length))) {
    throw new Error('EXISTING_DATA_WITHOUT_JOURNAL: preservar dados; revisão necessária');
  }
  if (exists && options.resume !== 'true') throw new Error('RESUME_REQUIRED: use --resume=true');
  const release = acquireCollectionLock(directory);
  try {
    const stopFile = path.join(directory, 'stop.request');
    if (options.resume === 'true' && fsSync.existsSync(stopFile)) {
      await fs.rename(stopFile, path.join(directory, `stop-request-acknowledged-${Date.now()}.txt`));
    }
    const journal = new CollectionJournal(journalDirectory, {
      phase, target, implementationCommit: executionContext.freeze.implementationCommit,
      environmentId: executionContext.environmentId, configSha256: executionContext.configSha256,
      assetManifestSha256: executionContext.assetManifestSha256,
      scheduleSha256: sha256(await fs.readFile(schedulePath))
    });
    const interruptedRecord = async (plan, auditPhase, started, reason = 'PROCESS_INTERRUPTED', context = {}) => {
      const runDir = path.join(root, 'data/raw', auditPhase, plan.run_id);
      const saved = path.join(runDir, 'run-result.json');
      if (fsSync.existsSync(saved) && fsSync.existsSync(path.join(runDir, 'artifacts-manifest.json'))) {
        const manifest = JSON.parse(await fs.readFile(path.join(runDir, 'artifacts-manifest.json'), 'utf8'));
        for (const artifact of manifest.files) {
          const body = await fs.readFile(path.join(root, artifact.path));
          if (body.length !== artifact.bytes || sha256(body) !== artifact.sha256) throw new Error('RECOVERY_ARTIFACT_INTEGRITY_FAILED');
        }
        return JSON.parse(await fs.readFile(saved, 'utf8'));
      }
      return { ...notRunRecord(plan, reason, auditPhase), ...context, status: started ? 'invalid' : 'not_run',
        failure_code: reason, failure_detail: 'Interrupção operacional; artefatos preservados sem reconstituir métricas.',
        evidence_path: path.relative(root, runDir).replaceAll('\\', '/') };
    };
    const final = await runPersistentCollection({
      journal, schedule, phase, target,
      executeAudit: async (plan, auditPhase, lifecycle) => {
        const result = await runAudit(plan, httpLog, auditPhase, lifecycle);
        console.log(`${result.run_id}: ${result.status}`);
        return result;
      },
      publishRow: appendRecord, publishBlock: appendBlockRow, notRun: notRunRecord,
      interruptedRecord, stopRequested: () => stopRequested || fsSync.existsSync(path.join(directory, 'stop.request')),
      wait: async (ms) => {
        const deadline = Date.now() + ms;
        while (Date.now() < deadline) {
          if (stopRequested || fsSync.existsSync(stopFile)) throw Object.assign(new Error('COLLECTION_STOPPED'), { code: 'COLLECTION_STOPPED' });
          await sleep(Math.min(1000, deadline - Date.now()));
        }
      },
      integrityCheck: async () => {
        executionContext = await inspectRuntime(root, { requireFreeze: phase === 'main' });
      }
    });
    console.log(`COLLECTION_COMPLETE: ${final.completed}/${target} blocos completos`);
  } finally { release(); }
}

async function main() {
  await assertPhaseAllowed(root, phase);
  assertPreflightBypassAllowed(options['development-bypass-preflight']);
  if (['pilot', 'main'].includes(phase)) {
    const requestStop = () => { stopRequested = true; console.log('STOP_REQUESTED: aguardando término da auditoria atual e preservação do bloco.'); };
    process.on('SIGINT', requestStop);
    process.on('SIGTERM', requestStop);
  }
  if (phase !== 'qa') {
    executionContext = await inspectRuntime(root, { requireFreeze: phase === 'main' });
    preflightConfig = JSON.parse(await fs.readFile(path.join(root, 'experiment/config/preflight-v1.1.json'), 'utf8'));
    preflightConfig.runtimeSamplerSha256 = sha256(await fs.readFile(path.join(root, 'experiment/runner/cpu-preflight.mjs')));
    preflightConfig.runtimeEnvironmentId = executionContext.environmentId;
    const baselineId = options['baseline-id'];
    if (!baselineId || !/^[a-zA-Z0-9_.-]+$/.test(baselineId)) throw new Error('BASELINE_ID_REQUIRED');
    activeBaseline = JSON.parse(await fs.readFile(path.join(root, 'experiment/manifests/cpu-baselines', `${baselineId}.json`), 'utf8'));
    if (activeBaseline.baselineId !== baselineId) throw new Error('BASELINE_ID_MISMATCH');
    const applicability = assessBaselineApplicability(activeBaseline, captureOperationalState(), preflightConfig);
    if (!applicability.applicable) throw new Error(`BASELINE_NOT_APPLICABLE: ${applicability.reasons.join(', ')}`);
  }
  const httpLog = [];
  const server = await startServer((entry) => httpLog.push(entry));
  try {
    if (phase === 'qa') {
      const functional = await runFunctionalQa();
      const geometric = await runGeometricQa();
      const report = { phase: 'qa', generatedAt: new Date().toISOString(), functional, geometric };
      await fs.writeFile(path.join(root, 'data/qa/qa-report.json'), JSON.stringify(report, null, 2) + '\n');
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    if (phase === 'pilot' || phase === 'main') {
      await runCollection(httpLog);
    } else {
      const plans = await plansForSimplePhase();
      const results = [];
      for (const plan of plans) {
        const result = await runAudit(plan, httpLog, phase);
        results.push(result);
        console.log(`${result.run_id}: ${result.status}`);
      }
      const blockComplete = results.length === plans.length && results.every((item) => item.status === 'valid');
      for (const result of results) {
        result.block_status = blockComplete ? 'complete' : 'invalid';
        result.primary_included = false;
        await appendRecord(result);
      }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
