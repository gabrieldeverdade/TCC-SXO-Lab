import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../app/server/server.mjs';
import { runFunctionalQa, runGeometricQa } from '../experiment/validation/browser-qa.mjs';

test('QA funcional e geométrico automatizado', async (t) => {
  const server = await startServer();
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const functional = await runFunctionalQa();
  const geometric = await runGeometricQa();
  assert.equal(functional.status, 'pass');
  assert.equal(geometric.status, 'pass');
  assert.ok(Math.abs(geometric.observations.R.pending.height - 285) <= 1);
  assert.ok(Math.abs(geometric.observations.D.pending.height) <= 1);
});
