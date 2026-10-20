import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

// The deterministic-build test writes its fixtures; isolate them from frozen inputs.
const root = path.resolve(import.meta.dirname, '..');
const id = new Date().toISOString().replace(/[:.]/g, '-');
const sandbox = path.join(root, 'tmp', `pc3-tests-${id}`);
await fs.mkdir(sandbox, { recursive: true });
for (const directory of ['app', 'variants', 'experiment', 'tests', 'analysis', 'docs']) {
  await fs.cp(path.join(root, directory), path.join(sandbox, directory), { recursive: true });
}
for (const file of ['package.json', 'package-lock.json']) {
  await fs.copyFile(path.join(root, file), path.join(sandbox, file));
}
for (const directory of ['pilot', 'main', 'qa', 'warmup']) {
  await fs.cp(path.join(root, 'data', directory), path.join(sandbox, 'data', directory), { recursive: true });
}
for (const directory of ['node_modules', '.tools']) {
  if (directory === 'node_modules') {
    await fs.cp(path.join(root, directory), path.join(sandbox, directory), { recursive: true });
  } else {
    for (const runtime of ['node', 'python', 'chrome']) {
      await fs.cp(path.join(root, '.tools', runtime), path.join(sandbox, '.tools', runtime), { recursive: true });
    }
  }
}
const resultDirectory = path.join(root, 'results/pc3-20261020');
await fs.mkdir(resultDirectory, { recursive: true });
const child = spawn(path.join(root, '.tools/node/node.exe'), ['--test', '--test-concurrency=1'], {
  cwd: sandbox, windowsHide: true
});
const chunks = [];
for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => { chunks.push(data); process.stdout.write(data); });
const exitCode = await new Promise((resolve, reject) => { child.on('error', reject); child.on('exit', resolve); });
await fs.writeFile(path.join(resultDirectory, `tests-${id}.txt`), Buffer.concat(chunks), { flag: 'wx' });
await fs.writeFile(path.join(resultDirectory, `tests-${id}.json`), JSON.stringify({
  sourceRoot: root, isolatedWorkspace: sandbox, startedFrom: 'unchanged frozen inputs', exitCode
}, null, 2) + '\n', { flag: 'wx' });
process.exitCode = exitCode ?? 1;
