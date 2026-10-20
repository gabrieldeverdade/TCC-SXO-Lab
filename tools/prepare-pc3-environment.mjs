import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { captureOperationalState } from '../experiment/runner/operational-state.mjs';
import { sha256, environmentIdFor, readJson } from '../experiment/runner/runtime-integrity.mjs';

// Preparation only; never calls a CPU sampler, Chrome, Lighthouse or a collector.
const root = path.resolve(import.meta.dirname, '..');
const state = captureOperationalState();
const toolchainPath = path.join(root, 'experiment/manifests/toolchain.json');
const toolchain = await readJson(toolchainPath);
const config = await readJson(path.join(root, 'experiment/config/preflight-v1.1.json'));
if (!state.powerConnected || state.powerPlanId !== config.expectedPowerPlanId) throw new Error('PREPARATION_POWER_STATE_INVALID');
for (const name of ['node', 'chrome', 'python']) {
  if (sha256(await fs.readFile(path.join(root, toolchain.tools[name].path))) !== toolchain.tools[name].sha256) throw new Error(`TOOL_CHANGED: ${name}`);
}
const definition = { schemaVersion: '1.0', recordedAtUtc: new Date().toISOString(),
  platform: `Microsoft Windows NT ${os.release()}.0`, osName: os.version(),
  cpuModel: os.cpus()[0].model, logicalProcessors: os.cpus().length, ramGiB: os.totalmem() / 1024 ** 3,
  toolchainManifestSha256: sha256(await fs.readFile(toolchainPath)),
  powerPlanId: state.powerPlanId, powerPlanName: state.powerPlanName,
  powerConnectedAtPreparation: state.powerConnected };
const manifest = { environmentId: environmentIdFor(definition), definition,
  previousPlatform: toolchain.platform,
  authorization: 'User authorization of 2026-10-20 for operational/environment preparation; final freeze approval pending.' };
const target = path.join(root, 'experiment/manifests/environment-current.json');
await fs.writeFile(target, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
const report = { observedAtUtc: state.capturedAtUtc, powerConnected: state.powerConnected,
  powerPlanId: state.powerPlanId, processes: state.processes,
  closedApplications: [],
  reasonNoApplicationsClosed: 'Preparation can continue without closure. User browser/chat drafts, database and VM services left intact; ChatGPT/Codex retained for this task.',
  officialBaselineCollected: false, mainCollected: false };
await fs.mkdir(path.join(root, 'results/pc3-20261020'), { recursive: true });
await fs.writeFile(path.join(root, 'results/pc3-20261020/process-preparation.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(manifest, null, 2));
