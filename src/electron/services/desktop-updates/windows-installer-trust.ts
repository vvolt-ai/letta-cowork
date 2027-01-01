import { execFile } from 'node:child_process';
import { join, win32 } from 'node:path';
import { promisify } from 'node:util';

// electron-builder's existing deterministic NSIS GUID for com.vera.cowork.
const WINDOWS_INSTALL_KEY = 'Software\\779b75a3-e650-5cb6-9217-76a917cf6bbb';
const exec = promisify(execFile);

const verify = String.raw`
$ErrorActionPreference = 'Stop'
function InstallLocations($hive) {
  foreach ($view in 'Registry32', 'Registry64') {
    $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey($hive, $view)
    try {
      $key = $base.OpenSubKey('${WINDOWS_INSTALL_KEY}')
      if ($key) { try { $key.GetValue('InstallLocation') } finally { $key.Dispose() } }
    } finally { $base.Dispose() }
  }
}
function Verify-Update {
  $locations = @(InstallLocations 'CurrentUser' | Where-Object { $_ } | Select-Object -Unique)
  if (@(InstallLocations 'LocalMachine' | Where-Object { $_ }).Length -ne 0 -or $locations.Length -ne 1) { throw 'Not a single per-user installation' }
  $installed = [IO.Path]::GetFullPath([IO.Path]::Combine($locations[0], 'Vera Cowork.exe'))
  if ($installed -ne $env:VERA_UPDATE_EXE) { throw 'Wrong registered installation' }
  $current = Microsoft.PowerShell.Security\Get-AuthenticodeSignature -LiteralPath $installed
  $candidate = Microsoft.PowerShell.Security\Get-AuthenticodeSignature -LiteralPath $env:VERA_UPDATE_FILE
  if ($current.Status -ne 'Valid' -or $candidate.Status -ne 'Valid' -or
      [Convert]::ToBase64String($current.SignerCertificate.RawData) -cne [Convert]::ToBase64String($candidate.SignerCertificate.RawData)) { throw 'Installer signer does not match Cowork' }
  if ((Microsoft.PowerShell.Utility\Get-FileHash -LiteralPath $env:VERA_UPDATE_FILE -Algorithm SHA256).Hash -ine $env:VERA_UPDATE_SHA256) { throw 'Installer bytes changed' }
}
`;

function command(path: string, sha256: string, executable: string) {
  if (
    process.platform !== 'win32' ||
    !win32.isAbsolute(path) ||
    !win32.isAbsolute(executable) ||
    !/^[a-f0-9]{64}$/.test(sha256)
  )
    throw Error('Windows update unavailable');
  const root = process.env.SystemRoot;
  if (!root || !/^[a-z]:\\/i.test(root)) throw Error('Windows system directory unavailable');
  const env: NodeJS.ProcessEnv = {};
  for (const key of [
    'SystemRoot',
    'WINDIR',
    'TEMP',
    'TMP',
    'USERPROFILE',
    'LOCALAPPDATA',
    'APPDATA',
    'ProgramFiles',
    'ProgramData',
    'SystemDrive',
    'COMSPEC',
    'USERNAME',
    'USERDOMAIN',
  ]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  env.Path = `${join(root, 'System32')};${root}`;
  env.PSModulePath = join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'Modules');
  Object.assign(env, {
    VERA_UPDATE_FILE: path,
    VERA_UPDATE_EXE: executable,
    VERA_UPDATE_SHA256: sha256,
  });
  const binary = join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const args = (script: string) => [
    '-NoLogo',
    '-NoProfile',
    '-NonInteractive',
    '-EncodedCommand',
    Buffer.from(script, 'utf16le').toString('base64'),
  ];
  return { env, binary, args };
}

export async function verifyWindowsUpdate(
  path: string,
  sha256: string,
  executable: string,
  signal: AbortSignal,
) {
  const { env, binary, args } = command(path, sha256, executable);
  await exec(binary, args(`${verify}\nVerify-Update`), {
    env,
    signal,
    timeout: 20_000,
    windowsHide: true,
  });
}
