import os from 'node:os';
import { spawnSync } from 'node:child_process';

function powershell(script) {
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8', windowsHide: true, timeout: 15_000
  });
  if (result.status !== 0) throw new Error(`OPERATIONAL_STATE_FAILED: ${(result.stderr || '').trim()}`);
  return result.stdout.replace(/^\uFEFF/, '').trim();
}

export function bootId(nowMs = Date.now(), uptimeSeconds = os.uptime()) {
  return new Date(Math.floor((nowMs - uptimeSeconds * 1000) / 60_000) * 60_000).toISOString();
}

export function captureOperationalState() {
  const runnerProcessName = process.execPath.replaceAll('\\', '/').split('/').at(-1).replace(/\.exe$/i, '');
  if (process.platform !== 'win32') {
    return { capturedAtUtc: new Date().toISOString(), bootId: bootId(), latestResumeUtc: null,
      powerConnected: true, batteryPercent: null, powerPlanId: 'non-windows-test', powerPlanName: 'non-windows-test',
      runnerProcessName, processes: [] };
  }
  const script = String.raw`
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class PowerState { [StructLayout(LayoutKind.Sequential)] public struct S { public byte AC; public byte Flag; public byte Percent; public byte Reserved; public int Lifetime; public int FullLifetime; } [DllImport("kernel32.dll")] public static extern bool GetSystemPowerStatus(out S s); }'
$s=New-Object PowerState+S; [PowerState]::GetSystemPowerStatus([ref]$s)|Out-Null
$scheme=(powercfg /getactivescheme | Out-String).Trim(); $m=[regex]::Match($scheme,'([0-9a-fA-F-]{36})\s*\((.+)\)')
$resume=$null; try { $resume=(Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-Power-Troubleshooter';Id=1} -MaxEvents 1 -ErrorAction Stop).TimeCreated.ToUniversalTime().ToString('o') } catch {}
$procs=Get-Process | Group-Object ProcessName | Sort-Object Name | ForEach-Object { [pscustomobject]@{name=$_.Name;count=$_.Count} }
[pscustomobject]@{ capturedAtUtc=[DateTime]::UtcNow.ToString('o'); powerConnected=($s.AC -eq 1); batteryPercent=if($s.Percent -eq 255){$null}else{[int]$s.Percent}; powerPlanId=$m.Groups[1].Value.ToLower(); powerPlanName=$m.Groups[2].Value; latestResumeUtc=$resume; processes=@($procs) } | ConvertTo-Json -Depth 5 -Compress`;
  return { ...JSON.parse(powershell(script)), bootId: bootId(), runnerProcessName };
}
