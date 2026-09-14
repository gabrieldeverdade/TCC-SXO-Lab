import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

const root = path.resolve(import.meta.dirname, '../..');
const config = JSON.parse(await fs.readFile(path.join(root, 'experiment/config/variants.json'), 'utf8'));
const template = await fs.readFile(path.join(root, config.template), 'utf8');
const variantsDir = path.join(root, 'variants');
await fs.mkdir(variantsDir, { recursive: true });

const generated = {};
for (const [id, variant] of Object.entries(config.variants)) {
  const html = template
    .replace('{{SCRIPT_ATTR}}', variant.scriptDefer ? ' defer' : '')
    .replace('{{HERO_LOADING}}', variant.heroLoading)
    .replace('{{HERO_DIMENSIONS}}', variant.heroDimensions ? ' width="1200" height="900"' : '');
  if (/\{\{[^}]+\}\}/.test(html)) throw new Error(`Placeholder não resolvido em ${id}`);
  const target = path.join(variantsDir, `${id}.html`);
  await fs.writeFile(target, html);
  generated[id] = {
    path: `variants/${id}.html`,
    bytes: Buffer.byteLength(html),
    sha256: crypto.createHash('sha256').update(html).digest('hex')
  };
}

const compressible = [
  ...Object.keys(config.variants).map((id) => `variants/${id}.html`),
  'app/assets/product.css',
  'app/assets/product.js'
];
const gzipDir = path.join(root, 'app/build/gzip');
await fs.mkdir(gzipDir, { recursive: true });
const compressionRecords = [];
for (const relative of compressible) {
  const input = await fs.readFile(path.join(root, relative));
  const safeName = relative.replace(/[\\/]/g, '__') + '.gz';
  const compressed = zlib.gzipSync(input, { level: 6, mtime: 0 });
  await fs.writeFile(path.join(gzipDir, safeName), compressed);
  compressionRecords.push({
    source: relative,
    gzip: `app/build/gzip/${safeName}`,
    level: 6,
    uncompressedBytes: input.length,
    compressedBytes: compressed.length,
    sourceSha256: crypto.createHash('sha256').update(input).digest('hex'),
    gzipSha256: crypto.createHash('sha256').update(compressed).digest('hex')
  });
}

await fs.writeFile(
  path.join(root, 'experiment/manifests/build.json'),
  JSON.stringify({ generatedAt: new Date().toISOString(), template: config.template, variants: generated }, null, 2) + '\n'
);
await fs.writeFile(
  path.join(root, 'experiment/manifests/compression.json'),
  JSON.stringify({ id: 'gzip-level-6-build', generatedAt: new Date().toISOString(), records: compressionRecords }, null, 2) + '\n'
);
console.log('Variantes R, L, D e J geradas deterministicamente.');
