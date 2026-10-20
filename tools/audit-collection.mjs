import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadRunSchema, validateRunRecord } from '../experiment/validation/schema-validator.mjs';

// Read-only inspection: never launches Chrome, changes records or computes p-values.
const root = path.resolve(import.meta.dirname, '..');
const phase = process.argv.find((arg) => arg.startsWith('--phase='))?.split('=')[1] ?? 'pilot';
if (!['pilot', 'main'].includes(phase)) throw new Error('Use --phase=pilot ou --phase=main');
const read = (file) => fs.readFile(path.join(root, file), 'utf8');
const json = async (file) => JSON.parse((await read(file)).replace(/^\uFEFF/, ''));
const jsonl = async (file) => (await read(file)).split(/\r?\n/).filter(Boolean).map(JSON.parse);
const sha = (body) => crypto.createHash('sha256').update(body).digest('hex');
const hash = async (file) => sha(await fs.readFile(path.join(root, file)));
const rows = await jsonl(`data/${phase}/runs.jsonl`);
const schema = await loadRunSchema(path.join(root, 'experiment/config/run.schema.json'));
const schedule = await json(`experiment/randomization/${phase}.json`);
const freeze = await json('experiment/manifests/freeze.json');
const issues = [];
const warnings = [];
const requireThat = (condition, runId, detail) => { if (!condition) issues.push({ runId, detail }); };
const expectedSettings = (await import('../experiment/config/lighthouse.config.cjs')).default.settings;
const groups = new Map();
const ids = new Set();
const lcp = [];
const durations = [];
let artifactFilesChecked = 0;
let rawBytesChecked = 0;
let emptyAppCommits = 0;
let layoutEvents = 0;
let positiveLayoutEvents = 0;
let forcedTreeKills = 0;
const assetHash = await hash('experiment/manifests/image-assets.json');
const configHash = await hash('experiment/config/lighthouse.config.cjs');
const toolchain = await json('experiment/manifests/toolchain.json');
const environmentId = phase === 'pilot' ? sha(Buffer.from(JSON.stringify(toolchain))).slice(0, 16)
  : (await json(freeze.environmentManifestPath)).environmentId;
const versions = { node_version: toolchain.tools.node.version, chrome_version: toolchain.tools.chrome.version,
  lighthouse_version: toolchain.tools.lighthouse.version, python_version: toolchain.tools.python.version,
  numpy_version: toolchain.tools.numpy.version, scipy_version: toolchain.tools.scipy.version };

for (const row of rows) {
  const id = row.run_id;
  requireThat(!ids.has(id), id, 'run_id duplicado'); ids.add(id);
  const schemaErrors = validateRunRecord(row, schema);
  requireThat(!schemaErrors.length, id, `schema: ${schemaErrors.join(', ')}`);
  if (!groups.has(row.attempt_block_id)) groups.set(row.attempt_block_id, []);
  groups.get(row.attempt_block_id).push(row);
  if (!row.app_commit) emptyAppCommits += 1;
  if (row.status === 'not_run') continue;
  if (row.status === 'invalid') {
    requireThat(!!row.failure_code && !!row.evidence_path, id, 'falha sem motivo ou evidência');
    if (row.evidence_path) {
      try { await fs.access(path.join(root, row.evidence_path)); } catch { issues.push({ runId: id, detail: 'evidência de falha ausente' }); }
    }
    continue;
  }
  requireThat(row.phase === phase, id, 'fase divergente');
  if (phase === 'main' && row.block_status === 'complete') {
    requireThat(row.primary_included === true, id, 'bloco main completo não marcado para inclusão');
  }
  requireThat(row.asset_manifest_sha256 === assetHash, id, 'manifesto de assets diferente');
  requireThat(row.config_sha256 === configHash, id, 'configuração diferente');
  requireThat(row.environment_id === environmentId, id, 'environment_id diferente');
  for (const [key, value] of Object.entries(versions)) requireThat(row[key] === value, id, `${key} divergente`);
  requireThat(row.preflight_decision === 'pass' && row.preflight_cpu_mean_pct < row.preflight_T_mean_pct &&
    row.preflight_cpu_max_pct < row.preflight_T_peak_pct, id, 'preflight reprovado');
  requireThat(row.preflight_window_attempt >= 1 && row.preflight_window_attempt <= 15, id, 'tentativas de preflight');
  requireThat(row.gap_before_run_s === null || row.gap_before_run_s >= 30, id, 'intervalo menor que 30 s');
  const baseline = await json(`experiment/manifests/cpu-baselines/${row.baseline_id}.json`);
  requireThat(baseline.status === 'valid' && row.baseline_B_pct === baseline.statistics.B &&
    row.baseline_P95_pct === baseline.statistics.P95 && row.preflight_T_mean_pct === baseline.thresholds.TMean &&
    row.preflight_T_peak_pct === baseline.thresholds.TPeak, id, 'referência de baseline divergente');
  requireThat(Date.parse(row.started_at_utc) >= Date.parse(baseline.endedAtUtc) &&
    Date.parse(row.started_at_utc) - Date.parse(baseline.endedAtUtc) <= 86400_000, id, 'baseline temporalmente inválido');
  const manifest = await json(row.artifacts_manifest_path);
  for (const artifact of manifest.files) {
    try {
      const body = await fs.readFile(path.join(root, artifact.path));
      requireThat(body.length === artifact.bytes && sha(body) === artifact.sha256, id, `integridade: ${artifact.path}`);
      artifactFilesChecked += 1; rawBytesChecked += body.length;
    } catch (error) { issues.push({ runId: id, detail: `arquivo ausente: ${artifact.path}: ${error.code}` }); }
  }
  for (const key of ['lhr_path', 'html_report_path', 'trace_path', 'devtools_log_path', 'sidecar_path']) {
    try { await fs.access(path.join(root, row[key])); } catch { issues.push({ runId: id, detail: `${key} ausente` }); }
  }
  const lhr = await json(row.lhr_path);
  const metricAudits = { lcp_ms: 'largest-contentful-paint', cls: 'cumulative-layout-shift',
    fcp_ms: 'first-contentful-paint', tbt_ms: 'total-blocking-time', speed_index_ms: 'speed-index' };
  for (const [key, audit] of Object.entries(metricAudits)) {
    requireThat(Number.isFinite(row[key]) && row[key] === lhr.audits[audit]?.numericValue, id, `${key} != numericValue`);
  }
  requireThat(row.performance_score_0_1 === lhr.categories.performance.score &&
    row.performance_score_points === 100 * lhr.categories.performance.score, id, 'score divergente');
  requireThat(lhr.lighthouseVersion === '13.4.1', id, 'versão Lighthouse efetiva divergente');
  for (const [key, value] of Object.entries(expectedSettings)) {
    requireThat(JSON.stringify(lhr.configSettings[key]) === JSON.stringify(value), id, `config efetiva: ${key}`);
  }
  const sidecar = await json(row.sidecar_path);
  requireThat(sidecar.finalDomCheck === 'pass' && sidecar.appReady === true && sidecar.scriptInitCount === 1 &&
    sidecar.hero?.complete === true && sidecar.scrollX === 0 && sidecar.scrollY === 0, id, 'sidecar inválido');
  requireThat(sidecar.hero?.loading === (row.variant === 'L' ? 'lazy' : 'eager'), id, 'atributo loading');
  requireThat(row.variant === 'D' ? sidecar.hero.width === null && sidecar.hero.height === null :
    sidecar.hero.width === '1200' && sidecar.hero.height === '900', id, 'dimensões de tratamento');
  const runDir = path.dirname(row.lhr_path);
  const orphan = await json(`${runDir}/orphan-check.json`);
  requireThat(orphan.rootStillRunning === false && orphan.profileRemoved === true, id, 'processo ou perfil remanescente');
  if (orphan.forcedTreeKill) forcedTreeKills += 1;
  const requests = await jsonl(`${runDir}/resource_requests.jsonl`);
  requireThat(requests.filter((item) => item.url && !item.url.startsWith('data:')).every((item) =>
    new URL(item.url).origin === 'http://127.0.0.1:4173'), id, 'recurso externo');
  const trace = await json(row.trace_path);
  const events = trace.traceEvents ?? trace;
  const candidates = events.filter((event) => event.name === 'largestContentfulPaint::Candidate' &&
    event.args?.data?.isMainFrame !== false);
  const last = candidates.at(-1)?.args?.data;
  const insightNodes = lhr.audits['lcp-breakdown-insight']?.details?.items ?? [];
  const node = insightNodes.find((item) => item.type === 'node');
  const heroFromTrace = last?.type === 'image' && /product-hero/.test(last?.nodeName ?? '');
  const heroFromLhr = /product-hero/.test(node?.selector ?? '') && /hero-front\.jpg/.test(node?.snippet ?? '');
  lcp.push({ runId: id, variant: row.variant, finalNodeName: last?.nodeName ?? null,
    finalType: last?.type ?? null, finalArea: last?.size ?? null,
    lhrSelector: node?.selector ?? null, heroFromTrace, heroFromLhr,
    archivedField: row.lcp_is_hero, source: 'raw trace nodeName + Lighthouse lcp-breakdown-insight' });
  const shifts = events.filter((event) => event.name === 'LayoutShift');
  layoutEvents += shifts.length;
  positiveLayoutEvents += shifts.filter((event) => event.args?.data?.score > 0 && !event.args?.data?.had_recent_input).length;
  durations.push((Date.parse(row.ended_at_utc) - Date.parse(row.started_at_utc)) / 1000);
}

let completeBlocks = 0;
for (const [attemptId, values] of groups) {
  const block = schedule.blocks.find((item) => item.attempt_block_id === attemptId);
  const ordered = [...values].sort((a, b) => a.position - b.position);
  requireThat(!!block, attemptId, 'tentativa fora do cronograma');
  if (block) for (const row of ordered) {
    requireThat(row.variant === block.sequence[row.position - 1] && row.permutation_index === block.permutation_index &&
      row.randomization_seed === schedule.randomization_seed, row.run_id, 'ordem/randomização divergente');
  }
  if (values.length === 4 && new Set(values.map((row) => row.variant)).size === 4 &&
    values.every((row) => row.status === 'valid' && row.block_status === 'complete')) completeBlocks += 1;
}
if (emptyAppCommits) warnings.push(`${emptyAppCommits} registros têm app_commit vazio; preservar e documentar, sem preenchimento retroativo`);
const target = phase === 'pilot' ? 12 : freeze.sampleSizeBlocks;
if (!Number.isInteger(target)) issues.push({ detail: 'N main ausente no freeze; não pode declarar conclusão' });
const identityCounts = Object.fromEntries(['R', 'L', 'D', 'J'].map((variant) => [variant,
  lcp.filter((row) => row.variant === variant && row.heroFromTrace && row.heroFromLhr).length]));
const report = {
  auditedAtUtc: new Date().toISOString(), phase,
  status: issues.length ? 'FAIL' : completeBlocks === target ? 'COMPLETE' : 'INCOMPLETE',
  rows: rows.length, validAudits: rows.filter((row) => row.status === 'valid').length,
  completeBlocks, attemptedBlocks: groups.size, targetBlocks: target ?? null,
  sessions: [...new Set(rows.map((row) => row.session_id))], artifactFilesChecked, rawBytesChecked,
  artifactManifestCount: rows.filter((row) => row.status !== 'not_run').length,
  assetManifestSha256: assetHash, configSha256: configHash, environmentId, versions,
  emptyAppCommits, heroLcpConfirmed: identityCounts, lcpDerivedEvidence: lcp,
  layoutEvents, positiveLayoutEvents, forcedTreeKills,
  auditDurationSeconds: durations.length ? { mean: durations.reduce((a, b) => a + b, 0) / durations.length,
    minimum: Math.min(...durations), maximum: Math.max(...durations) } : null,
  warnings, issues
};
const output = process.argv.find((arg) => arg.startsWith('--output='))?.slice(9);
if (output) {
  const targetPath = path.resolve(root, output);
  if (!targetPath.startsWith(path.join(root, 'results') + path.sep)) throw new Error('Saída deve ficar em results/');
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(targetPath, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
}
console.log(JSON.stringify({ ...report, lcpDerivedEvidence: `${lcp.length} linhas disponíveis no arquivo de saída` }, null, 2));
if (report.status !== 'COMPLETE') process.exitCode = 2;
