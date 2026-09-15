import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadRunSchema, validateRunRecord } from './schema-validator.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const sha256 = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');
const requiredMetrics = [
  'lcp_ms', 'cls', 'fcp_ms', 'tbt_ms', 'speed_index_ms',
  'performance_score_0_1', 'performance_score_points'
];

export async function validateSmoke() {
  const rows = (await fs.readFile(path.join(root, 'data/smoke/runs.jsonl'), 'utf8'))
    .trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
  const sessions = new Map();
  for (const row of rows) {
    if (!sessions.has(row.session_id)) sessions.set(row.session_id, []);
    sessions.get(row.session_id).push(row);
  }
  const completeSessions = [...sessions.entries()].filter(([, values]) =>
    values.length === 4 &&
    ['R', 'L', 'D', 'J'].every((variant) => values.some((item) => item.variant === variant))
  );
  if (!completeSessions.length) throw new Error('Nenhuma sessão smoke completa com R/L/D/J');
  const preflightCompliantSessions = completeSessions.filter(([, values]) =>
    values.every((row) => row.status === 'valid' &&
      row.preflight_cpu_mean_pct < 10 && row.preflight_cpu_max_pct < 25)
  );
  if (!preflightCompliantSessions.length) {
    throw new Error('Nenhuma sessão smoke completa dentro dos limites de CPU');
  }
  const [preflightEvidenceSessionId, preflightEvidenceRows] = preflightCompliantSessions.at(-1);
  preflightEvidenceRows.sort((a, b) => a.position - b.position);
  for (const [index, row] of preflightEvidenceRows.entries()) {
    if (index > 0 && row.gap_before_run_s < 30) {
      throw new Error(`${row.run_id}: evidência de preflight com intervalo inferior a 30 s`);
    }
  }
  const [sessionId, selected] = completeSessions.at(-1);
  if (new Set(selected.map((row) => row.app_commit)).size !== 1) {
    throw new Error(`${sessionId}: mais de um app_commit`);
  }
  const schema = await loadRunSchema(path.join(root, 'experiment/config/run.schema.json'));
  selected.sort((a, b) => a.position - b.position);
  for (const [index, row] of selected.entries()) {
    const schemaErrors = validateRunRecord(row, schema);
    if (schemaErrors.length) throw new Error(`${row.run_id}: schema: ${schemaErrors.join(', ')}`);
    if (row.status !== 'valid') throw new Error(`${row.run_id}: status não válido`);
    for (const field of requiredMetrics) {
      if (!Number.isFinite(row[field])) throw new Error(`${row.run_id}: ${field} ausente`);
    }
    if (row.preflight_cpu_mean_pct >= 10 || row.preflight_cpu_max_pct >= 25) {
      const expectedWarning = 'DEVELOPMENT_SMOKE_PREFLIGHT_OVERRIDE: métricas não elegíveis para piloto/main';
      if (!row.warnings.includes(expectedWarning)) {
        throw new Error(`${row.run_id}: preflight fora do limite sem marca de diagnóstico`);
      }
    }
    if (index > 0 && row.gap_before_run_s < 30) throw new Error(`${row.run_id}: intervalo inferior a 30 s`);
    if (row.final_dom_check !== 'pass' || row.script_init_count !== 1 || row.app_ready !== true) {
      throw new Error(`${row.run_id}: QA pós-captura inválido`);
    }
    for (const field of ['lhr_path', 'html_report_path', 'trace_path', 'devtools_log_path', 'sidecar_path', 'artifacts_manifest_path']) {
      if (!row[field]) throw new Error(`${row.run_id}: ${field} ausente`);
      await fs.access(path.join(root, row[field]));
    }
    const lhr = JSON.parse(await fs.readFile(path.join(root, row.lhr_path), 'utf8'));
    const trace = JSON.parse(await fs.readFile(path.join(root, row.trace_path), 'utf8'));
    const sidecar = JSON.parse(await fs.readFile(path.join(root, row.sidecar_path), 'utf8'));
    JSON.parse(await fs.readFile(path.join(root, row.devtools_log_path), 'utf8'));
    if (sidecar.source !== undefined || sidecar.url !== row.final_url ||
        sidecar.readyState !== 'complete' || sidecar.hero?.complete !== true ||
        sidecar.expectedText !== true || sidecar.appReady !== true ||
        sidecar.finalDomCheck !== 'pass' || sidecar.scriptInitCount !== 1 ||
        sidecar.scrollX !== 0 || sidecar.scrollY !== 0) {
      throw new Error(`${row.run_id}: leitura ao vivo do DOM pós-captura inválida`);
    }
    if (lhr.lighthouseVersion !== '13.4.1') throw new Error('Versão Lighthouse divergente');
    const settings = lhr.configSettings;
    const expected = {
      throttlingMethod: 'devtools', maxWaitForFcp: 30000, maxWaitForLoad: 45000,
      pauseAfterFcpMs: 5250, pauseAfterLoadMs: 5250,
      networkQuietThresholdMs: 5250, cpuQuietThresholdMs: 5250,
      formFactor: 'mobile', locale: 'en-US'
    };
    for (const [field, value] of Object.entries(expected)) {
      if (settings[field] !== value) throw new Error(`${row.run_id}: config ${field} divergente`);
    }
    const screen = settings.screenEmulation;
    if (screen.width !== 412 || screen.height !== 823 || screen.deviceScaleFactor !== 1.75 ||
        screen.mobile !== true || screen.disabled !== false) throw new Error('Emulação de tela divergente');
    const throttling = settings.throttling;
    if (throttling.cpuSlowdownMultiplier !== 4 || throttling.requestLatencyMs !== 562.5 ||
        throttling.downloadThroughputKbps !== 1474.56 || throttling.uploadThroughputKbps !== 675) {
      throw new Error('Parâmetros de throttling divergentes');
    }
    if (settings.auditMode !== false || settings.gatherMode !== false ||
        JSON.stringify(settings.onlyCategories) !== '["performance"]') {
      throw new Error('Modo/categorias Lighthouse divergentes');
    }
    if (!(trace.traceEvents || Array.isArray(trace))) throw new Error('Trace JSON inválido');
    const requestsPath = path.join(root, path.dirname(row.lhr_path), 'resource_requests.jsonl');
    const requests = (await fs.readFile(requestsPath, 'utf8')).trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
    for (const request of requests) {
      if (!request.url || request.url.startsWith('data:')) continue;
      if (new URL(request.url).origin !== 'http://127.0.0.1:4173') {
        throw new Error(`${row.run_id}: recurso externo ${request.url}`);
      }
    }
    const manifest = JSON.parse(await fs.readFile(path.join(root, row.artifacts_manifest_path), 'utf8'));
    for (const artifact of manifest.files) {
      const body = await fs.readFile(path.join(root, artifact.path));
      if (body.length !== artifact.bytes || sha256(body) !== artifact.sha256) {
        throw new Error(`${row.run_id}: hash de artefato divergente`);
      }
    }
  }
  return {
    status: 'pass',
    sessionId,
    preflightEvidenceSessionId,
    developmentOverrideUsed: selected.some((row) => row.warnings.length > 0),
    runs: selected.map((row) => row.run_id),
    variants: selected.map((row) => row.variant),
    note: 'Métricas verificadas apenas quanto a presença/validade operacional; sem interpretação científica.'
  };
}

if (import.meta.url === `file:///${process.argv[1]?.replaceAll('\\', '/')}`) {
  const result = await validateSmoke();
  await fs.writeFile(
    path.join(root, 'experiment/manifests/smoke-validation.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), ...result }, null, 2) + '\n'
  );
  console.log(JSON.stringify(result, null, 2));
}
