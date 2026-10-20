import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import net from 'node:net';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  SAMPLER_VERSION, collectCpuSamples, sampleCpu, samplesSha256,
  summarizeBaseline, evaluateProcessCompatibility
} from './cpu-preflight.mjs';
import { captureOperationalState } from './operational-state.mjs';
import { inspectRuntime, verifiedCommit } from './runtime-integrity.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sha256 = (body) => crypto.createHash('sha256').update(body).digest('hex');

export async function writeBaselineManifest(target, manifest) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
}

export async function createBaseline({ config, samples, startState, endState, runtime = null, trigger = 'initial-v1.1', now = new Date() }) {
  const amendment = await fs.readFile(path.join(root, 'docs/emenda-metodologica-v1.1.md'));
  if (sha256(amendment) !== config.amendmentSha256) throw new Error('AMENDMENT_HASH_MISMATCH');
  const sampler = await fs.readFile(path.join(root, 'experiment/runner/cpu-preflight.mjs'));
  const summary = summarizeBaseline(samples, startState, endState, config);
  const gitCommit = runtime?.appCommit ?? verifiedCommit(root);
  const baselineId = `cpu-v1.1-${now.toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(4).toString('hex')}`;
  return {
    schemaVersion: '1.0', amendmentVersion: '1.1', amendmentSha256: config.amendmentSha256,
    baselineId, status: summary.status, invalidReasons: summary.invalidReasons,
    startedAtUtc: samples[0]?.startedAtUtc ?? startState.capturedAtUtc,
    endedAtUtc: samples.at(-1)?.endedAtUtc ?? endState.capturedAtUtc,
    trigger, appCommit: gitCommit, environmentId: runtime?.environmentId ?? null,
    sampler: { version: SAMPLER_VERSION, sha256: sha256(sampler), formula: '100 * (1 - deltaIdle / deltaTotal)', nominalIntervalMs: config.sampleIntervalMs },
    environment: { nodeVersion: process.version, platform: `${os.type()} ${os.release()}`, cpuModel: os.cpus()[0]?.model ?? null,
      logicalProcessors: os.cpus().length, ramGiB: os.totalmem() / 1024 ** 3 },
    operationalState: { start: startState, end: endState },
    processEvaluation: summary.processEvaluation,
    samples: { count: samples.length, percentileMethod: 'nearest-rank', p95Rank: 570, sha256: samplesSha256(samples), values: samples },
    statistics: { windowCount: summary.windowMeansPct.length, windowSize: config.windowSampleCount,
      windowMeansPct: summary.windowMeansPct, B: summary.B, P95: summary.P95, BStart: summary.BStart,
      BEnd: summary.BEnd, halfDifferencePoints: summary.halfDifferencePoints },
    thresholds: { meanFormula: 'min(B + 5, 25)', peakFormula: 'min(P95 + 10, 40)', TMean: summary.TMean, TPeak: summary.TPeak },
    validityChecks: { expectedSamples: config.baselineSampleCount, invalidSampleIndexes: summary.invalidSampleIndexes,
      meanStrictlyBelow25: summary.B !== null && summary.B < 25, p95StrictlyBelow40: summary.P95 !== null && summary.P95 < 40,
      halfDifferenceAtMost3: summary.halfDifferencePoints !== null && summary.halfDifferencePoints <= 3,
      energyAndPlanStable: !summary.invalidReasons.some((reason) => reason.includes('POWER') || reason.includes('AC')),
      processListCompatible: summary.processEvaluation.compatible }
  };
}

async function portIsOpen(port) {
  return await new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.setTimeout(500);
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('timeout', () => { socket.destroy(); resolve(false); });
    socket.once('error', () => resolve(false));
  });
}

async function main() {
  const config = JSON.parse(await fs.readFile(path.join(root, 'experiment/config/preflight-v1.1.json'), 'utf8'));
  if (process.version !== config.nodeVersion) throw new Error(`NODE_VERSION_MISMATCH: ${process.version}`);
  const runtime = await inspectRuntime(root, { requireFreeze: true });
  const startState = captureOperationalState();
  const processEvaluation = evaluateProcessCompatibility(startState, startState, config);
  const preconditionReasons = [];
  if (!startState.powerConnected) preconditionReasons.push('BASELINE_NOT_ON_AC');
  if (startState.powerPlanId.toLowerCase() !== config.expectedPowerPlanId.toLowerCase()) preconditionReasons.push('BASELINE_POWER_PLAN');
  if (processEvaluation.forbiddenPresentStart.length) preconditionReasons.push('BASELINE_RELEVANT_PROCESS_PRESENT');
  if (await portIsOpen(4173)) preconditionReasons.push('BASELINE_EXPERIMENTAL_SERVER_RUNNING');
  const samples = preconditionReasons.length ? [] : await collectCpuSamples(config.baselineSampleCount, {
    intervalMs: config.sampleIntervalMs, sample: sampleCpu
  });
  const endState = captureOperationalState();
  const manifest = await createBaseline({ config, samples, startState, endState, runtime,
    trigger: 'post-environment-or-boot-calibration-v1.1' });
  manifest.invalidReasons = [...new Set([...manifest.invalidReasons, ...preconditionReasons])];
  if (manifest.invalidReasons.length) manifest.status = 'invalid';
  const target = path.join(root, 'experiment/manifests/cpu-baselines', `${manifest.baselineId}.json`);
  await writeBaselineManifest(target, manifest);
  console.log(JSON.stringify({ baselineId: manifest.baselineId, status: manifest.status, invalidReasons: manifest.invalidReasons,
    B: manifest.statistics.B, P95: manifest.statistics.P95, TMean: manifest.thresholds.TMean,
    TPeak: manifest.thresholds.TPeak, manifest: path.relative(root, target).replaceAll('\\', '/') }, null, 2));
  if (manifest.status !== 'valid') process.exitCode = 2;
}

if (import.meta.url === `file:///${process.argv[1]?.replaceAll('\\', '/')}`) main().catch((error) => { console.error(error.stack || error); process.exitCode = 1; });
