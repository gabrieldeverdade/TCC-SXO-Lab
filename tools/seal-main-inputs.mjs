import fs from 'node:fs/promises';
import path from 'node:path';
import { sha256 } from '../experiment/runner/runtime-integrity.mjs';

// Creates a candidate integrity manifest; does not approve or modify freeze.json.
const root = path.resolve(import.meta.dirname, '..');
const files = [];
async function walk(relative) {
  for (const entry of await fs.readdir(path.join(root, relative), { withFileTypes: true })) {
    if (entry.name === '__pycache__' || entry.name.endsWith('.pyc')) continue;
    const child = `${relative}/${entry.name}`;
    if (entry.isDirectory()) await walk(child); else if (entry.isFile()) files.push(child);
  }
}
for (const directory of ['app', 'variants', 'experiment/config', 'experiment/runner', 'experiment/randomization', 'analysis']) await walk(directory);
files.push('docs/especificacao-experimental-v1.0.md', 'docs/emenda-metodologica-v1.1.md', 'docs/pilot-summary.md',
  'package.json', 'package-lock.json',
  'experiment/manifests/image-assets.json', 'experiment/manifests/toolchain.json',
  'experiment/manifests/environment-current.json', 'experiment/manifests/build.json',
  'experiment/manifests/compression.json',
  'node_modules/lighthouse/package.json', 'node_modules/lighthouse/cli/index.js',
  'node_modules/lighthouse/core/index.js', 'node_modules/lighthouse/core/config/default-config.js',
  '.tools/python/Lib/site-packages/numpy-2.3.3.dist-info/METADATA',
  '.tools/python/Lib/site-packages/scipy-1.16.2.dist-info/METADATA');
const hashes = {};
for (const file of [...new Set(files)].sort()) hashes[file] = sha256(await fs.readFile(path.join(root, file)));
const manifest = { schemaVersion: '1.0', recordedAtUtc: new Date().toISOString(),
  purpose: 'Candidate immutable inputs for main; actual freeze approval remains pending', files: hashes };
const body = JSON.stringify(manifest, null, 2) + '\n';
await fs.writeFile(path.join(root, 'experiment/manifests/main-inputs.json'), body, { flag: 'wx' });
console.log(JSON.stringify({ files: Object.keys(hashes).length, sha256: sha256(Buffer.from(body)), freezeModified: false }, null, 2));
