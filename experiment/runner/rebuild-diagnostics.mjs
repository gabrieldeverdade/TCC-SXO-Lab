import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertPhaseIsolation, phaseDataDirectory } from './phase-guard.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const phase = process.argv.find((arg) => arg.startsWith('--phase='))?.split('=')[1];
if (!['qa', 'smoke', 'warmup', 'pilot', 'main'].includes(phase)) throw new Error('Fase obrigatória/inválida');
const directory = phaseDataDirectory(root, phase);
const runsPath = path.join(directory, 'runs.jsonl');
const rows = (await fs.readFile(runsPath, 'utf8')).trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);

for (const name of ['resource_requests.jsonl', 'lcp_candidates.jsonl', 'layout_shifts.jsonl']) {
  const target = path.join(directory, name);
  assertPhaseIsolation(phase, target);
  const contents = [];
  for (const row of rows) {
    if (!row.lhr_path) continue;
    const source = path.join(root, path.dirname(row.lhr_path), name);
    try {
      contents.push(await fs.readFile(source, 'utf8'));
    } catch {}
  }
  await fs.writeFile(target, contents.join(''));
}
console.log(`Diagnósticos de ${phase} reconstruídos a partir de raw sem alterar os arquivos brutos.`);
