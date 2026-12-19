import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { HttpError } from './errors';

// Pass only base64 on stdin. Never interpolate credentials in a process command.
function run(action: 'Protect' | 'Unprotect', input: string): string {
  const script = [
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.Security',
    '$bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd())',
    '$result=[Security.Cryptography.ProtectedData]::' + action +
      '($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)',
    '[Console]::Out.Write([Convert]::ToBase64String($result))',
  ].join(';');
  const exe = path.join(process.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const result = spawnSync(exe, ['-NoProfile','-NonInteractive','-Command',script], {
    input, encoding: 'utf8', windowsHide: true, timeout: 15000,
  });
  if (result.status !== 0 || !result.stdout?.trim()) {
    throw new HttpError(503, 'Kunci API tidak dapat diproses. Periksa akun Windows dan izin PowerShell.', 'vault_failed');
  }
  return result.stdout.trim();
}

export function protect(json: string) {
  return run('Protect', Buffer.from(json).toString('base64'));
}

export function unprotect(blob: string) {
  return Buffer.from(run('Unprotect', blob), 'base64').toString('utf8');
}
