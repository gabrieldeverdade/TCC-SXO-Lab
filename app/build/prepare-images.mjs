import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '../..');
const originalDir = path.join(root, 'app/assets/originals');
const preparedDir = path.join(root, 'app/assets/prepared');
const publicDir = path.join(root, 'app/assets');

const jobs = [
  ['hero-front-original.png', 'hero-front.jpg', 1200, 900, 'hero'],
  ['side-original.png', 'side.jpg', 600, 450, 'secondary'],
  ['back-original.png', 'back.jpg', 600, 450, 'secondary'],
  ['compartments-original.png', 'compartments.jpg', 600, 450, 'secondary']
];

const sha256 = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');
await fs.mkdir(preparedDir, { recursive: true });

const records = [];
for (const [sourceName, outputName, width, height, role] of jobs) {
  const sourcePath = path.join(originalDir, sourceName);
  const outputPath = path.join(preparedDir, outputName);
  const source = await fs.readFile(sourcePath);
  const output = await sharp(source)
    .resize(width, height, { fit: 'cover', position: 'centre' })
    .flatten({ background: '#f5f5f5' })
    .jpeg({
      quality: 82,
      progressive: false,
      chromaSubsampling: '4:4:4',
      mozjpeg: false,
      optimiseCoding: false
    })
    .toBuffer();
  await fs.writeFile(outputPath, output);
  await fs.copyFile(outputPath, path.join(publicDir, outputName));

  const metadata = await sharp(output).metadata();
  records.push({
    role,
    source: `app/assets/originals/${sourceName}`,
    prepared: `app/assets/prepared/${outputName}`,
    served: `app/assets/${outputName}`,
    origin: 'OpenAI image generation, generated specifically for this academic artifact',
    license: 'Generated content used with permission for this project; no third-party stock asset',
    conversion: {
      encoder: 'sharp/libvips',
      sharpVersion: sharp.versions.sharp,
      libvipsVersion: sharp.versions.vips,
      width,
      height,
      fit: 'cover',
      position: 'centre',
      format: 'baseline JPEG',
      quality: 82,
      chromaSubsampling: '4:4:4',
      progressive: false,
      metadata: 'stripped'
    },
    image: {
      width: metadata.width,
      height: metadata.height,
      format: metadata.format,
      space: metadata.space,
      isProgressive: metadata.isProgressive,
      hasProfile: metadata.hasProfile,
      hasAlpha: metadata.hasAlpha
    },
    sourceBytes: source.length,
    preparedBytes: output.length,
    sourceSha256: sha256(source),
    preparedSha256: sha256(output)
  });
}

await fs.writeFile(
  path.join(root, 'experiment/manifests/image-assets.json'),
  JSON.stringify({ generatedAt: new Date().toISOString(), records }, null, 2) + '\n'
);
console.log(JSON.stringify(records.map(({ prepared, preparedBytes, preparedSha256 }) => ({
  prepared, preparedBytes, preparedSha256
})), null, 2));
