import { execFile, spawn } from 'node:child_process';
import { dirname, join, win32 } from 'node:path';
import { promisify } from 'node:util';

// electron-builder's existing deterministic NSIS GUID for com.vera.cowork.
export const WINDOWS_INSTALL_KEY = 'Software\\779b75a3-e650-5cb6-9217-76a917cf6bbb';
export const WINDOWS_UPDATE_ARGS = ['--updated', '/S', '--force-run'] as const;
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

const waitAndInstall =
  verify +
  String.raw`
try {
  $parent = [Diagnostics.Process]::GetProcessById([int]$env:VERA_UPDATE_PID)
  # Pin the process before checking its image and signalling readiness. Use
  # the .NET image path, not PowerShell's extended .Path property.
  if ($parent.Handle -eq [IntPtr]::Zero -or $parent.HasExited) { throw 'Parent unavailable' }
  $actual = [IO.Path]::GetFullPath($parent.MainModule.FileName)
  $expected = [IO.Path]::GetFullPath($env:VERA_UPDATE_EXE)
  $comparer = [StringComparer]::OrdinalIgnoreCase
  if (!$comparer.Equals($actual, $expected)) {
    [Console]::WriteLine('PARENT_IMAGE_MISMATCH')
    exit 2
  }
} catch {
  [Console]::WriteLine('PARENT_PROCESS_UNAVAILABLE')
  exit 3
}
[Console]::WriteLine('READY')
if ([Console]::ReadLine() -cne 'INSTALL') { exit 0 }
try {
  if (!$parent.WaitForExit(30000)) { throw 'Cowork did not exit' }
  Verify-Update
  if (@(Get-Process -Name 'Vera Cowork' -ErrorAction SilentlyContinue).Length -ne 0) { throw 'Cowork is already running again' }
  $start = New-Object System.Diagnostics.ProcessStartInfo
  $start.FileName = $env:VERA_UPDATE_FILE
  $start.Arguments = '${WINDOWS_UPDATE_ARGS.join(' ')}'
  $start.WorkingDirectory = [IO.Path]::GetDirectoryName($env:VERA_UPDATE_FILE)
  $start.UseShellExecute = $false
  foreach ($key in 'VERA_UPDATE_FILE','VERA_UPDATE_EXE','VERA_UPDATE_SHA256','VERA_UPDATE_PID') { $start.EnvironmentVariables.Remove($key) }
  $installer = [Diagnostics.Process]::Start($start)
  if (!$installer) { throw 'Installer did not start' }
  $installer.WaitForExit()
  if ($installer.ExitCode -ne 0) { throw 'Installer failed' }
} catch {
  Add-Type -AssemblyName System.Windows.Forms
  $null = [Windows.Forms.MessageBox]::Show('The Cowork update could not be applied. Open Cowork again or use the approved installer.', 'Vera Cowork update')
  exit 1
} finally {
  Remove-Item -LiteralPath $env:VERA_UPDATE_FILE -ErrorAction SilentlyContinue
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
    VERA_UPDATE_PID: String(process.pid),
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
  await exec(binary, args(verify + '\nVerify-Update'), {
    env,
    signal,
    timeout: 20_000,
    windowsHide: true,
  });
}

export interface WindowsRestartHandoff {
  commit(): void;
  cancel(): void;
}

export async function prepareWindowsRestart(
  path: string,
  sha256: string,
  executable: string,
  signal: AbortSignal,
): Promise<WindowsRestartHandoff> {
  signal.throwIfAborted();
  const { env, binary, args } = command(path, sha256, executable);
  const child = spawn(binary, args(waitAndInstall), {
    env,
    detached: true,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  // Do not allow a background helper or a broken pipe to crash the main process.
  child.on('error', () => {});
  child.stdin.on('error', () => {});
  let settled = false;
  const cancel = () => {
    if (settled) return;
    settled = true;
    signal.removeEventListener('abort', cancel);
    child.stdin.destroy();
    child.stdout.destroy();
    child.kill();
  };
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => finish(Error('Windows restart did not become ready')), 8_000);
      let receipt = '';
      // The exit event may precede the last chunk of stdout on Windows.
      const onClose = (code: number | null) => finish(Error(
        `Windows restart helper stopped before readiness${code === null ? '' : ` (exit ${code})`}`,
      ));
      const onError = () => finish(Error('Windows restart helper could not start'));
      const onAbort = () => finish(Error('Windows restart preparation was cancelled'));
      const onData = (data: Buffer) => {
        receipt += data.toString('utf8');
        if (receipt.length > 128) finish(Error('Invalid Windows restart receipt'));
        else if (receipt.includes('\n')) {
          if (/^READY\r?\n$/.test(receipt)) finish();
          else if (/^PARENT_IMAGE_MISMATCH\r?\n$/.test(receipt))
            finish(Error('Windows restart helper found a different parent executable'));
          else if (/^PARENT_PROCESS_UNAVAILABLE\r?\n$/.test(receipt))
            finish(Error('Windows restart helper could not verify the parent process'));
          else finish(Error('Invalid Windows restart receipt'));
        }
      };
      const finish = (error?: Error) => {
        clearTimeout(timer);
        child.off('close', onClose);
        child.off('error', onError);
        child.stdout.off('data', onData);
        signal.removeEventListener('abort', onAbort);
        if (error) reject(error);
        else resolve();
      };
      child.stdout.on('data', onData);
      child.once('close', onClose);
      child.once('error', onError);
      signal.addEventListener('abort', onAbort, { once: true });
    });
    signal.throwIfAborted();
    if (child.exitCode !== null || child.signalCode !== null || child.stdin.destroyed)
      throw Error('Windows restart helper is no longer ready');
    signal.addEventListener('abort', cancel, { once: true });
    return {
      cancel,
      commit: () => {
        if (settled || child.exitCode !== null || child.signalCode !== null || child.stdin.destroyed)
          throw Error('Windows restart helper is no longer ready');
        signal.throwIfAborted();
        settled = true;
        signal.removeEventListener('abort', cancel);
        child.stdin.end('INSTALL\n');
        child.stdout.destroy();
        child.unref();
      },
    };
  } catch (error) {
    cancel();
    throw error;
  }
}
