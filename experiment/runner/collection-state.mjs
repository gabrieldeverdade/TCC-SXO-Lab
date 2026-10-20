import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const digest = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const coded = (code) => Object.assign(new Error(code), { code });

// Immutable, fsynced events are the recovery authority; data tables are published idempotently.
export class CollectionJournal {
  constructor(directory, identity) {
    this.directory = directory;
    fs.mkdirSync(directory, { recursive: true });
    const names = fs.readdirSync(directory);
    if (names.some((name) => name.endsWith('.pending'))) throw coded('INCOMPLETE_JOURNAL_WRITE_REVIEW_REQUIRED');
    this.events = names.filter((name) => /^\d{6}\.json$/.test(name)).sort().map((name) => JSON.parse(fs.readFileSync(path.join(directory, name))));
    let previous = null;
    for (const [index, event] of this.events.entries()) {
      const { hash, ...body } = event;
      if (body.sequence !== index + 1 || body.previousHash !== previous || digest(body) !== hash) throw coded('JOURNAL_INTEGRITY_FAILED');
      previous = hash;
    }
    if (this.events.length && JSON.stringify(this.events[0].identity) !== JSON.stringify(identity)) throw coded('COLLECTION_IDENTITY_CHANGED');
    if (!this.events.length) this.add('created', { identity });
  }
  add(type, payload = {}) {
    const body = { sequence: this.events.length + 1, previousHash: this.events.at(-1)?.hash ?? null,
      at: new Date().toISOString(), type, ...payload };
    const event = { ...body, hash: digest(body) };
    const stem = String(body.sequence).padStart(6, '0');
    const pending = path.join(this.directory, `${stem}.pending`);
    const fd = fs.openSync(pending, 'wx');
    try { fs.writeFileSync(fd, JSON.stringify(event) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(pending, path.join(this.directory, `${stem}.json`));
    this.events.push(event);
    return event;
  }
}

export function collectionState(events) {
  const state = { completed: 0, attempts: 0, nextIndex: 0, sessionNumber: 0,
    attemptsInSession: 0, warmupsStarted: 0, sessionActive: false, lastSessionEnd: null,
    pending: null, activeResults: [], currentBlock: null, previousFailedAttempt: null,
    consecutiveInvalid: 0, sameFailure: {}, reviewRequired: false };
  for (const event of events) {
    if (event.type === 'session-start') {
      state.sessionNumber = event.sessionNumber; state.sessionActive = true; state.attemptsInSession = 0;
    }
    if (event.type === 'session-end') { state.sessionActive = false; state.lastSessionEnd = Date.parse(event.at); }
    if (event.type === 'prepared') state.pending = { plan: event.plan, phase: event.phase, context: event.context, started: false };
    if (event.type === 'navigation') {
      if (!state.pending) throw coded('JOURNAL_NAVIGATION_WITHOUT_PREPARATION');
      state.pending.started = true;
      if (event.phase === 'warmup') state.warmupsStarted += 1;
      else if (!state.currentBlock) {
        state.currentBlock = event.plan.attempt_block_id;
        state.attempts += 1; state.attemptsInSession += 1;
      }
    }
    if (event.type === 'result') {
      state.activeResults.push({ ...event, started: state.pending?.started ?? false }); state.pending = null;
    }
    if (event.type === 'warmup-close') state.activeResults = [];
    if (event.type === 'block-close') {
      if (event.complete) { state.completed += 1; state.consecutiveInvalid = 0; state.previousFailedAttempt = null; }
      else {
        state.consecutiveInvalid += 1;
        state.previousFailedAttempt = event.attemptId;
        const key = `${event.failureVariant}:${event.failureCode}`;
        state.sameFailure[key] = (state.sameFailure[key] ?? 0) + 1;
        if (state.consecutiveInvalid >= 3 || state.sameFailure[key] >= 3 ||
          (state.attempts >= 20 && (state.attempts - state.completed) / state.attempts > 0.10)) state.reviewRequired = true;
      }
      state.nextIndex += 1; state.currentBlock = null; state.activeResults = [];
    }
  }
  return state;
}

export async function publishJournalClosures(journal, publishRow, publishBlock) {
  for (const event of journal.events.filter((item) => ['block-close', 'warmup-close'].includes(item.type))) {
    for (const row of event.rows) await publishRow(row);
    if (event.type === 'block-close') await publishBlock(event.blockRow);
  }
}

export async function runPersistentCollection({ journal, schedule, phase, target, executeAudit, publishRow,
  publishBlock, notRun, interruptedRecord, integrityCheck = async () => {}, stopRequested = () => false,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now = () => Date.now() }) {
  const perSession = phase === 'pilot' ? 6 : 10;
  const warmupCeiling = phase === 'pilot' ? 32 : 52;
  const state = () => collectionState(journal.events);
  const endSession = (reason) => { if (state().sessionActive) journal.add('session-end', { reason }); };
  const publish = () => publishJournalClosures(journal, publishRow, publishBlock);
  const plansForBlock = () => {
    const s = state(); const scheduled = schedule.blocks[s.nextIndex];
    if (!scheduled) throw coded('COLLECTION_ATTEMPT_CEILING');
    return scheduled.opportunities.map((opportunity) => ({ ...opportunity,
      run_id: `${opportunity.run_id}-s${String(s.sessionNumber).padStart(3, '0')}`,
      session_id: `${phase}-session-${String(s.sessionNumber).padStart(3, '0')}`,
      planned_block_id: `${phase}-b${String(s.completed + 1).padStart(3, '0')}`,
      attempt_block_id: scheduled.attempt_block_id, replacement_of: s.previousFailedAttempt,
      permutation_index: scheduled.permutation_index, randomization_seed: schedule.randomization_seed }));
  };
  const closeBlock = async (complete, reason) => {
    const s = state(); if (!s.currentBlock) return;
    const plans = plansForBlock();
    const resultByPosition = new Map(s.activeResults.filter((entry) => entry.phase === phase && entry.started)
      .map((entry) => [entry.record.position, entry.record]));
    const firstFailure = [...resultByPosition.values()].find((row) => row.status !== 'valid');
    const rows = plans.map((plan) => {
      const record = resultByPosition.get(plan.position) ?? notRun(plan, reason, phase);
      return { ...record, block_status: complete ? 'complete' : record.status === 'not_run' ? 'interrupted' : 'invalid',
        primary_included: phase === 'main' && complete && record.status === 'valid' };
    });
    const failureCode = firstFailure?.failure_code ?? reason;
    journal.add('block-close', { complete, attemptId: s.currentBlock,
      failureCode, failureVariant: firstFailure?.variant ?? plans[resultByPosition.size]?.variant ?? null, rows,
      blockRow: [plans[0].planned_block_id, s.currentBlock, plans[0].replacement_of,
        schedule.blocks[s.nextIndex].sequence, rows.filter((row) => row.status !== 'not_run').map((row) => row.variant),
        complete ? 'complete' : 'invalid', complete ? null : failureCode] });
    await publish();
  };
  const closeWarmup = async (complete) => {
    const entries = state().activeResults.filter((entry) => entry.phase === 'warmup' && entry.started);
    journal.add('warmup-close', { complete, rows: entries.map((entry) => ({ ...entry.record,
      block_status: complete ? 'complete' : 'invalid', primary_included: false })) });
    await publish();
  };
  const execute = async (plan, auditPhase) => {
    let started = false;
    const lifecycle = {
      prepared: (context = {}) => journal.add('prepared', { plan, phase: auditPhase, context }),
      navigation: () => {
        if (started) throw coded('DUPLICATE_NAVIGATION_EVENT');
        started = true; journal.add('navigation', { plan, phase: auditPhase });
      }
    };
    try {
      const record = await executeAudit(plan, auditPhase, lifecycle);
      journal.add('result', { phase: auditPhase, record });
      return { record, started };
    } catch (error) {
      if (state().pending) {
        const record = await interruptedRecord(plan, auditPhase, started, error.code ?? 'AUDIT_INTERRUPTED', state().pending.context);
        journal.add('result', { phase: auditPhase, record });
      }
      throw error;
    }
  };

  await publish();
  // A crashed process ends its session. Only navigations durably dispatched consume attempts.
  if (state().sessionActive) {
    const pending = state().pending;
    if (pending) {
      const record = await interruptedRecord(pending.plan, pending.phase, pending.started, 'PROCESS_INTERRUPTED', pending.context);
      journal.add('result', { phase: pending.phase, record });
    }
    if (state().currentBlock) {
      const results = state().activeResults.filter((entry) => entry.phase === phase && entry.started);
      await closeBlock(results.length === 4 && results.every((entry) => entry.record.status === 'valid'), 'PROCESS_INTERRUPTED');
    }
    else if (state().activeResults.some((entry) => entry.phase === 'warmup')) await closeWarmup(false);
    endSession('PROCESS_INTERRUPTED_RECOVERED');
  }
  if (state().reviewRequired) throw coded('COLLECTION_PAUSED_BY_FAILURE_RULE_REVIEW_REQUIRED');

  while (state().completed < target) {
    if (stopRequested()) { endSession('USER_STOP'); throw coded('COLLECTION_STOPPED'); }
    if (state().nextIndex >= schedule.blocks.length) throw coded('COLLECTION_INCOMPLETE_ATTEMPT_CEILING');
    if (!state().sessionActive) {
      const previousEnd = state().lastSessionEnd;
      if (previousEnd) await wait(Math.max(0, 600_000 - (now() - previousEnd)));
      await integrityCheck();
      if (state().warmupsStarted + 4 > warmupCeiling) throw coded('WARMUP_CEILING_REACHED');
      journal.add('session-start', { sessionNumber: state().sessionNumber + 1 });
      for (const [index, variant] of ['R', 'L', 'D', 'J'].entries()) {
        const s = state();
        const warmupId = `${phase}-warmup-s${String(s.sessionNumber).padStart(3, '0')}`;
        const plan = { session_id: `${phase}-session-${String(s.sessionNumber).padStart(3, '0')}`,
          planned_block_id: warmupId, attempt_block_id: warmupId, replacement_of: null,
          run_id: `${warmupId}-${variant}`, chronological_index: index + 1, position: index + 1,
          permutation_index: 0, variant, randomization_seed: schedule.randomization_seed };
        try {
          if (stopRequested()) throw coded('COLLECTION_STOPPED');
          const outcome = await execute(plan, 'warmup');
          if (!outcome.started || outcome.record.status !== 'valid') throw coded('WARMUP_FAILED');
        } catch (error) {
          await closeWarmup(false); endSession(error.code ?? 'WARMUP_FAILED'); throw error;
        }
      }
      await closeWarmup(true);
    }
    const plans = plansForBlock();
    let failure = null;
    for (const plan of plans) {
      try {
        if (stopRequested()) throw coded('COLLECTION_STOPPED');
        const outcome = await execute(plan, phase);
        if (!outcome.started) throw coded('NAVIGATION_NOT_STARTED');
        if (outcome.record.status !== 'valid') { failure = outcome.record.failure_code ?? 'AUDIT_FAILED'; break; }
      } catch (error) {
        if (state().currentBlock) await closeBlock(false, error.code ?? 'AUDIT_INTERRUPTED');
        endSession(error.code ?? 'AUDIT_INTERRUPTED');
        throw error;
      }
    }
    await closeBlock(!failure, failure);
    if (state().reviewRequired) { endSession('FAILURE_RULE'); throw coded('COLLECTION_PAUSED_BY_FAILURE_RULE_REVIEW_REQUIRED'); }
    if (stopRequested()) { endSession('USER_STOP'); throw coded('COLLECTION_STOPPED'); }
    if (state().attemptsInSession >= perSession) endSession('SESSION_ATTEMPT_LIMIT');
  }
  endSession('COLLECTION_COMPLETE');
  return state();
}
