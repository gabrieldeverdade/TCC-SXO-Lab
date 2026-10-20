import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { validateVariants } from '../experiment/validation/variant-validator.mjs';
import { createServer } from '../app/server/server.mjs';
import { assertPhaseAllowed, assertPhaseIsolation } from '../experiment/runner/phase-guard.mjs';
import { loadRunSchema, validateRunRecord } from '../experiment/validation/schema-validator.mjs';
import { extractArtifacts, validateCentralMetrics } from '../experiment/runner/extract-artifacts.mjs';

const root = path.resolve(import.meta.dirname, '..');
const node = path.join(root, '.tools/node/node.exe');

test('build determinístico e diferenças estruturais permitidas', async () => {
  const run = () => spawnSync(node, ['app/build/build-variants.mjs'], { cwd: root, encoding: 'utf8' });
  assert.equal(run().status, 0);
  const first = await validateVariants();
  assert.equal(run().status, 0);
  const second = await validateVariants();
  assert.deepEqual(second, first);
  assert.notEqual(first.variants.R, first.variants.L);
  assert.ok(first.assets['product.js'].sha256);
});

test('servidor usa no-store, gzip pré-gerado e JPEG sem Content-Encoding', async (t) => {
  const server = await createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  const htmlResponse = await fetch(`http://127.0.0.1:${address.port}/R.html`, {
    headers: { 'Accept-Encoding': 'gzip' }
  });
  assert.equal(htmlResponse.status, 200);
  assert.equal(htmlResponse.headers.get('cache-control'), 'no-store');
  assert.equal(htmlResponse.headers.get('etag'), null);
  assert.equal(htmlResponse.headers.get('last-modified'), null);
  assert.equal(htmlResponse.headers.get('content-encoding'), 'gzip');
  const compressed = await fs.readFile(path.join(root, 'app/build/gzip/variants__R.html.gz'));
  assert.equal(zlib.gunzipSync(compressed).toString('utf8'), await fs.readFile(path.join(root, 'variants/R.html'), 'utf8'));
  const imageResponse = await fetch(`http://127.0.0.1:${address.port}/assets/hero-front.jpg`, {
    headers: { 'Accept-Encoding': 'gzip' }
  });
  assert.equal(imageResponse.headers.get('content-encoding'), null);
});

test('servidor fixo falha quando a porta 4173 está ocupada', async () => {
  const { startServer } = await import('../app/server/server.mjs');
  const first = await startServer();
  try {
    await assert.rejects(() => startServer(), (error) => error.code === 'EADDRINUSE');
  } finally {
    await new Promise((resolve) => first.close(resolve));
  }
});

test('proteção de fases e bloqueio main', async (t) => {
  // Both states are synthetic: approval of the real freeze must not break this test.
  const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'sxo-phase-guard-'));
  const manifestDirectory = path.join(fixture, 'experiment/manifests');
  await fs.mkdir(manifestDirectory, { recursive: true });
  t.after(async () => {
    assert.ok(path.resolve(fixture).startsWith(path.resolve(os.tmpdir()) + path.sep));
    await fs.rm(fixture, { recursive: true, force: true });
  });
  const manifest = path.join(manifestDirectory, 'freeze.json');
  await fs.writeFile(manifest, JSON.stringify({ complete: false }));
  await assert.doesNotReject(() => assertPhaseAllowed(root, 'smoke'));
  await assert.rejects(() => assertPhaseAllowed(fixture, 'main'), /MAIN_BLOCKED/);
  await fs.writeFile(manifest, JSON.stringify({
    complete: true, sampleSizeFinalized: true, pilotApproved: true,
    implementationCommit: 'synthetic', assetManifestSha256: 'synthetic',
    configSha256: 'synthetic', environmentId: 'synthetic'
  }));
  await assert.doesNotReject(() => assertPhaseAllowed(fixture, 'main'));
  assert.throws(() => assertPhaseIsolation('qa', path.join(root, 'data/main/runs.jsonl')), /PHASE_ISOLATION/);
  assert.doesNotThrow(() => assertPhaseIsolation('smoke', path.join(root, 'data/smoke/runs.jsonl')));
});

test('schema tipado aceita oportunidade sintética e rejeita ausências/tipos errados', async () => {
  const schema = await loadRunSchema(path.join(root, 'experiment/config/run.schema.json'));
  const record = {
    schema_version: '1.0', protocol_version: '1.0', study_id: 'sxo-lab-product-page',
    phase: 'smoke', session_id: 'synthetic', planned_block_id: 'b1', attempt_block_id: 'a1',
    replacement_of: null, run_id: 'synthetic-r1', chronological_index: 1, position: 1,
    permutation_index: 0, variant: 'R', randomization_seed: 2026091301,
    rng_algorithm: 'PCG64', status: 'valid', block_status: 'complete',
    primary_included: false, warnings: [], diagnostic_missing_reasons: {}
  };
  assert.deepEqual(validateRunRecord(record, schema), []);
  assert.ok(validateRunRecord({ ...record, position: 5 }, schema).includes('position: maximum'));
  const missing = { ...record };
  delete missing.run_id;
  assert.ok(validateRunRecord(missing, schema).includes('run_id: required'));
});

test('parser usa numericValue oficial e preserva diagnósticos ausentes', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'sxo-parser-'));
  try {
    const lhrPath = path.join(directory, 'lhr.json');
    const tracePath = path.join(directory, 'trace.json');
    const logPath = path.join(directory, 'log.json');
    const lhr = {
      lighthouseVersion: '13.4.1', finalUrl: 'http://127.0.0.1:4173/R.html',
      categories: { performance: { score: 0.91 } },
      environment: { benchmarkIndex: 1000 },
      runWarnings: [],
      audits: {
        'largest-contentful-paint': { numericValue: 1234.5 },
        'cumulative-layout-shift': { numericValue: 0 },
        'first-contentful-paint': { numericValue: 800.25 },
        'total-blocking-time': { numericValue: 0 },
        'speed-index': { numericValue: 900.75 },
        'server-response-time': { numericValue: 12.5 },
        'network-requests': { details: { items: [
          { url: 'http://127.0.0.1:4173/R.html', statusCode: 200, protocol: 'http/1.1', transferSize: 100 },
          { url: 'http://127.0.0.1:4173/assets/hero-front.jpg', transferSize: 200, priority: 'High' },
          { url: 'http://127.0.0.1:4173/assets/product.js', transferSize: 50, priority: 'High' }
        ] } }
      }
    };
    const trace = { traceEvents: [
      { name: 'navigationStart', ts: 1000 },
      { name: 'MarkDOMContent', ts: 2000 },
      { name: 'MarkLoad', ts: 3000 },
      { name: 'product-js-evaluation-start', ts: 1500 },
      { name: 'product-js-evaluation-end', ts: 1600 },
      { name: 'product-js-initialization-complete', ts: 1900 },
      { name: 'largestContentfulPaint::Candidate', ts: 2500, args: { data: { url: 'http://127.0.0.1:4173/assets/hero-front.jpg', size: 108300 } } }
    ] };
    await fs.writeFile(lhrPath, JSON.stringify(lhr));
    await fs.writeFile(tracePath, JSON.stringify(trace));
    await fs.writeFile(logPath, '[]');
    const output = await extractArtifacts({ lhrPath, tracePath, devtoolsLogPath: logPath });
    assert.equal(output.metrics.lcp_ms, 1234.5);
    assert.equal(output.metrics.performance_score_points, 91);
    assert.equal(output.diagnostics.script_init_count, 1);
    assert.equal(output.diagnostics.lcp_is_hero, true);
    assert.deepEqual(validateCentralMetrics(output.metrics), []);
  } finally {
    const resolved = path.resolve(directory);
    assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep));
    await fs.rm(resolved, { recursive: true, force: true });
  }
});
