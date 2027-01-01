import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, win32 } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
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

// Publish empty files atomically without recreating a cancelled handoff directory.
const writeReceipt = String.raw`
$ErrorActionPreference = 'Stop'
function Write-Receipt($name) {
  $file = [IO.File]::Open([IO.Path]::Combine($env:VERA_UPDATE_HANDOFF, $name), [IO.FileMode]::CreateNew)
  $file.Dispose()
}
`;

const waitForParent =
  writeReceipt +
  String.raw`
Write-Receipt 'worker-started'
try {
  $parent = [Diagnostics.Process]::GetProcessById([int]$env:VERA_UPDATE_PID)
  # Pin the process before checking its image and signalling readiness. Use
  # the .NET image path, not PowerShell's extended .Path property.
  if ($parent.Handle -eq [IntPtr]::Zero -or $parent.HasExited) { throw 'Parent unavailable' }
  $actual = [IO.Path]::GetFullPath($parent.MainModule.FileName)
  $expected = [IO.Path]::GetFullPath($env:VERA_UPDATE_EXE)
  $comparer = [System.StringComparer]::OrdinalIgnoreCase
  if (!$comparer.Equals($actual, $expected)) {
    Write-Receipt 'parent-image-mismatch'
    exit 2
  }
} catch {
  Write-Receipt 'parent-unavailable'
  exit 3
}
$commit = [IO.Path]::Combine($env:VERA_UPDATE_HANDOFF, 'commit')
try {
  Write-Receipt 'ready'
  $clock = [Diagnostics.Stopwatch]::StartNew()
  while (![IO.Directory]::Exists($commit)) {
    if ($parent.HasExited -or ![IO.Directory]::Exists($env:VERA_UPDATE_HANDOFF) -or $clock.ElapsedMilliseconds -ge 60000) {
      # A commit and the parent exit can both be observed on this iteration.
      if (![IO.Directory]::Exists($commit)) { exit 0 }
      break
    }
    [System.Threading.Thread]::Sleep(50)
  }
  $parentExited = $parent.WaitForExit(30000)
} finally {
  $parent.Dispose()
  try { [IO.Directory]::Delete($commit) } catch {}
  foreach ($name in 'bootstrap-started','worker-launched','worker-started','ready') {
    try { [IO.File]::Delete([IO.Path]::Combine($env:VERA_UPDATE_HANDOFF, $name)) } catch {}
  }
  try { [IO.Directory]::Delete($env:VERA_UPDATE_HANDOFF) } catch {}
}
`;

const install =
  verify +
  String.raw`
try {
  if (!$parentExited) { throw 'Cowork did not exit' }
  Verify-Update
  if (@(Get-Process -Name 'Vera Cowork' -ErrorAction SilentlyContinue).Length -ne 0) { throw 'Cowork is already running again' }
  $start = New-Object System.Diagnostics.ProcessStartInfo
  $start.FileName = $env:VERA_UPDATE_FILE
  $start.Arguments = '${WINDOWS_UPDATE_ARGS.join(' ')}'
  $start.WorkingDirectory = [IO.Path]::GetDirectoryName($env:VERA_UPDATE_FILE)
  $start.UseShellExecute = $false
  foreach ($key in 'VERA_UPDATE_FILE','VERA_UPDATE_EXE','VERA_UPDATE_SHA256','VERA_UPDATE_PID','VERA_UPDATE_HANDOFF') { $start.EnvironmentVariables.Remove($key) }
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

// Node's detached flag sets DETACHED_PROCESS, under which Windows PowerShell
// can exit 0 without running the script. A direct non-detached child is also
// not sufficient: libuv assigns it to a kill-on-close job. That job permits
// silent breakaway for grandchildren. Launch through a bootstrap with no
// redirected pipes; readiness is independent of PowerShell console handles.
const launchWorker =
  writeReceipt +
  String.raw`
Write-Receipt 'bootstrap-started'
try {
  $start = New-Object System.Diagnostics.ProcessStartInfo
  $start.FileName = [IO.Path]::Combine($PSHOME, 'powershell.exe')
  $start.Arguments = '-NoLogo -NoProfile -NonInteractive -EncodedCommand ' + $env:VERA_UPDATE_WORKER_COMMAND
  $start.UseShellExecute = $false
  $start.CreateNoWindow = $true
  $start.EnvironmentVariables.Remove('VERA_UPDATE_WORKER_COMMAND')
  $worker = [Diagnostics.Process]::Start($start)
  if (!$worker) { throw 'Worker did not start' }
  try {
    Write-Receipt 'worker-launched'
    $worker.WaitForExit()
    exit $worker.ExitCode
  } finally { $worker.Dispose() }
} catch {
  Write-Receipt 'bootstrap-launch-failed'
  exit 4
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
  await exec(binary, args(`${verify}\nVerify-Update`), {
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
  return prepareWindowsRestartWorker(path, sha256, executable, signal, install);
}

/** Internal launcher shared with the no-installer Windows lifecycle fixture. */
export async function prepareWindowsRestartWorker(
  path: string,
  sha256: string,
  executable: string,
  signal: AbortSignal,
  afterExit: string,
): Promise<WindowsRestartHandoff> {
  signal.throwIfAborted();
  const { env, binary, args } = command(path, sha256, executable);
  // Inherit the Windows user's LocalAppData ACL, not an arbitrary TMP or
  // installer directory. Each attempt gets a new, unshared handoff path.
  if (!env.LOCALAPPDATA || !/^[a-z]:[\\/]/i.test(env.LOCALAPPDATA))
    throw Error('Windows update user directory unavailable');
  const handoffDir = mkdtempSync(join(env.LOCALAPPDATA, 'vera-cowork-handoff-'));
  const started = performance.now();
  const commitFile = join(handoffDir, 'commit');
  const removeUnarmedDirectory = () => {
    try {
      rmSync(handoffDir, { recursive: true, force: true });
    } catch {
      /* The worker may already have removed it. */
    }
  };
  const script = `${waitForParent}\n${afterExit}`;
  let child;
  try {
    child = spawn(binary, args(launchWorker), {
      env: {
        ...env,
        VERA_UPDATE_HANDOFF: handoffDir,
        VERA_UPDATE_WORKER_COMMAND: Buffer.from(script, 'utf16le').toString('base64'),
      },
      windowsHide: true,
      stdio: 'ignore',
    });
  } catch (error) {
    removeUnarmedDirectory();
    throw error;
  }
  let spawnFailed = false;
  child.on('error', () => {
    spawnFailed = true;
  });
  let settled = false;
  const cancel = () => {
    if (settled) return;
    settled = true;
    signal.removeEventListener('abort', cancel);
    removeUnarmedDirectory();
    child.kill();
  };
  const receipt = (name: string) => existsSync(join(handoffDir, name));
  const stopped = () => spawnFailed || child.exitCode !== null || child.signalCode !== null;
  try {
    for (;;) {
      signal.throwIfAborted();
      if (receipt('parent-image-mismatch'))
        throw Error('Windows restart helper found a different parent executable');
      if (receipt('parent-unavailable'))
        throw Error('Windows restart helper could not verify the parent process');
      if (receipt('bootstrap-launch-failed'))
        throw Error('Windows restart bootstrap could not launch the worker');
      if (spawnFailed) throw Error('Windows restart bootstrap could not start');
      if (receipt('ready') && receipt('worker-launched') && !stopped()) break;
      if (stopped() || performance.now() - started >= 8_000) {
        const stage = receipt('worker-started')
          ? 'parent verification'
          : receipt('worker-launched')
            ? 'worker startup'
            : receipt('bootstrap-started')
              ? 'worker launch'
              : 'bootstrap startup';
        throw Error(
          `Windows restart did not become ready (${stage}${child.exitCode === null ? '' : `, exit ${child.exitCode}`})`,
        );
      }
      await delay(50, undefined, { signal });
    }
    signal.throwIfAborted();
    signal.addEventListener('abort', cancel, { once: true });
    return {
      cancel,
      commit: () => {
        if (settled || stopped() || !receipt('ready') || performance.now() - started >= 30_000)
          throw Error('Windows restart helper is no longer ready');
        signal.throwIfAborted();
        // Publish the commit synchronously before Electron can quit. Unlike a
        // queued pipe write, this decision is not lost if the bootstrap dies.
        mkdirSync(commitFile);
        settled = true;
        signal.removeEventListener('abort', cancel);
        child.unref();
      },
    };
  } catch (error) {
    cancel();
    throw error;
  }
}
