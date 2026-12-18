import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const bundle = process.argv[2];
if (process.platform !== 'darwin' || !bundle?.endsWith('.app')) {
  throw Error('Usage on macOS: node scripts/smoke-packaged-desktop.mjs <Cowork.app>');
}
const archive = resolve(bundle, 'Contents/Resources/app.asar');
const electron = createRequire(import.meta.url)('electron');
const fixture = fileURLToPath(new URL('../test/fixtures/packaged-desktop-import.cjs', import.meta.url));
const profile = mkdtempSync(join(tmpdir(), 'cowork-package-smoke-'));
try {
  // Do not inherit real account credentials, configuration, or Node loader flags.
  const result = spawnSync(electron, [fixture, profile, archive], {
    cwd: profile,
    env: { HOME: profile, TMPDIR: profile, PATH: '/usr/bin:/bin' },
    encoding: 'utf8',
    timeout: 20_000,
  });
  if (result.error || result.status !== 0 || !result.stdout?.includes('COWORK_PACKAGED_IMPORT_OK')) {
    console.error(result.stderr?.trim() || result.error?.message || 'No packaged import receipt.');
    process.exitCode = 1;
  } else {
    console.log('Packaged Cowork desktop services import in Electron (app initialization not called).');
  }
} finally {
  rmSync(profile, { recursive: true, force: true });
}
