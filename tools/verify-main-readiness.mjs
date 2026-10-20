import path from 'node:path';
import { inspectRuntime, readJson } from '../experiment/runner/runtime-integrity.mjs';

// Read-only gate, safe while preparing; never samples CPU or opens Chrome.
const root = path.resolve(import.meta.dirname, '..');
try {
  const proposal = process.argv.find((arg) => arg.startsWith('--proposal='))?.slice('--proposal='.length);
  const proposedFreeze = proposal ? await readJson(path.resolve(root, proposal)) : null;
  const context = await inspectRuntime(root, { requireFreeze: true, proposedFreeze });
  console.log(JSON.stringify({ status: proposal ? 'PROPOSAL_VERIFIED_NOT_AUTHORIZED' : 'FROZEN_INPUTS_VERIFIED', appCommit: context.appCommit,
    implementationCommit: context.freeze.implementationCommit, environmentId: context.environmentId,
    sampleSizeBlocks: context.freeze.sampleSizeBlocks,
    baselineStillRequired: true, collectorStarted: false }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ status: 'BLOCKED', reason: error.message, collectorStarted: false }, null, 2));
  process.exitCode = 1;
}
