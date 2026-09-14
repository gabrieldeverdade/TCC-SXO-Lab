import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');

test('testes Python de randomização e estatística sintética', () => {
  const result = spawnSync(path.join(root, '.tools/python/python.exe'), [
    '-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_*.py', '-v'
  ], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
