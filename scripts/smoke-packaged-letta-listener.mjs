// Launch the unpacked listener wrapper and pinned CLI without enrolling a device.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { lettaListenerEnvironment } from '../dist-electron/services/remote-access/lettaRemoteProcess.js';

const [executable, resources] = process.argv.slice(2);
assert.ok(executable && resources, 'Pass the packaged Electron executable and resources directory');
const unpacked = resolve(resources, 'app.asar.unpacked');
const cliDir = join(unpacked, 'node_modules', '@letta-ai', 'letta-code');
const wrapper = join(unpacked, 'dist-electron', 'services', 'remote-access', 'lettaRemoteChild.cjs');
const version = JSON.parse(readFileSync(join(cliDir, 'package.json'), 'utf8')).version;
const home = realpathSync(mkdtempSync(join(tmpdir(), 'cowork-letta-package-')));
try {
  const output = execFileSync(resolve(executable), [wrapper, join(cliDir, 'letta.js'), '--version'], {
    cwd: home, env: lettaListenerEnvironment(home, 'fixture', process.env),
    encoding: 'utf8', timeout: 20_000, maxBuffer: 64 * 1024, windowsHide: true,
  });
  assert.ok(output.includes(version), 'Packaged listener did not launch the bundled Letta CLI');
  console.log(`Verified packaged Letta listener launcher (${process.platform}, CLI ${version}).`);
} finally { rmSync(home, { recursive: true, force: true }); }
