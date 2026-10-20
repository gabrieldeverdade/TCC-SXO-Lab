import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

export const sha256 = (body) => crypto.createHash('sha256').update(body).digest('hex');
export const readJson = async (file) => JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));

export function checkedGit(root, args, run = spawnSync) {
  const result = run('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw Object.assign(new Error(`GIT_IDENTITY_FAILED: ${result.stderr?.trim() || result.error?.message || args.join(' ')}`), { code: 'GIT_IDENTITY_FAILED' });
  return result.stdout.trim();
}

export function verifiedCommit(root, run = spawnSync) {
  const commit = checkedGit(root, ['rev-parse', 'HEAD'], run);
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error('GIT_IDENTITY_FAILED: commit vazio ou inválido');
  return commit;
}

export function environmentIdFor(definition) {
  return sha256(Buffer.from(JSON.stringify(definition))).slice(0, 16);
}

export async function readEnvironment(root, relativePath = 'experiment/manifests/environment-current.json') {
  const target = path.resolve(root, relativePath);
  if (!target.startsWith(path.join(root, 'experiment/manifests') + path.sep)) throw new Error('ENVIRONMENT_PATH_INVALID');
  const manifest = await readJson(target);
  if (environmentIdFor(manifest.definition) !== manifest.environmentId) throw new Error('ENVIRONMENT_HASH_MISMATCH');
  const actualPlatform = process.platform === 'win32' ? `Microsoft Windows NT ${os.release()}.0` : `${os.type()} ${os.release()}`;
  if (manifest.definition.platform !== actualPlatform || manifest.definition.cpuModel !== os.cpus()[0]?.model ||
      manifest.definition.logicalProcessors !== os.cpus().length) throw new Error('ENVIRONMENT_CHANGED');
  const toolchainBody = await fs.readFile(path.join(root, 'experiment/manifests/toolchain.json'));
  if (sha256(toolchainBody) !== manifest.definition.toolchainManifestSha256) throw new Error('TOOLCHAIN_MANIFEST_CHANGED');
  return manifest;
}

export function assertFreezeValues(freeze, actual) {
  for (const key of ['complete', 'pilotApproved', 'sampleSizeFinalized']) {
    if (freeze[key] !== true) throw new Error(`MAIN_BLOCKED: ${key} não aprovado`);
  }
  if (freeze.sampleSizeBlocks !== 30) throw new Error('MAIN_BLOCKED: PC3 exige N=30');
  if (!/^[a-f0-9]{40}$/.test(freeze.implementationCommit ?? '')) throw new Error('MAIN_BLOCKED: implementationCommit inválido');
  for (const key of ['assetManifestSha256', 'configSha256', 'environmentId', 'integrityManifestSha256']) {
    if (!actual[key] || freeze[key] !== actual[key]) throw new Error(`MAIN_BLOCKED: ${key} divergente`);
  }
}

export async function inspectRuntime(root, { requireFreeze = false, proposedFreeze = null } = {}) {
  const appCommit = verifiedCommit(root);
  const freeze = proposedFreeze ?? await readJson(path.join(root, 'experiment/manifests/freeze.json'));
  const environment = await readEnvironment(root, freeze.environmentManifestPath);
  const toolchain = await readJson(path.join(root, 'experiment/manifests/toolchain.json'));
  if (process.version !== toolchain.tools.node.version) throw new Error('NODE_VERSION_MISMATCH');
  for (const name of ['node', 'chrome', 'python']) {
    const item = toolchain.tools[name];
    if (sha256(await fs.readFile(path.join(root, item.path))) !== item.sha256) throw new Error(`TOOL_BINARY_CHANGED: ${name}`);
  }
  for (const name of ['lighthouse', 'puppeteer-core', 'parse5', 'sharp']) {
    const installed = await readJson(path.join(root, 'node_modules', name, 'package.json'));
    const declared = await readJson(path.join(root, 'package.json'));
    if (installed.version !== declared.dependencies[name]) throw new Error(`DEPENDENCY_VERSION_CHANGED: ${name}`);
  }
  const assetManifestSha256 = sha256(await fs.readFile(path.join(root, 'experiment/manifests/image-assets.json')));
  const configSha256 = sha256(await fs.readFile(path.join(root, 'experiment/config/lighthouse.config.cjs')));
  const result = { appCommit, toolchain, environment, environmentId: environment.environmentId,
    assetManifestSha256, configSha256, freeze };
  if (requireFreeze) {
    const manifestPath = 'experiment/manifests/main-inputs.json';
    const integrityBody = await fs.readFile(path.join(root, manifestPath));
    result.integrityManifestSha256 = sha256(integrityBody);
    assertFreezeValues(freeze, result);
    if (!proposedFreeze) {
      const committedFreeze = checkedGit(root, ['show', `${appCommit}:experiment/manifests/freeze.json`]);
      if (JSON.stringify(JSON.parse(committedFreeze)) !== JSON.stringify(freeze)) throw new Error('FREEZE_NOT_COMMITTED');
    }
    checkedGit(root, ['merge-base', '--is-ancestor', freeze.implementationCommit, appCommit]);
    const committed = checkedGit(root, ['show', `${freeze.implementationCommit}:${manifestPath}`]);
    if (committed !== integrityBody.toString('utf8').trim()) throw new Error('FROZEN_INTEGRITY_MANIFEST_CHANGED');
    const integrity = JSON.parse(integrityBody);
    for (const [file, expected] of Object.entries(integrity.files)) {
      if (sha256(await fs.readFile(path.join(root, file))) !== expected) throw new Error(`FROZEN_INPUT_CHANGED: ${file}`);
    }
    checkedGit(root, ['diff', '--exit-code', freeze.implementationCommit, '--', ...Object.keys(integrity.files)]);
    const precision = await readJson(path.join(root, freeze.precisionReportPath));
    if (precision.final_n !== freeze.sampleSizeBlocks || sha256(await fs.readFile(path.join(root, freeze.precisionReportPath))) !== freeze.precisionReportSha256) {
      throw new Error('FROZEN_PRECISION_CHANGED');
    }
  }
  return result;
}
