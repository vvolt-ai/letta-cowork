import { execFile } from 'node:child_process';
import { userInfo } from 'node:os';
import { win32 } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
// Device state requires a private DACL, checked on the same handle used for
// file reads. Letta owns its shared settings file and Windows governs access.
const inspect = String.raw`
$ErrorActionPreference = 'Stop'
$PSModuleAutoLoadingPreference = 'None'
$path = $env:COWORK_PROFILE_PATH
$identity = [Security.Principal.WindowsIdentity]::GetCurrent().User
$trusted = @($identity.Value, 'S-1-5-18', 'S-1-5-32-544')
function Assert-Private($acl) {
  $sd = [Security.AccessControl.RawSecurityDescriptor]::new($acl.GetSecurityDescriptorBinaryForm(), 0)
  if ($sd.Owner.Value -notin $trusted -or $null -eq $sd.DiscretionaryAcl) { exit 23 }
  foreach ($ace in $sd.DiscretionaryAcl) {
    if ($ace -isnot [Security.AccessControl.QualifiedAce]) { exit 23 }
    if ($ace.AceQualifier -ne 'AccessDenied' -and ($ace.AceQualifier -ne 'AccessAllowed' -or $ace.SecurityIdentifier.Value -notin $trusted)) { exit 23 }
  }
}
if ($env:COWORK_PROFILE_KIND -eq 'directory') {
  # Apply a private DACL at creation, not after inheriting the parent's ACL.
  # CreateDirectory with a security descriptor does not modify existing dirs.
  $security = [Security.AccessControl.DirectorySecurity]::new()
  $security.SetAccessRuleProtection($true, $false)
  foreach ($sid in $trusted) {
    $rule = [Security.AccessControl.FileSystemAccessRule]::new(
      [Security.Principal.SecurityIdentifier]::new($sid), 'FullControl',
      'ContainerInherit,ObjectInherit', 'None', 'Allow')
    $security.AddAccessRule($rule)
  }
  [void][IO.Directory]::CreateDirectory($path, $security)
}
$attributes = [IO.File]::GetAttributes($path)
if ($attributes -band [IO.FileAttributes]::ReparsePoint) { exit 23 }
if ($env:COWORK_PROFILE_KIND -eq 'directory') {
  if (!($attributes -band [IO.FileAttributes]::Directory)) { exit 23 }
  Assert-Private ([IO.Directory]::GetAccessControl($path))
} else {
  if ($attributes -band [IO.FileAttributes]::Directory) { exit 23 }
  $sharing = [IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete
  $stream = [IO.File]::Open($path, [IO.FileMode]::Open, [IO.FileAccess]::Read, $sharing)
  try {
    if ($env:COWORK_PROFILE_KIND -eq 'file') { Assert-Private ($stream.GetAccessControl()) }
    $length = $stream.Length
    if ($length -gt 262144) { exit 23 }
    $reader = [IO.BinaryReader]::new($stream)
    [Console]::Write([Convert]::ToBase64String($reader.ReadBytes([int]$length)))
  } finally { $stream.Dispose() }
}`;

export function inspectWindowsProfile(path: string, kind: 'directory' | 'file', signal?: AbortSignal): Promise<string> {
  return runWindowsProfileCheck(path, kind, signal);
}

export function readWindowsLettaSettings(home: string, signal: AbortSignal): Promise<string> {
  return runWindowsProfileCheck(win32.join(home, '.letta', 'settings.json'), 'settings', signal);
}

async function runWindowsProfileCheck(path: string, kind: 'directory' | 'file' | 'settings', signal?: AbortSignal): Promise<string> {
  const root = process.env.SystemRoot ?? process.env.WINDIR;
  if (!root || !/^[a-z]:[\\/]/i.test(root) || !/^[a-z]:[\\/]/i.test(path)) throw Error('LETTA_REMOTE_PROFILE_NOT_PRIVATE');
  try {
    const home = userInfo().homedir;
    const system32 = win32.join(root, 'System32');
    const { stdout } = await run(win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(inspect, 'utf16le').toString('base64'),
    ], {
      cwd: system32,
      env: {
        SystemRoot: root, WINDIR: root, PATH: system32, USERPROFILE: home,
        LOCALAPPDATA: win32.join(home, 'AppData', 'Local'), APPDATA: win32.join(home, 'AppData', 'Roaming'),
        TEMP: process.env.TEMP ?? win32.join(home, 'AppData', 'Local', 'Temp'),
        TMP: process.env.TMP ?? win32.join(home, 'AppData', 'Local', 'Temp'),
        COWORK_PROFILE_PATH: path, COWORK_PROFILE_KIND: kind,
      },
      signal, windowsHide: true, timeout: 15_000, maxBuffer: 384 * 1024,
    });
    return Buffer.from(stdout, 'base64').toString('utf8');
  } catch (error) {
    signal?.throwIfAborted();
    // execFile failures can contain helper output. Keep only fixed categories.
    const { code, killed } = error as { code?: string | number; killed?: boolean };
    if (code === 23) throw Error('LETTA_REMOTE_PROFILE_NOT_PRIVATE');
    if (killed) throw Error('LETTA_REMOTE_WINDOWS_ACL_TIMEOUT');
    throw Error('LETTA_REMOTE_WINDOWS_ACL_CHECK_FAILED');
  }
}
