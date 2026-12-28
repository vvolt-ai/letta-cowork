import { execFile } from 'node:child_process';
import { win32 } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
// Windows mode bits do not describe privacy. Validate the real DACL, and for
// contents validate the owner and DACL on the same handle used to read bytes.
const inspect = String.raw`
$ErrorActionPreference = 'Stop'
$path = $env:COWORK_PROFILE_PATH
$user = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$trusted = @($user, 'S-1-5-18', 'S-1-5-32-544')
function Assert-Private($acl) {
  $sd = [Security.AccessControl.RawSecurityDescriptor]::new($acl.GetSecurityDescriptorBinaryForm(), 0)
  if ($sd.Owner.Value -notin $trusted -or $null -eq $sd.DiscretionaryAcl) { throw 'Not private' }
  foreach ($ace in $sd.DiscretionaryAcl) {
    if ($ace -isnot [Security.AccessControl.QualifiedAce]) { throw 'Unknown access rule' }
    if ($ace.AceQualifier -ne 'AccessDenied' -and ($ace.AceQualifier -ne 'AccessAllowed' -or $ace.SecurityIdentifier.Value -notin $trusted)) { throw 'Not private' }
  }
}
$item = Get-Item -LiteralPath $path -Force
if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Reparse point' }
if ($env:COWORK_PROFILE_KIND -eq 'directory') {
  if (!$item.PSIsContainer) { throw 'Not a directory' }
  Assert-Private (Get-Acl -LiteralPath $path)
} else {
  if ($item.PSIsContainer) { throw 'Not a file' }
  $sharing = [IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete
  $stream = [IO.File]::Open($item.FullName, [IO.FileMode]::Open, [IO.FileAccess]::Read, $sharing)
  try {
    Assert-Private ($stream.GetAccessControl())
    $length = $stream.Length
    if ($length -gt 262144) { throw 'Too large' }
    $reader = [IO.BinaryReader]::new($stream)
    [Console]::Write([Convert]::ToBase64String($reader.ReadBytes([int]$length)))
  } finally { $stream.Dispose() }
}`;

export async function inspectWindowsProfile(path: string, kind: 'directory' | 'file'): Promise<string> {
  const root = process.env.SystemRoot ?? process.env.WINDIR;
  if (!root || !/^[a-z]:[\\/]/i.test(root) || !/^[a-z]:[\\/]/i.test(path)) throw Error('LETTA_REMOTE_PROFILE_NOT_PRIVATE');
  try {
    const { stdout } = await run(win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(inspect, 'utf16le').toString('base64'),
    ], {
      env: { SystemRoot: root, WINDIR: root, COWORK_PROFILE_PATH: path, COWORK_PROFILE_KIND: kind },
      windowsHide: true, timeout: 6_000, maxBuffer: 384 * 1024,
    });
    return Buffer.from(stdout, 'base64').toString('utf8');
  } catch { throw Error('LETTA_REMOTE_PROFILE_NOT_PRIVATE'); }
}
