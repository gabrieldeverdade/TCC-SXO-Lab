import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { CollectionJournal, collectionState, runPersistentCollection } from '../experiment/runner/collection-state.mjs';
import { appendUniqueRecord, appendUniqueCsv, acquireCollectionLock } from '../experiment/runner/record-store.mjs';
import { assertFreezeValues, verifiedCommit, environmentIdFor } from '../experiment/runner/runtime-integrity.mjs';

const identity = { phase: 'main', target: 30, implementationCommit: 'synthetic-commit', environmentId: 'synthetic-environment' };
const schedule = { randomization_seed: 2026091302, blocks: Array.from({ length: 125 }, (_, index) => ({
  attempt_block_id: `synthetic-main-a${String(index + 1).padStart(3, '0')}`, sequence: ['R', 'L', 'D', 'J'], permutation_index: 0,
  opportunities: ['R', 'L', 'D', 'J'].map((variant, position) => ({ variant, position: position + 1,
    chronological_index: index * 4 + position + 1, run_id: `synthetic-main-a${index + 1}-p${position + 1}` }))
})) };
const invalid = (plan, reason, phase) => ({ ...plan, phase, status: 'not_run', block_status: 'interrupted',
  primary_included: false, failure_code: reason });
const valid = (plan, phase) => ({ ...plan, phase, status: 'valid', block_status: 'complete', primary_included: false, failure_code: null });
const timeout = () => Object.assign(new Error('synthetic preflight timeout'), { code: 'PREFLIGHT_CPU_TIMEOUT' });

async function setup(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'sxo-synthetic-recovery-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const rows = new Map(); const blocks = new Map(); const navigations = []; const waits = [];
  const open = () => new CollectionJournal(path.join(directory, 'journal'), identity);
  const defaults = {
    schedule, phase: 'main', target: 1,
    notRun: invalid,
    interruptedRecord: async (plan, phase, started) => ({ ...invalid(plan, 'PROCESS_INTERRUPTED', phase), status: started ? 'invalid' : 'not_run' }),
    publishRow: async (row) => {
      if (rows.has(row.run_id)) assert.deepEqual(row, rows.get(row.run_id));
      rows.set(row.run_id, row);
    },
    publishBlock: async (values) => { if (blocks.has(values[1])) assert.deepEqual(values, blocks.get(values[1])); blocks.set(values[1], values); },
    wait: async (ms) => { waits.push(ms); },
    executeAudit: async (plan, phase, lifecycle) => { lifecycle.prepared(); lifecycle.navigation(); navigations.push(plan.run_id); return valid(plan, phase); }
  };
  return { directory, rows, blocks, navigations, waits, open, defaults };
}

test('timeout antes da primeira navegação main não consome tentativa e encerra sessão', async (t) => {
  const s = await setup(t); const journal = s.open();
  await assert.rejects(() => runPersistentCollection({ ...s.defaults, journal,
    executeAudit: async (plan, phase, lifecycle) => {
      if (phase === 'main') throw timeout();
      return s.defaults.executeAudit(plan, phase, lifecycle);
    } }), /synthetic preflight timeout/);
  const state = collectionState(journal.events);
  assert.equal(state.attempts, 0); assert.equal(state.nextIndex, 0); assert.equal(state.sessionActive, false);
  assert.equal([...s.rows.values()].filter((row) => row.phase === 'main').length, 0);
  const resumed = await runPersistentCollection({ ...s.defaults, journal: s.open() });
  assert.equal(resumed.completed, 1); assert.equal(resumed.attempts, 1); assert.equal(resumed.sessionNumber, 2);
  assert.equal(new Set(s.navigations).size, s.navigations.length);
  assert.ok([...s.rows.values()].filter((row) => row.phase === 'main').every((row) => row.attempt_block_id === schedule.blocks[0].attempt_block_id));
});

test('timeout no meio do bloco preserva válidos, marca restantes not_run e retoma na próxima permutação', async (t) => {
  const s = await setup(t); const journal = s.open();
  await assert.rejects(() => runPersistentCollection({ ...s.defaults, journal,
    executeAudit: async (plan, phase, lifecycle) => {
      if (phase === 'main' && plan.position === 2) throw timeout();
      return s.defaults.executeAudit(plan, phase, lifecycle);
    } }), /synthetic preflight timeout/);
  const firstRows = [...s.rows.values()].filter((row) => row.phase === 'main');
  assert.equal(firstRows.filter((row) => row.status === 'valid').length, 1);
  assert.equal(firstRows.filter((row) => row.status === 'not_run').length, 3);
  assert.ok(firstRows.every((row) => !row.primary_included));
  assert.equal(collectionState(journal.events).sessionActive, false);
  const result = await runPersistentCollection({ ...s.defaults, journal: s.open() });
  assert.equal(result.attempts, 2); assert.equal(result.completed, 1);
  const replacement = [...s.rows.values()].filter((row) => row.primary_included);
  assert.ok(replacement.every((row) => row.attempt_block_id === schedule.blocks[1].attempt_block_id &&
    row.replacement_of === schedule.blocks[0].attempt_block_id));
  assert.ok(s.waits.some((ms) => ms > 590_000));
});

test('crash após despacho sem resultado recupera falha e não repete run_id', async (t) => {
  const s = await setup(t); const j = s.open();
  j.add('session-start', { sessionNumber: 1 });
  const plan = { ...schedule.blocks[0].opportunities[0], attempt_block_id: schedule.blocks[0].attempt_block_id,
    planned_block_id: 'main-b001', session_id: 'main-session-001', run_id: 'synthetic-crashed-run',
    permutation_index: 0, randomization_seed: schedule.randomization_seed, replacement_of: null };
  j.add('prepared', { plan, phase: 'main' }); j.add('navigation', { plan, phase: 'main' });
  const result = await runPersistentCollection({ ...s.defaults, journal: s.open() });
  assert.equal(result.attempts, 2); assert.equal(result.completed, 1);
  assert.equal(s.rows.get('synthetic-crashed-run').failure_code, 'PROCESS_INTERRUPTED');
  assert.ok(!s.navigations.includes('synthetic-crashed-run'));
});

test('publicação interrompida é retomada de forma idempotente a partir do journal', async (t) => {
  const s = await setup(t); const j = s.open(); let mainPublished = 0;
  await assert.rejects(() => runPersistentCollection({ ...s.defaults, journal: j,
    publishRow: async (row) => { await s.defaults.publishRow(row); if (row.phase === 'main' && ++mainPublished === 2) throw new Error('synthetic publish crash'); }
  }), /synthetic publish crash/);
  const before = s.navigations.length;
  const result = await runPersistentCollection({ ...s.defaults, journal: s.open() });
  assert.equal(result.completed, 1); assert.equal(s.navigations.length, before);
  assert.equal([...s.rows.values()].filter((row) => row.phase === 'main').length, 4);
});

test('Ctrl+C simulado encerra bloco parcial e preserva o cronograma restante', async (t) => {
  const s = await setup(t); let stop = false;
  await assert.rejects(() => runPersistentCollection({ ...s.defaults, journal: s.open(), stopRequested: () => stop,
    executeAudit: async (plan, phase, lifecycle) => {
      const record = await s.defaults.executeAudit(plan, phase, lifecycle);
      if (phase === 'main') stop = true;
      return record;
    } }), /COLLECTION_STOPPED/);
  assert.equal([...s.rows.values()].filter((row) => row.phase === 'main' && row.status === 'valid').length, 1);
  assert.equal(collectionState(s.open().events).nextIndex, 1);
});

test('sessões são limitadas a dez tentativas, com pausa e quatro warmups novos', async (t) => {
  const s = await setup(t);
  const result = await runPersistentCollection({ ...s.defaults, journal: s.open(), target: 11 });
  assert.equal(result.sessionNumber, 2); assert.equal(result.warmupsStarted, 8);
  assert.equal(result.attempts, 11); assert.equal(result.completed, 11);
  assert.equal(new Set(s.navigations).size, s.navigations.length);
  assert.equal(s.waits.length, 1);
});

test('três falhas consecutivas exigem revisão e não podem ser contornadas por resume', async (t) => {
  const s = await setup(t); const j = s.open();
  await assert.rejects(() => runPersistentCollection({ ...s.defaults, journal: j,
    executeAudit: async (plan, phase, lifecycle) => {
      const record = await s.defaults.executeAudit(plan, phase, lifecycle);
      return phase === 'main' ? { ...record, status: 'invalid', failure_code: 'SYNTHETIC_FAILURE' } : record;
    } }), /FAILURE_RULE_REVIEW_REQUIRED/);
  assert.equal(collectionState(j.events).attempts, 3);
  await assert.rejects(() => runPersistentCollection({ ...s.defaults, journal: s.open() }), /REVIEW_REQUIRED/);
});

test('journal adulterado ou gravação incompleta bloqueia sem descartar evidência', async (t) => {
  const s = await setup(t); const j = s.open();
  await fs.writeFile(path.join(j.directory, '000002.pending'), 'partial synthetic event', { flag: 'wx' });
  assert.throws(() => s.open(), /INCOMPLETE_JOURNAL_WRITE_REVIEW_REQUIRED/);
});

test('identidade diferente e adulteração de evento não podem reiniciar o cronograma', async (t) => {
  const s = await setup(t); const j = s.open();
  assert.throws(() => new CollectionJournal(j.directory, { ...identity, environmentId: 'different' }), /COLLECTION_IDENTITY_CHANGED/);
  const file = path.join(j.directory, '000001.json');
  const event = JSON.parse(await fs.readFile(file, 'utf8')); event.identity.target = 1;
  await fs.writeFile(file, JSON.stringify(event));
  assert.throws(() => s.open(), /JOURNAL_INTEGRITY_FAILED/);
});

test('journal preserva contexto original mesmo quando a retomada usa outro baseline', async (t) => {
  const s = await setup(t); const j = s.open();
  j.add('session-start', { sessionNumber: 1 });
  const plan = { ...schedule.blocks[0].opportunities[0], attempt_block_id: schedule.blocks[0].attempt_block_id,
    planned_block_id: 'main-b001', session_id: 'main-session-001', run_id: 'synthetic-context-run',
    permutation_index: 0, randomization_seed: schedule.randomization_seed, replacement_of: null };
  const context = { baseline_id: 'synthetic-original-baseline', app_commit: 'synthetic-original-commit' };
  j.add('prepared', { plan, phase: 'main', context }); j.add('navigation', { plan, phase: 'main' });
  let received;
  await runPersistentCollection({ ...s.defaults, journal: s.open(),
    interruptedRecord: async (p, phase, started, reason, saved) => { received = saved;
      return { ...invalid(p, reason, phase), ...saved, status: started ? 'invalid' : 'not_run' }; }
  });
  assert.deepEqual(received, context);
  assert.equal(s.rows.get('synthetic-context-run').baseline_id, context.baseline_id);
});

test('teto persistido de warmups e teto de tentativas impedem ultrapassagem', async (t) => {
  const s = await setup(t); const j = s.open();
  j.add('session-start', { sessionNumber: 1 });
  for (let index = 0; index < 52; index += 1) {
    const plan = { run_id: `synthetic-old-warmup-${index}` };
    j.add('prepared', { plan, phase: 'warmup' }); j.add('navigation', { plan, phase: 'warmup' });
    j.add('result', { phase: 'warmup', record: { ...plan, phase: 'warmup', status: 'valid' } });
  }
  j.add('warmup-close', { complete: true, rows: [] }); j.add('session-end', { reason: 'SYNTHETIC_SETUP' });
  await assert.rejects(() => runPersistentCollection({ ...s.defaults, journal: s.open() }), /WARMUP_CEILING_REACHED/);
  assert.equal(s.navigations.length, 0);
  const other = await setup(t);
  await assert.rejects(() => runPersistentCollection({ ...other.defaults, journal: other.open(),
    schedule: { ...schedule, blocks: schedule.blocks.slice(0, 1) }, target: 2 }), /ATTEMPT_CEILING/);
});

test('tabelas append-only não duplicam linhas e rejeitam conflito ou truncamento', async (t) => {
  const s = await setup(t); const directory = path.join(s.directory, 'tables');
  const schema = { properties: { run_id: {}, metric: {} } }; const row = { run_id: 'synthetic', metric: 1 };
  appendUniqueRecord(directory, row, schema); appendUniqueRecord(directory, row, schema);
  assert.equal((await fs.readFile(path.join(directory, 'runs.jsonl'), 'utf8')).trim().split('\n').length, 1);
  assert.throws(() => appendUniqueRecord(directory, { ...row, metric: 2 }, schema), /RECORD_CONFLICT/);
  await fs.appendFile(path.join(directory, 'runs.jsonl'), '{partial');
  assert.throws(() => appendUniqueRecord(directory, row, schema), /PARTIAL_WRITE_REVIEW_REQUIRED/);
});

test('lock impede runners simultâneos e libera somente o próprio token', async (t) => {
  const s = await setup(t); const directory = path.join(s.directory, 'lock');
  const release = acquireCollectionLock(directory);
  assert.throws(() => acquireCollectionLock(directory), /LOCK_HELD/);
  release(); const secondRelease = acquireCollectionLock(directory); secondRelease();
});

test('commit vazio/falha Git e hashes/environment divergentes bloqueiam antes de navegar', () => {
  assert.throws(() => verifiedCommit('.', () => ({ status: 1, stderr: 'synthetic git failure', stdout: '' })), /GIT_IDENTITY_FAILED/);
  assert.throws(() => verifiedCommit('.', () => ({ status: 0, stdout: '' })), /GIT_IDENTITY_FAILED/);
  const values = { assetManifestSha256: 'a'.repeat(64), configSha256: 'b'.repeat(64),
    environmentId: 'c'.repeat(16), integrityManifestSha256: 'd'.repeat(64) };
  const freeze = { complete: true, pilotApproved: true, sampleSizeFinalized: true, sampleSizeBlocks: 30,
    implementationCommit: 'e'.repeat(40), ...values };
  assert.doesNotThrow(() => assertFreezeValues(freeze, values));
  for (const key of Object.keys(values)) assert.throws(() => assertFreezeValues(freeze, { ...values, [key]: 'changed' }), /MAIN_BLOCKED/);
  assert.throws(() => assertFreezeValues({ ...freeze, complete: false }, values), /MAIN_BLOCKED/);
  assert.notEqual(environmentIdFor({ platform: '26200' }), environmentIdFor({ platform: '26300' }));
});
