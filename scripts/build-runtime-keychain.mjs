import { execFileSync } from 'node:child_process';
import { mkdirSync, renameSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

if (process.platform === 'darwin') {
  const directory = fileURLToPath(new URL('../dist-electron/native/', import.meta.url));
  const source = fileURLToPath(new URL('./native/cowork-runtime-keychain.c', import.meta.url));
  const target = `${directory}cowork-runtime-keychain`;
  const staging = `${target}.${process.pid}`;
  mkdirSync(directory, { recursive: true });
  try {
    execFileSync('/usr/bin/xcrun', ['clang', '-arch', 'arm64', '-arch', 'x86_64',
      '-mmacosx-version-min=11.0', '-O2', '-Wall', '-Wextra', '-Werror', '-Wno-deprecated-declarations',
      '-framework', 'CoreFoundation', '-framework', 'Security', source, '-o', staging], { stdio: 'inherit' });
    execFileSync('/usr/bin/codesign', ['--sign', '-', '--force', '--identifier',
      'com.vera.cowork.runtime-keychain', staging], { stdio: 'inherit' });
    execFileSync('/usr/bin/codesign', ['--verify', '--strict', staging], { stdio: 'inherit' });
    renameSync(staging, target);
  } finally { rmSync(staging, { force: true }); }
}
