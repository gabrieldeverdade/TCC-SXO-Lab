import os from 'node:os';
import crypto from 'node:crypto';

export const SAMPLER_VERSION = 'cpu-delta-v1.1.0';
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function cpuSnapshot() {
  return os.cpus().reduce((sum, cpu) => {
    const total = Object.values(cpu.times).reduce((acc, value) => acc + value, 0);
    return { idle: sum.idle + cpu.times.idle, total: sum.total + total };
  }, { idle: 0, total: 0 });
}

export async function sampleCpu({ intervalMs = 1000, now = () => Date.now(), wait = sleep } = {}) {
  const startedAtMs = now();
  const before = cpuSnapshot();
  await wait(intervalMs);
  const after = cpuSnapshot();
  const endedAtMs = now();
  const totalDelta = after.total - before.total;
  const idleDelta = after.idle - before.idle;
  const valuePct = totalDelta > 0 ? 100 * (1 - idleDelta / totalDelta) : Number.NaN;
  return {
    startedAtUtc: new Date(startedAtMs).toISOString(),
    endedAtUtc: new Date(endedAtMs).toISOString(),
    durationMs: endedAtMs - startedAtMs,
    valuePct
  };
}

export async function collectCpuSamples(count, options = {}) {
  const samples = [];
  for (let index = 0; index < count; index += 1) {
    samples.push(await (options.sample ?? sampleCpu)(options));
  }
  return samples;
}

export function median(values) {
  if (!values.length) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function nearestRank(values, percentile) {
  if (!values.length || percentile <= 0 || percentile > 1) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(percentile * sorted.length) - 1];
}

export function sampleIsValid(sample, config) {
  return Number.isFinite(sample?.valuePct) && sample.valuePct >= 0 && sample.valuePct <= 100 &&
    Number.isFinite(sample.durationMs) &&
    sample.durationMs >= config.minimumSampleDurationMs &&
    sample.durationMs <= config.maximumSampleDurationMs &&
    typeof sample.startedAtUtc === 'string' && typeof sample.endedAtUtc === 'string';
}

export function summarizeBaseline(samples, startState, endState, config) {
  const reasons = [];
  if (samples.length !== config.baselineSampleCount) reasons.push('BASELINE_SAMPLE_COUNT');
  const invalidSamples = samples.map((sample, index) => sampleIsValid(sample, config) ? null : index + 1).filter(Boolean);
  if (invalidSamples.length) reasons.push('BASELINE_INVALID_SAMPLE_DURATION_OR_VALUE');
  const windows = [];
  if (!reasons.length) {
    for (let offset = 0; offset < samples.length; offset += config.windowSampleCount) {
      const values = samples.slice(offset, offset + config.windowSampleCount).map((sample) => sample.valuePct);
      windows.push(values.reduce((sum, value) => sum + value, 0) / values.length);
    }
  }
  if (windows.length !== config.baselineWindowCount && !reasons.includes('BASELINE_SAMPLE_COUNT')) {
    reasons.push('BASELINE_WINDOW_COUNT');
  }
  const B = windows.length === config.baselineWindowCount ? median(windows) : null;
  const P95 = samples.length === config.baselineSampleCount && !invalidSamples.length
    ? nearestRank(samples.map((sample) => sample.valuePct), 0.95) : null;
  const BStart = windows.length === config.baselineWindowCount ? median(windows.slice(0, 15)) : null;
  const BEnd = windows.length === config.baselineWindowCount ? median(windows.slice(15, 30)) : null;
  const halfDifferencePoints = BStart === null ? null : Math.abs(BStart - BEnd);
  if (B !== null && !(B < config.baselineMaximumMeanPct)) reasons.push('BASELINE_MEAN_CAP');
  if (P95 !== null && !(P95 < config.baselineMaximumP95Pct)) reasons.push('BASELINE_P95_CAP');
  if (halfDifferencePoints !== null && !(halfDifferencePoints <= config.maximumHalfDifferencePoints)) reasons.push('BASELINE_UNSTABLE_HALVES');
  if (!startState?.powerConnected || !endState?.powerConnected) reasons.push('BASELINE_NOT_ON_AC');
  if (startState?.powerPlanId?.toLowerCase() !== config.expectedPowerPlanId.toLowerCase() ||
      endState?.powerPlanId?.toLowerCase() !== config.expectedPowerPlanId.toLowerCase()) reasons.push('BASELINE_POWER_PLAN');
  if (startState?.powerConnected !== endState?.powerConnected || startState?.powerPlanId !== endState?.powerPlanId) {
    reasons.push('BASELINE_POWER_STATE_CHANGED');
  }
  if (startState?.bootId !== endState?.bootId) reasons.push('BASELINE_BOOT_CHANGED');
  const forbidden = new Set(config.forbiddenConcurrentProcesses.map((name) => name.toLowerCase()));
  const heavyStart = (startState?.processes ?? []).filter((item) => forbidden.has(item.name.toLowerCase()));
  const heavyEnd = (endState?.processes ?? []).filter((item) => forbidden.has(item.name.toLowerCase()));
  if (heavyStart.length || heavyEnd.length) reasons.push('BASELINE_CONCURRENT_PROCESS');
  const stableNames = config.observedBackgroundProcesses.map((name) => name.toLowerCase());
  const counts = (state) => Object.fromEntries(stableNames.map((name) => [name,
    (state?.processes ?? []).filter((item) => item.name.toLowerCase() === name).reduce((n, item) => n + item.count, 0)]));
  if (JSON.stringify(counts(startState)) !== JSON.stringify(counts(endState))) reasons.push('BASELINE_PROCESS_LIST_CHANGED');
  const TMean = B === null ? null : Math.min(B + config.meanMarginPoints, config.meanAbsoluteCapPct);
  const TPeak = P95 === null ? null : Math.min(P95 + config.peakMarginPoints, config.peakAbsoluteCapPct);
  return {
    status: reasons.length ? 'invalid' : 'valid', invalidReasons: [...new Set(reasons)], invalidSampleIndexes: invalidSamples,
    windowMeansPct: windows, B, P95, BStart, BEnd, halfDifferencePoints, TMean, TPeak
  };
}

export function evaluatePreflightWindow(samples, baseline, config) {
  const valid = samples.length === config.windowSampleCount && samples.every((sample) => sampleIsValid(sample, config));
  const mean = valid ? samples.reduce((sum, sample) => sum + sample.valuePct, 0) / samples.length : null;
  const peak = valid ? Math.max(...samples.map((sample) => sample.valuePct)) : null;
  return { valid, mean, peak, decision: valid && mean < baseline.TMean && peak < baseline.TPeak ? 'pass' : 'fail' };
}

export function assessBaselineApplicability(manifest, state, config, nowMs = Date.now(), runtimeNodeVersion = process.version) {
  const reasons = [];
  if (manifest?.status !== 'valid') reasons.push('BASELINE_INVALID');
  if (manifest?.amendmentSha256 !== config.amendmentSha256) reasons.push('BASELINE_AMENDMENT_CHANGED');
  if (manifest?.sampler?.version !== SAMPLER_VERSION) reasons.push('BASELINE_SAMPLER_CHANGED');
  if (config.runtimeSamplerSha256 && manifest?.sampler?.sha256 !== config.runtimeSamplerSha256) reasons.push('BASELINE_SAMPLER_CHANGED');
  if (manifest?.environment?.nodeVersion !== config.nodeVersion || runtimeNodeVersion !== config.nodeVersion) reasons.push('BASELINE_NODE_CHANGED');
  if (manifest?.operationalState?.end?.bootId !== state?.bootId) reasons.push('BASELINE_REBOOTED');
  if (manifest?.operationalState?.end?.latestResumeUtc !== state?.latestResumeUtc) reasons.push('BASELINE_SUSPEND_OR_RESUME');
  if (!state?.powerConnected) reasons.push('BASELINE_POWER_DISCONNECTED');
  if (state?.powerPlanId?.toLowerCase() !== config.expectedPowerPlanId.toLowerCase() ||
      manifest?.operationalState?.end?.powerPlanId?.toLowerCase() !== state?.powerPlanId?.toLowerCase()) reasons.push('BASELINE_POWER_PLAN_CHANGED');
  const endedMs = Date.parse(manifest?.endedAtUtc);
  if (!Number.isFinite(endedMs) || nowMs - endedMs > config.baselineMaximumAgeHours * 3600_000 || nowMs < endedMs) reasons.push('BASELINE_EXPIRED');
  return { applicable: reasons.length === 0, reasons };
}

export async function runPreflight({ baseline, config, collectWindow, beforeAttempt, onAttempt }) {
  const attempts = [];
  for (let attempt = 1; attempt <= config.maximumPreflightWindows; attempt += 1) {
    if (beforeAttempt) await beforeAttempt(attempt);
    const samples = await collectWindow(attempt);
    const result = evaluatePreflightWindow(samples, baseline, config);
    const entry = { attempt, ...result, samples };
    attempts.push(entry);
    if (onAttempt) await onAttempt(entry);
    if (result.decision === 'pass') return { decision: 'pass', selectedAttempt: attempt, ...result, attempts };
  }
  const error = Object.assign(new Error('PREFLIGHT_CPU_TIMEOUT: nenhuma das 15 janelas passou'), {
    code: 'PREFLIGHT_CPU_TIMEOUT', attempts
  });
  throw error;
}

export function samplesSha256(samples) {
  return crypto.createHash('sha256').update(JSON.stringify(samples)).digest('hex');
}
