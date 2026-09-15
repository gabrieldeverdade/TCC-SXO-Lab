import fs from 'node:fs/promises';
import path from 'node:path';

const phases = new Set(['qa', 'smoke', 'warmup', 'pilot', 'main']);

export async function assertPhaseAllowed(root, phase) {
  if (!phases.has(phase)) throw new Error(`Fase inválida: ${phase}`);
  if (phase === 'main') {
    const freeze = JSON.parse(await fs.readFile(path.join(root, 'experiment/manifests/freeze.json'), 'utf8'));
    const ready = freeze.complete === true &&
      freeze.sampleSizeFinalized === true &&
      freeze.pilotApproved === true &&
      typeof freeze.implementationCommit === 'string' &&
      typeof freeze.assetManifestSha256 === 'string' &&
      typeof freeze.configSha256 === 'string' &&
      typeof freeze.environmentId === 'string';
    if (!ready) {
      throw new Error('MAIN_BLOCKED: manifesto de congelamento incompleto; execute e aprove o piloto e fixe N antes da coleta principal.');
    }
  }
  return true;
}

export function phaseDataDirectory(root, phase) {
  if (!phases.has(phase)) throw new Error(`Fase inválida: ${phase}`);
  return path.join(root, 'data', phase);
}

export function assertPhaseIsolation(phase, targetPath) {
  const normalized = targetPath.replaceAll('\\', '/');
  if (['qa', 'smoke', 'warmup'].includes(phase) &&
      (/\/data\/pilot\//.test(normalized) || /\/data\/main\//.test(normalized))) {
    throw new Error(`PHASE_ISOLATION: ${phase} não pode gravar em pilot/main`);
  }
}

export function assertPreflightBypassAllowed(requested) {
  if (requested) throw new Error('PREFLIGHT_BYPASS_FORBIDDEN_V1_1: bypass indisponível em smoke, piloto e main.');
}
