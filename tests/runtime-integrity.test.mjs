import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { sha256, environmentIdFor, inspectRuntime, verifiedCommit } from '../experiment/runner/runtime-integrity.mjs';

test('freeze sintético integrado verifica commit, ambiente e fontes antes de liberar o contexto', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sxo-synthetic-runtime-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const write = async (file, value) => { const target = path.join(root, file); await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, typeof value === 'string' ? value : JSON.stringify(value)); };
  const toolchain = { tools: {} };
  for (const tool of ['node', 'chrome', 'python']) {
    const content = `SYNTHETIC ${tool} binary; not executable`;
    await write(`synthetic-tools/${tool}.bin`, content);
    toolchain.tools[tool] = { path: `synthetic-tools/${tool}.bin`, sha256: sha256(Buffer.from(content)), version: tool === 'node' ? process.version : 'synthetic' };
  }
  const dependencies = { lighthouse: 'synthetic-1', 'puppeteer-core': 'synthetic-2', parse5: 'synthetic-3', sharp: 'synthetic-4' };
  await write('package.json', { dependencies });
  for (const [name, version] of Object.entries(dependencies)) await write(`node_modules/${name}/package.json`, { version });
  await write('experiment/manifests/toolchain.json', toolchain);
  await write('experiment/manifests/image-assets.json', { synthetic: true });
  await write('experiment/config/lighthouse.config.cjs', '/* synthetic fixture only */');
  await write('synthetic-source.txt', 'frozen synthetic source');
  await write('results/precision.json', { final_n: 30, synthetic: true });
  const definition = { platform: process.platform === 'win32' ? `Microsoft Windows NT ${os.release()}.0` : `${os.type()} ${os.release()}`,
    cpuModel: os.cpus()[0].model, logicalProcessors: os.cpus().length,
    toolchainManifestSha256: sha256(await fs.readFile(path.join(root, 'experiment/manifests/toolchain.json'))) };
  const environment = { environmentId: environmentIdFor(definition), definition };
  await write('experiment/manifests/environment-current.json', environment);
  const inputManifest = { files: { 'synthetic-source.txt': sha256(Buffer.from('frozen synthetic source')) } };
  await write('experiment/manifests/main-inputs.json', inputManifest);
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stderr); return result.stdout.trim();
  };
  git('init', '-q'); git('add', '.');
  git('-c', 'user.name=Synthetic Test', '-c', 'user.email=synthetic@example.invalid', 'commit', '-qm', 'synthetic fixture');
  const implementationCommit = verifiedCommit(root);
  const freeze = { complete: true, pilotApproved: true, sampleSizeFinalized: true, sampleSizeBlocks: 30,
    implementationCommit, environmentId: environment.environmentId,
    assetManifestSha256: sha256(await fs.readFile(path.join(root, 'experiment/manifests/image-assets.json'))),
    configSha256: sha256(await fs.readFile(path.join(root, 'experiment/config/lighthouse.config.cjs'))),
    integrityManifestSha256: sha256(await fs.readFile(path.join(root, 'experiment/manifests/main-inputs.json'))),
    precisionReportPath: 'results/precision.json',
    precisionReportSha256: sha256(await fs.readFile(path.join(root, 'results/precision.json'))) };
  await write('experiment/manifests/freeze.json', freeze);
  git('add', 'experiment/manifests/freeze.json');
  git('-c', 'user.name=Synthetic Test', '-c', 'user.email=synthetic@example.invalid', 'commit', '-qm', 'synthetic approved freeze');
  const result = await inspectRuntime(root, { requireFreeze: true });
  assert.equal(result.appCommit, verifiedCommit(root)); assert.equal(result.environmentId, environment.environmentId);
  await write('synthetic-source.txt', 'tampered synthetic source');
  await assert.rejects(() => inspectRuntime(root, { requireFreeze: true }), /FROZEN_INPUT_CHANGED/);
  await write('synthetic-source.txt', 'frozen synthetic source');
  await write('experiment/manifests/freeze.json', { ...freeze, complete: false });
  await assert.rejects(() => inspectRuntime(root, { requireFreeze: true }), /MAIN_BLOCKED/);
  await write('experiment/manifests/freeze.json', { ...freeze, note: 'synthetic uncommitted change' });
  await assert.rejects(() => inspectRuntime(root, { requireFreeze: true }), /FREEZE_NOT_COMMITTED/);
});
