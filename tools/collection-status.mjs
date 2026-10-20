import fs from 'node:fs';
import path from 'node:path';
import { collectionState } from '../experiment/runner/collection-state.mjs';

const root = path.resolve(import.meta.dirname, '..');
const directory = path.join(root, 'data/operational/main/journal');
if (!fs.existsSync(directory)) {
  console.log(JSON.stringify({ status: 'NOT_STARTED', completeBlocks: 0, targetBlocks: 30 }, null, 2));
} else {
  const pendingWrites = fs.readdirSync(directory).filter((name) => name.endsWith('.pending'));
  const events = fs.readdirSync(directory).filter((name) => /^\d{6}\.json$/.test(name)).sort()
    .map((name) => JSON.parse(fs.readFileSync(path.join(directory, name))));
  const state = collectionState(events);
  console.log(JSON.stringify({
    status: pendingWrites.length || state.reviewRequired ? 'REVIEW_REQUIRED' : state.completed === 30 ? 'COMPLETE' : 'INCOMPLETE',
    completeBlocks: state.completed, targetBlocks: 30, consumedAttempts: state.attempts,
    nextScheduleIndex: state.nextIndex, sessionNumber: state.sessionNumber, sessionActive: state.sessionActive,
    warmupsStarted: state.warmupsStarted, pendingRun: state.pending?.plan?.run_id ?? null,
    reviewRequired: state.reviewRequired, pendingWrites
  }, null, 2));
}
