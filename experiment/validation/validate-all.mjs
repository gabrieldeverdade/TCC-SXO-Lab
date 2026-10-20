import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { validateVariants } from './variant-validator.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const checks = [];

async function check(name, action) {
  try {
    const detail = await action();
    checks.push({ name, status: 'pass', detail });
  } catch (error) {
    checks.push({ name, status: 'fail', detail: error.message });
  }
}

await check('variant-equivalence', validateVariants);
await check('normative-spec-integrity', async () => {
  const local = await fs.readFile(path.join(root, 'docs/especificacao-experimental-v1.0.md'));
  const expectedSha256 = '64518e3a5827fdefbbb0fd1f27f6ce6b1ebbbbdf937573fd153b649abd575518';
  const { createHash } = await import('node:crypto');
  const observed = createHash('sha256').update(local).digest('hex');
  if (observed !== expectedSha256) throw new Error(`hash esperado ${expectedSha256}, obtido ${observed}`);
  return { sha256: observed };
});
await check('amendment-v1.1-integrity', async () => {
  const body = await fs.readFile(path.join(root, 'docs/emenda-metodologica-v1.1.md'));
  const expected = '4bba020bb1466aae2842ee68fff7201184442c334feb317534bb703c3d7e22f3';
  const observed = crypto.createHash('sha256').update(body).digest('hex');
  if (observed !== expected) throw new Error(`hash esperado ${expected}, obtido ${observed}`);
  return { sha256: observed };
});
await check('v1.1-protected-inputs', async () => {
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'experiment/manifests/preflight-v1.1-protected-inputs.json'), 'utf8'));
  for (const [file, expected] of Object.entries(manifest.files)) {
    const observed = crypto.createHash('sha256').update(await fs.readFile(path.join(root, file))).digest('hex');
    if (observed !== expected) throw new Error(`${file}: hash esperado ${expected}, obtido ${observed}`);
  }
  return { files: Object.keys(manifest.files).length, capturedAtCommit: manifest.capturedAtCommit };
});
await check('scientific-phase-isolation', async () => {
  const counts = {};
  for (const phase of ['pilot', 'main']) {
    const target = path.join(root, 'data', phase, 'runs.jsonl');
    let body;
    try { body = await fs.readFile(target, 'utf8'); } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      counts[phase] = 0;
      continue;
    }
    const rows = body.split(/\r?\n/).filter(Boolean).map(JSON.parse);
    if (rows.some((row) => row.phase !== phase)) throw new Error(`Fase divergente em data/${phase}/runs.jsonl`);
    if (phase === 'pilot' && rows.some((row) => row.primary_included === true)) {
      throw new Error('Dados de piloto marcados como confirmatórios');
    }
    counts[phase] = rows.length;
  }
  return counts;
});
await check('exact-toolchain-manifest', async () => {
  const manifest = JSON.parse((await fs.readFile(
    path.join(root, 'experiment/manifests/toolchain.json'),
    'utf8'
  )).replace(/^\uFEFF/, ''));
  const observed = {
    node: manifest.tools.node.version,
    chrome: manifest.tools.chrome.version,
    python: manifest.tools.python.version,
    lighthouse: manifest.tools.lighthouse.version,
    numpy: manifest.tools.numpy.version,
    scipy: manifest.tools.scipy.version
  };
  const expected = {
    node: 'v22.19.0',
    chrome: 'Chrome for Testing 153.0.8010.36',
    python: 'Python 3.13.7',
    lighthouse: '13.4.1',
    numpy: '2.3.3',
    scipy: '1.16.2'
  };
  if (JSON.stringify(observed) !== JSON.stringify(expected)) {
    throw new Error(`versões divergentes: ${JSON.stringify(observed)}`);
  }
  for (const tool of ['node', 'chrome', 'python']) {
    if (!/^[a-f0-9]{64}$/.test(manifest.tools[tool].sha256)) throw new Error(`hash ausente: ${tool}`);
  }
  return observed;
});
await check('prepared-image-metadata', async () => {
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'experiment/manifests/image-assets.json'), 'utf8'));
  if (manifest.records.length !== 4) throw new Error('manifesto deve conter quatro imagens');
  for (const record of manifest.records) {
    if (record.image.space !== 'srgb' || record.image.isProgressive !== false ||
        record.image.hasProfile !== false || record.image.hasAlpha !== false) {
      throw new Error(`metadata divergente: ${record.prepared}`);
    }
    const expected = record.role === 'hero' ? [1200, 900] : [600, 450];
    if (record.image.width !== expected[0] || record.image.height !== expected[1]) {
      throw new Error(`dimensões divergentes: ${record.prepared}`);
    }
  }
  return manifest.records.map((record) => ({
    path: record.prepared,
    bytes: record.preparedBytes,
    sha256: record.preparedSha256
  }));
});

const report = { generatedAt: new Date().toISOString(), checks };
await fs.mkdir(path.join(root, 'experiment/manifests'), { recursive: true });
const reportOption = process.argv.find((arg) => arg.startsWith('--report-path='))?.slice('--report-path='.length);
const reportPath = path.resolve(root, reportOption ?? 'experiment/manifests/validation.json');
if (!reportPath.startsWith(root + path.sep)) throw new Error('Relatório fora do repositório');
await fs.mkdir(path.dirname(reportPath), { recursive: true });
await fs.writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', reportOption ? { flag: 'wx' } : {});
console.log(JSON.stringify(report, null, 2));
if (checks.some((item) => item.status === 'fail')) process.exitCode = 1;
