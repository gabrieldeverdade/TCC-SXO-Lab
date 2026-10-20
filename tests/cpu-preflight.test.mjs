import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  SAMPLER_VERSION, median, nearestRank, summarizeBaseline, evaluatePreflightWindow,
  assessBaselineApplicability, runPreflight, samplesSha256, evaluateProcessCompatibility
} from '../experiment/runner/cpu-preflight.mjs';
import { writeBaselineManifest } from '../experiment/runner/run-cpu-baseline.mjs';
import { assertPreflightBypassAllowed } from '../experiment/runner/phase-guard.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(await fs.readFile(path.join(root, 'experiment/config/preflight-v1.1.json'), 'utf8'));
const sample = (valuePct, index = 0, durationMs = 1000) => ({
  startedAtUtc: new Date(1_700_000_000_000 + index * 1000).toISOString(),
  endedAtUtc: new Date(1_700_000_001_000 + index * 1000).toISOString(), durationMs, valuePct
});
const state = (overrides = {}) => ({ capturedAtUtc: '2026-09-15T12:00:00.000Z', bootId: '2026-09-15T10:00:00.000Z',
  latestResumeUtc: null, powerConnected: true, batteryPercent: 100,
  powerPlanId: config.expectedPowerPlanId, powerPlanName: config.expectedPowerPlanName, processes: [], ...overrides });
const stableSamples = (value = 15) => Array.from({ length: 600 }, (_, index) => sample(value, index));

test('baseline exige 600 amostras e produz exatamente 30 janelas', () => {
  const result = summarizeBaseline(stableSamples(), state(), state(), config);
  assert.equal(result.status, 'valid');
  assert.equal(result.windowMeansPct.length, 30);
  assert.equal(summarizeBaseline(stableSamples().slice(0, 599), state(), state(), config).status, 'invalid');
});

test('mediana par e P95 nearest-rank usam posições normativas', () => {
  assert.equal(median(Array.from({ length: 30 }, (_, index) => index + 1)), 15.5);
  assert.equal(nearestRank(Array.from({ length: 600 }, (_, index) => index + 1), 0.95), 570);
});

test('limiares derivados respeitam tetos de 25 e 40 por cento', () => {
  const samples = stableSamples(24);
  for (let index = 569; index < 600; index += 1) samples[index] = sample(39, index);
  const result = summarizeBaseline(samples, state(), state(), config);
  assert.equal(result.TMean, 25);
  assert.equal(result.TPeak, 40);
});

test('comparações do preflight são estritas nos dois limites', () => {
  const baseline = { TMean: 20, TPeak: 30 };
  assert.equal(evaluatePreflightWindow(Array.from({ length: 20 }, (_, i) => sample(19, i)), baseline, config).decision, 'pass');
  assert.equal(evaluatePreflightWindow(Array.from({ length: 20 }, (_, i) => sample(20, i)), baseline, config).decision, 'fail');
  const peakEqual = Array.from({ length: 20 }, (_, i) => sample(i === 19 ? 30 : 10, i));
  assert.equal(evaluatePreflightWindow(peakEqual, baseline, config).decision, 'fail');
});

test('baseline instável, incompleto e com duração inválida é recusado', () => {
  const unstable = Array.from({ length: 600 }, (_, index) => sample(index < 300 ? 10 : 20, index));
  assert.ok(summarizeBaseline(unstable, state(), state(), config).invalidReasons.includes('BASELINE_UNSTABLE_HALVES'));
  assert.ok(summarizeBaseline(stableSamples().slice(1), state(), state(), config).invalidReasons.includes('BASELINE_SAMPLE_COUNT'));
  const invalidDuration = stableSamples(); invalidDuration[42] = sample(15, 42, 799);
  assert.ok(summarizeBaseline(invalidDuration, state(), state(), config).invalidReasons.includes('BASELINE_INVALID_SAMPLE_DURATION_OR_VALUE'));
});

test('preflight passa na primeira janela ou em janela posterior', async () => {
  const pass = Array.from({ length: 20 }, (_, i) => sample(10, i));
  const fail = Array.from({ length: 20 }, (_, i) => sample(30, i));
  let calls = 0;
  const first = await runPreflight({ baseline: { TMean: 20, TPeak: 40 }, config, collectWindow: async () => { calls += 1; return pass; } });
  assert.equal(first.selectedAttempt, 1); assert.equal(calls, 1);
  calls = 0;
  const later = await runPreflight({ baseline: { TMean: 20, TPeak: 40 }, config,
    collectWindow: async () => { calls += 1; return calls < 3 ? fail : pass; } });
  assert.equal(later.selectedAttempt, 3); assert.equal(calls, 3);
});

test('timeout ocorre exatamente após 15 janelas, sem 16ª ou recalibração', async () => {
  let windows = 0; let navigations = 0; let recalibrations = 0;
  await assert.rejects(() => runPreflight({ baseline: { TMean: 20, TPeak: 40 }, config,
    collectWindow: async () => { windows += 1; return Array.from({ length: 20 }, (_, i) => sample(30, i)); },
    onAttempt: async () => {}, beforeAttempt: async () => { recalibrations += 0; }
  }), (error) => error.code === 'PREFLIGHT_CPU_TIMEOUT' && error.attempts.length === 15);
  assert.equal(windows, 15); assert.equal(navigations, 0); assert.equal(recalibrations, 0);
});

test('baseline invalida por reboot, retomada, energia, plano e expiração', () => {
  const endedAtUtc = '2026-09-15T12:00:00.000Z';
  const manifest = { status: 'valid', amendmentSha256: config.amendmentSha256,
    sampler: { version: SAMPLER_VERSION }, environment: { nodeVersion: config.nodeVersion }, endedAtUtc,
    operationalState: { end: state() } };
  const now = Date.parse(endedAtUtc) + 1000;
  const assess = (current, time = now) => assessBaselineApplicability(manifest, current, config, time, config.nodeVersion);
  assert.equal(assess(state()).applicable, true);
  assert.ok(assess(state({ bootId: 'other' })).reasons.includes('BASELINE_REBOOTED'));
  assert.ok(assess(state({ latestResumeUtc: '2026-09-15T12:01:00Z' })).reasons.includes('BASELINE_SUSPEND_OR_RESUME'));
  assert.ok(assess(state({ powerConnected: false })).reasons.includes('BASELINE_POWER_DISCONNECTED'));
  assert.ok(assess(state({ powerPlanId: 'other' })).reasons.includes('BASELINE_POWER_PLAN_CHANGED'));
  assert.ok(assess(state(), now + 25 * 3600_000).reasons.includes('BASELINE_EXPIRED'));
  assert.ok(assessBaselineApplicability(manifest, state(), { ...config, runtimeSamplerSha256: 'changed' }, now, config.nodeVersion).reasons.includes('BASELINE_SAMPLER_CHANGED'));
});

test('serialização é exclusiva, preserva baseline inválido e hash das amostras', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'sxo-baseline-'));
  const target = path.join(directory, 'invalid.json');
  const samples = stableSamples().slice(0, 599);
  const manifest = { baselineId: 'invalid', status: 'invalid', invalidReasons: ['BASELINE_SAMPLE_COUNT'], samples: { values: samples, sha256: samplesSha256(samples) } };
  try {
    await writeBaselineManifest(target, manifest);
    await assert.rejects(() => writeBaselineManifest(target, manifest), (error) => error.code === 'EEXIST');
    const saved = JSON.parse(await fs.readFile(target, 'utf8'));
    assert.equal(saved.status, 'invalid');
    assert.equal(samplesSha256(saved.samples.values), saved.samples.sha256);
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
});

test('bypass é rejeitado prospectivamente para qualquer coleta v1.1', () => {
  assert.doesNotThrow(() => assertPreflightBypassAllowed(false));
  assert.throws(() => assertPreflightBypassAllowed(true), /PREFLIGHT_BYPASS_FORBIDDEN_V1_1/);
});

test('módulo de CPU permanece isolado de Lighthouse e métricas de desfecho', async () => {
  const source = await fs.readFile(path.join(root, 'experiment/runner/cpu-preflight.mjs'), 'utf8');
  for (const forbidden of ['lighthouse', 'lcp_ms', 'cls', 'performance_score']) assert.equal(source.toLowerCase().includes(forbidden), false);
});

test('processos transitórios do Windows podem aparecer ou desaparecer', () => {
  const start = state({ processes: [{ name: 'RuntimeBroker', count: 7 }, { name: 'SearchFilterHost', count: 2 }] });
  const end = state({ processes: [{ name: 'RuntimeBroker', count: 5 }, { name: 'WmiPrvSE', count: 3 }, { name: 'TiWorker', count: 1 }] });
  const result = evaluateProcessCompatibility(start, end, config);
  assert.equal(result.compatible, true);
  assert.deepEqual(result.relevantCountDifferences, []);
  assert.equal(result.ignoredTransientDifferences.length, 4);
});

test('navegador de usuário torna o baseline incompatível', () => {
  const result = evaluateProcessCompatibility(state(), state({ processes: [{ name: 'chrome', count: 4 }] }), config);
  assert.equal(result.compatible, false);
  assert.deepEqual(result.forbiddenPresentEnd, [{ name: 'chrome', count: 4 }]);
});

test('Spotify torna o baseline incompatível', () => {
  const result = evaluateProcessCompatibility(state({ processes: [{ name: 'SpotifyLauncher', count: 1 }] }), state(), config);
  assert.equal(result.compatible, false);
  assert.deepEqual(result.forbiddenPresentStart, [{ name: 'SpotifyLauncher', count: 1 }]);
});

test('IDE torna o baseline incompatível', () => {
  const result = evaluateProcessCompatibility(state(), state({ processes: [{ name: 'Code', count: 6 }] }), config);
  assert.equal(result.compatible, false);
  assert.deepEqual(result.forbiddenPresentEnd, [{ name: 'Code', count: 6 }]);
});

test('mudança de contagem de processo relevante invalida o baseline', () => {
  const start = state({ processes: [{ name: 'vmcompute', count: 1 }] });
  const end = state({ processes: [{ name: 'vmcompute', count: 2 }] });
  const result = evaluateProcessCompatibility(start, end, config);
  assert.equal(result.compatible, false);
  assert.deepEqual(result.relevantCountDifferences, [{ pattern: 'vmcompute', startCount: 1, endCount: 2, delta: 1 }]);
});

test('uma instância Node do próprio runner não invalida o baseline', () => {
  const runner = state({ runnerProcessName: 'node', processes: [{ name: 'node', count: 1 }] });
  assert.equal(evaluateProcessCompatibility(runner, runner, config).compatible, true);
  const externalNode = state({ runnerProcessName: 'node', processes: [{ name: 'node', count: 2 }] });
  assert.equal(evaluateProcessCompatibility(externalNode, externalNode, config).compatible, false);
});

test('prazo monotônico inclui overhead e recusa janela que termina depois de 300 segundos', async () => {
  let elapsed = 0; let windows = 0;
  await assert.rejects(() => runPreflight({ config, baseline: { TMean: 20, TPeak: 40 }, clock: () => elapsed,
    beforeAttempt: async (attempt) => { if (attempt > 1) elapsed += 1000; },
    collectWindow: async () => { windows += 1; elapsed += 20_000;
      return Array.from({ length: 20 }, (_, i) => sample(windows === 15 ? 10 : 30, i)); }
  }), (error) => error.code === 'PREFLIGHT_CPU_TIMEOUT' && error.attempts.at(-1).deadlineReached);
  assert.equal(windows, 15);
});

test('janela parcial no timeout nunca libera navegação nem encurta sampler', async () => {
  const shortTestConfig = { ...config, maximumPreflightSeconds: 0.01 };
  const reported = [];
  await assert.rejects(() => runPreflight({ config: shortTestConfig, baseline: { TMean: 20, TPeak: 40 },
    collectWindow: async (_attempt, controls) => {
      controls.onSample(sample(1));
      await new Promise((resolve) => setTimeout(resolve, 30));
      return Array.from({ length: 20 }, (_, i) => sample(1, i));
    }, onAttempt: async (entry) => { reported.push(entry); }
  }), /PREFLIGHT_CPU_TIMEOUT/);
  assert.equal(reported.length, 1); assert.equal(reported[0].samples.length, 1);
  assert.equal(reported[0].decision, 'fail');
});
