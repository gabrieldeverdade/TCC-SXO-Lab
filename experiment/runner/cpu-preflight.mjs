import os from 'node:os';
import crypto from 'node:crypto';

export const SAMPLER_VERSION = 'cpu-delta-v1.1.2';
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
    if (options.signal?.aborted) break;
    const sample = await (options.sample ?? sampleCpu)(options);
    if (options.signal?.aborted) break;
    samples.push(sample);
    options.onSample?.(sample);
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

function processPatternMatches(name, pattern) {
  const normalizedName = name.toLowerCase();
  const normalizedPattern = pattern.toLowerCase();
  return normalizedPattern.endsWith('*')
    ? normalizedName.startsWith(normalizedPattern.slice(0, -1))
    : normalizedName === normalizedPattern;
}

function rawProcessCounts(state) {
  return new Map((state?.processes ?? []).map((item) => [
    item.name.toLowerCase(), { name: item.name, count: item.count }
  ]));
}

function effectiveProcessCounts(state, policy) {
  const counts = rawProcessCounts(state);
  const runnerName = state?.runnerProcessName?.toLowerCase();
  const allowance = policy.ownRunnerAllowance?.[runnerName] ?? 0;
  if (allowance && counts.has(runnerName)) {
    const current = counts.get(runnerName);
    counts.set(runnerName, { ...current, count: Math.max(0, current.count - allowance) });
  }
  return counts;
}

export function evaluateProcessCompatibility(startState, endState, config) {
  const policy = config.processPolicy;
  const start = effectiveProcessCounts(startState, policy);
  const end = effectiveProcessCounts(endState, policy);
  const matching = (counts, patterns) => [...counts.values()].filter((item) =>
    item.count > 0 && patterns.some((pattern) => processPatternMatches(item.name, pattern)));
  const forbiddenPresentStart = matching(start, policy.forbiddenPresencePatterns);
  const forbiddenPresentEnd = matching(end, policy.forbiddenPresencePatterns);
  const relevantCountDifferences = [];
  for (const pattern of policy.stableCountPatterns) {
    const count = (counts) => [...counts.values()]
      .filter((item) => processPatternMatches(item.name, pattern))
      .reduce((sum, item) => sum + item.count, 0);
    const startCount = count(start);
    const endCount = count(end);
    if (startCount !== endCount) {
      relevantCountDifferences.push({ pattern, startCount, endCount, delta: endCount - startCount });
    }
  }
  const rawStart = rawProcessCounts(startState);
  const rawEnd = rawProcessCounts(endState);
  const allNames = [...new Set([...rawStart.keys(), ...rawEnd.keys()])].sort();
  const fullSnapshotDifferences = allNames.flatMap((name) => {
    const startCount = rawStart.get(name)?.count ?? 0;
    const endCount = rawEnd.get(name)?.count ?? 0;
    return startCount === endCount ? [] : [{
      name: rawStart.get(name)?.name ?? rawEnd.get(name).name,
      startCount, endCount, delta: endCount - startCount
    }];
  });
  const ignoredTransientDifferences = fullSnapshotDifferences.filter((item) =>
    !policy.forbiddenPresencePatterns.some((pattern) => processPatternMatches(item.name, pattern)) &&
    !policy.stableCountPatterns.some((pattern) => processPatternMatches(item.name, pattern)));
  return {
    policyVersion: policy.version,
    compatible: forbiddenPresentStart.length === 0 && forbiddenPresentEnd.length === 0 && relevantCountDifferences.length === 0,
    forbiddenPresentStart, forbiddenPresentEnd, relevantCountDifferences,
    ignoredTransientDifferences, fullSnapshotDifferences,
    ownRunnerAllowanceApplied: {
      start: startState?.runnerProcessName ?? null,
      end: endState?.runnerProcessName ?? null,
      countPerSnapshot: policy.ownRunnerAllowance?.node ?? 0
    }
  };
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
  const processEvaluation = evaluateProcessCompatibility(startState, endState, config);
  if (processEvaluation.forbiddenPresentStart.length || processEvaluation.forbiddenPresentEnd.length) {
    reasons.push('BASELINE_RELEVANT_PROCESS_PRESENT');
  }
  if (processEvaluation.relevantCountDifferences.length) reasons.push('BASELINE_RELEVANT_PROCESS_COUNT_CHANGED');
  const TMean = B === null ? null : Math.min(B + config.meanMarginPoints, config.meanAbsoluteCapPct);
  const TPeak = P95 === null ? null : Math.min(P95 + config.peakMarginPoints, config.peakAbsoluteCapPct);
  return {
    status: reasons.length ? 'invalid' : 'valid', invalidReasons: [...new Set(reasons)], invalidSampleIndexes: invalidSamples,
    windowMeansPct: windows, B, P95, BStart, BEnd, halfDifferencePoints, TMean, TPeak, processEvaluation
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
  if (config.runtimeEnvironmentId && manifest?.environmentId !== config.runtimeEnvironmentId) reasons.push('BASELINE_ENVIRONMENT_CHANGED');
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

export async function runPreflight({ baseline, config, collectWindow, beforeAttempt, onAttempt,
  clock = () => performance.now() }) {
  const attempts = [];
  if (beforeAttempt) await beforeAttempt(1);
  const startedAt = clock();
  const deadline = startedAt + config.maximumPreflightSeconds * 1000;
  for (let attempt = 1; attempt <= config.maximumPreflightWindows; attempt += 1) {
    if (attempt > 1 && beforeAttempt) await beforeAttempt(attempt);
    if (clock() >= deadline) break;
    const partialSamples = [];
    const controller = new AbortController();
    let timer;
    let samples;
    let deadlineReached = false;
    try {
      const outcome = await Promise.race([
        collectWindow(attempt, { signal: controller.signal, onSample: (sample) => partialSamples.push(sample) }),
        new Promise((resolve) => { timer = setTimeout(() => resolve(null), Math.max(0, deadline - clock())); })
      ]);
      deadlineReached = outcome === null || clock() > deadline;
      samples = outcome ?? partialSamples;
    } finally { clearTimeout(timer); controller.abort(); }
    const result = evaluatePreflightWindow(samples, baseline, config);
    if (deadlineReached) result.decision = 'fail';
    const entry = { attempt, ...result, samples, deadlineReached,
      elapsedSeconds: (clock() - startedAt) / 1000 };
    attempts.push(entry);
    if (onAttempt) await onAttempt(entry);
    if (result.decision === 'pass') return { decision: 'pass', selectedAttempt: attempt, ...result, attempts };
    if (deadlineReached) break;
  }
  const error = Object.assign(new Error('PREFLIGHT_CPU_TIMEOUT: limite de 15 janelas ou 300 segundos atingido'), {
    code: 'PREFLIGHT_CPU_TIMEOUT', attempts, elapsedSeconds: (clock() - startedAt) / 1000
  });
  throw error;
}

export function samplesSha256(samples) {
  return crypto.createHash('sha256').update(JSON.stringify(samples)).digest('hex');
}
