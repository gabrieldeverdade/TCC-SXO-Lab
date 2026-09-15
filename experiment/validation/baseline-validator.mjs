import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { SAMPLER_VERSION, samplesSha256, summarizeBaseline } from '../runner/cpu-preflight.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sha256 = (body) => crypto.createHash('sha256').update(body).digest('hex');

export async function validateBaseline(baselineId) {
  if (!/^[a-zA-Z0-9_.-]+$/.test(baselineId)) throw new Error('baseline_id inválido');
  const config = JSON.parse(await fs.readFile(path.join(root, 'experiment/config/preflight-v1.1.json'), 'utf8'));
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'experiment/manifests/cpu-baselines', `${baselineId}.json`), 'utf8'));
  if (manifest.baselineId !== baselineId) throw new Error('baseline_id divergente');
  if (manifest.amendmentSha256 !== config.amendmentSha256) throw new Error('hash da emenda divergente');
  if (manifest.sampler.version !== SAMPLER_VERSION) throw new Error('versão do sampler divergente');
  const samplerHash = sha256(await fs.readFile(path.join(root, 'experiment/runner/cpu-preflight.mjs')));
  if (manifest.sampler.sha256 !== samplerHash) throw new Error('hash do sampler divergente');
  if (samplesSha256(manifest.samples.values) !== manifest.samples.sha256) throw new Error('hash das amostras divergente');
  const summary = summarizeBaseline(manifest.samples.values, manifest.operationalState.start, manifest.operationalState.end, config);
  const expected = {
    status: summary.status, invalidReasons: summary.invalidReasons, count: manifest.samples.values.length,
    windowMeansPct: summary.windowMeansPct, B: summary.B, P95: summary.P95, BStart: summary.BStart,
    BEnd: summary.BEnd, halfDifferencePoints: summary.halfDifferencePoints, TMean: summary.TMean, TPeak: summary.TPeak,
    processEvaluation: summary.processEvaluation
  };
  const observed = {
    status: manifest.status, invalidReasons: manifest.invalidReasons, count: manifest.samples.count,
    windowMeansPct: manifest.statistics.windowMeansPct, B: manifest.statistics.B, P95: manifest.statistics.P95,
    BStart: manifest.statistics.BStart, BEnd: manifest.statistics.BEnd,
    halfDifferencePoints: manifest.statistics.halfDifferencePoints,
    TMean: manifest.thresholds.TMean, TPeak: manifest.thresholds.TPeak,
    processEvaluation: manifest.processEvaluation
  };
  if (JSON.stringify(observed) !== JSON.stringify(expected)) throw new Error('estatísticas ou status do baseline divergentes');
  return { status: 'pass', baselineId, sampleCount: manifest.samples.count,
    windowCount: manifest.statistics.windowMeansPct.length, sampleSha256: manifest.samples.sha256,
    samplerSha256: manifest.sampler.sha256, B: manifest.statistics.B, P95: manifest.statistics.P95,
    TMean: manifest.thresholds.TMean, TPeak: manifest.thresholds.TPeak };
}

if (import.meta.url === `file:///${process.argv[1]?.replaceAll('\\', '/')}`) {
  const baselineId = process.argv.find((arg) => arg.startsWith('--baseline-id='))?.slice('--baseline-id='.length);
  if (!baselineId) throw new Error('--baseline-id é obrigatório');
  console.log(JSON.stringify(await validateBaseline(baselineId), null, 2));
}
