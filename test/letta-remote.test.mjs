import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { LettaRemoteController } from '../dist-electron/services/remote-access/lettaRemoteController.js';
import { confirmedListenerLease, launchBundledLettaListener, lettaListenerEnvironment } from '../dist-electron/services/remote-access/lettaRemoteProcess.js';
import { supportsLettaRemote } from '../dist-electron/services/remote-access/lettaRemotePlatform.js';
import { inspectWindowsProfile } from '../dist-electron/services/remote-access/lettaRemoteWindowsProfile.js';

const target = { owner: 'ab'.repeat(32), name: 'Fixture Mac' };
const connecting = '[01:02:03.000] Registered: connectionId=lease-1\n';
const connected = '[01:02:04.000] Connected. Awaiting instructions.\n';
const windows = process.platform === 'win32';

async function until(check) {
  const deadline = Date.now() + (windows ? 20_000 : 4_000);
  do {
    if (await check()) return;
    await delay(10);
  } while (Date.now() < deadline);
  assert.fail('Fixture condition did not settle');
}

const windowsAcl = (path, ...args) => execFileSync(join(process.env.SystemRoot, 'System32', 'icacls.exe'), [path, ...args]);

test('Letta registration receipt requires connect after the latest lease; ambient auth and channel settings are excluded', () => {
  assert.equal(confirmedListenerLease(connecting), undefined);
  assert.equal(confirmedListenerLease(connecting + connected), 'lease-1');
  assert.equal(confirmedListenerLease((connecting + connected).replaceAll('\n', '\r\n')), 'lease-1');
  assert.equal(confirmedListenerLease(connecting + connected + '[01:02:05.000] Reconnecting (attempt 1)'), undefined);
  assert.equal(confirmedListenerLease(connecting + connected + '[01:02:05.000] Re-registered: connectionId=lease-2\n' + connected), 'lease-2');
  const env = lettaListenerEnvironment('/private/lettahome', 'device-1', {
    PATH: '/usr/bin', HOME: '/ambient', LETTA_BASE_URL: 'http://wrong.invalid', LETTA_API_KEY: 'fixture',
    COWORK_TOKEN: 'fixture', NODE_OPTIONS: '--test', LETTA_RESTORE_ENABLED_CHANNELS: '1',
  });
  assert.equal(env.HOME, '/private/lettahome');
  assert.equal(env.LETTA_LISTENER_INSTANCE_ID, 'cowork:device-1');
  for (const name of ['LETTA_BASE_URL', 'LETTA_API_KEY', 'COWORK_TOKEN', 'NODE_OPTIONS', 'LETTA_RESTORE_ENABLED_CHANNELS']) assert.equal(env[name], undefined);
});

test('all Cowork desktop platforms are eligible and listener environments keep only platform essentials', () => {
  for (const platform of ['darwin', 'linux', 'win32']) assert.equal(supportsLettaRemote(platform), true);
  assert.equal(supportsLettaRemote('freebsd'), false);
  const win = lettaListenerEnvironment('C:\\Users\\Fixture Account', 'fixture', {
    Path: 'C:\\Windows\\System32', SYSTEMROOT: 'C:\\Windows', TEMP: 'C:\\Temp', LETTA_API_KEY: 'excluded',
  }, 'win32');
  assert.equal(win.PATH, 'C:\\Windows\\System32');
  assert.equal(win.Path, undefined);
  assert.equal(win.SystemRoot, 'C:\\Windows');
  assert.equal(win.TEMP, 'C:\\Temp');
  assert.equal(win.USERPROFILE, 'C:\\Users\\Fixture Account');
  assert.equal(win.LETTA_API_KEY, undefined);
  const linux = lettaListenerEnvironment('/fixture', 'fixture', { DISPLAY: ':1', DBUS_SESSION_BUS_ADDRESS: 'fixture-socket', NODE_OPTIONS: '--test' }, 'linux');
  assert.equal(linux.DISPLAY, ':1');
  assert.equal(linux.DBUS_SESSION_BUS_ADDRESS, 'fixture-socket');
  assert.equal(linux.NODE_OPTIONS, undefined);
});

test('startup errors distinguish a Windows ACL timeout from a non-private profile without exposing raw helper output', async () => {
  for (const [code, message] of [
    ['LETTA_REMOTE_WINDOWS_ACL_TIMEOUT', /did not verify .* in time/],
    ['LETTA_REMOTE_WINDOWS_ACL_CHECK_FAILED', /could not verify/],
    ['LETTA_REMOTE_PROFILE_NOT_PRIVATE', /requires a private listener profile/],
    ['arbitrary subprocess output', /^Could not start the bundled Letta listener\.$/],
  ]) {
    const controller = new LettaRemoteController(async () => { throw Error(code); }, () => {});
    controller.setTarget(target);
    await until(() => controller.getState().status === 'error');
    assert.match(controller.getState().message, message);
  }
});

test('listener exit reports only a safe reason for OAuth, registration, and unknown failures', async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'cowork-letta-exit-reason-')));
  const userHome = join(dir, 'home');
  const cli = join(dir, 'fixture.mjs');
  const privateDetail = 'fixture-private-detail https://example.invalid/private';
  try {
    await mkdir(userHome);
    for (const [stdout, stderr, expected] of [
      ['No API key found. Starting OAuth login...', ['OAuth login ', 'failed: ' + privateDetail + '\r\n'], /could not complete sign-in/],
      ['Authenticated successfully.', ['Failed to start listener: Network error: ' + privateDetail], /could not register this computer/],
      ['Authenticated successfully.', ['Failed to start listener: ' + privateDetail + '\n'], /could not finish starting/],
      ['Authenticated successfully.', ['x'.repeat(650), 'OAuth login failed: ' + privateDetail + '\n'], /^The Letta listener exited\./],
    ]) {
      await writeFile(cli, `
        await new Promise(resolve => process.stdout.write(${JSON.stringify(stdout + '\n')}, resolve));
        for (const chunk of ${JSON.stringify(stderr)}) {
          await new Promise(resolve => process.stderr.write(chunk, resolve));
        }
        process.exit(1);
      `);
      const states = [];
      const controller = new LettaRemoteController((next, signal, signIn) => launchBundledLettaListener({
        cli, dataRoot: join(dir, 'profiles'), userHome,
      }, next, signal, signIn), () => states.push(controller.getState()));
      try {
        controller.setTarget(target);
        await until(() => controller.getState().status === 'error');
        assert.match(controller.getState().message, expected);
        assert.doesNotMatch(JSON.stringify(states), /fixture-private-detail|example\.invalid/);
      } finally { await controller.shutdown(); }
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('disable and re-enable do not overlap owned children; losing verification is not a Stop receipt', async () => {
  const attempts = [];
  const states = [];
  const controller = new LettaRemoteController(async (next, _signal, signIn) => {
    const attempt = { next, stopped: 0, online: true };
    const exit = new Promise(resolve => { attempt.exit = resolve; });
    attempts.push(attempt);
    signIn({ status: 'pending', userCode: 'TEST-CODE' });
    return { exited: exit, stop: () => { attempt.stopped++; return true; }, probe: async () => attempt.online ? 'online' : 'cloud-lease-unconfirmed' };
  }, () => states.push(controller.getState()), 5, 80);
  controller.setTarget(target);
  await until(() => controller.getState().status === 'online');
  assert.ok(states.some(state => state.userCode === 'TEST-CODE'));
  assert.equal(controller.getState().userCode, undefined);
  attempts[0].online = false;
  await until(() => controller.getState().status === 'offline');
  assert.match(controller.getState().message, /did not confirm this listener’s current connection/);
  controller.setTarget();
  controller.setTarget({ ...target, name: 'Different Mac name' });
  assert.equal(controller.getState().status, 'stopping');
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].stopped, 1);
  await until(() => controller.getState().message?.includes('not confirmed'));
  attempts[0].exit('sign-in-failed');
  await until(() => attempts.length === 2 && controller.getState().status === 'online');
  assert.ok(!states.some(state => state.status === 'error'), 'A stopped attempt cannot publish its failure');
  assert.equal(attempts[1].next.name, 'Different Mac name');
  const stopped = controller.shutdown();
  attempts[1].exit();
  await stopped;
  assert.equal(controller.getState().status, 'disabled');
});

test('late startup cannot revive a revoked target', async () => {
  let finishLaunch, stopped = 0, finishExit;
  const controller = new LettaRemoteController(() => new Promise(resolve => { finishLaunch = resolve; }), () => {}, 5, 100);
  controller.setTarget(target);
  await until(() => finishLaunch);
  controller.setTarget();
  finishLaunch({
    stop: () => { stopped++; return true; },
    exited: new Promise(resolve => { finishExit = resolve; }),
    probe: () => assert.fail('Revoked attempt must not be checked'),
  });
  await until(() => stopped === 1);
  finishExit();
  await until(() => controller.getState().status === 'disabled');
});

test('late Cloud readback after disable cannot mark the Mac online', async () => {
  let finishProbe, finishExit;
  const statuses = [];
  const controller = new LettaRemoteController(async () => ({
    stop: () => true,
    exited: new Promise(resolve => { finishExit = resolve; }),
    probe: () => new Promise(resolve => { finishProbe = resolve; }),
  }), () => statuses.push(controller.getState().status), 5, 100);
  controller.setTarget(target);
  await until(() => finishProbe);
  controller.setTarget();
  finishProbe('online');
  finishExit();
  await until(() => controller.getState().status === 'disabled');
  assert.deepEqual(statuses, ['connecting', 'stopping', 'disabled']);
});

test('sign-in code clears on authentication and late child output cannot expose an old code', async () => {
  let publish, finishExit;
  const controller = new LettaRemoteController(async (_target, _signal, signIn) => {
    publish = signIn;
    return { stop: () => true, exited: new Promise(resolve => { finishExit = resolve; }), probe: async () => 'listener-not-ready' };
  }, () => {}, 50, 100);
  controller.setTarget(target);
  await until(() => publish);
  publish({ status: 'pending', userCode: 'TEST-CODE' });
  assert.deepEqual(controller.getState(), { status: 'sign-in-required', userCode: 'TEST-CODE' });
  publish({ status: 'complete' });
  assert.deepEqual(controller.getState(), { status: 'connecting' });
  controller.setTarget();
  publish({ status: 'pending', userCode: 'LATE-CODE' });
  assert.deepEqual(controller.getState(), { status: 'stopping' });
  finishExit();
  await until(() => controller.getState().status === 'disabled');
});

test('starts in the user home, keeps private device state, and checks the exact Cloud receipt', async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'cowork-letta-listener-test-')));
  const cli = join(dir, 'simulated-bundled-cli.mjs');
  const dataRoot = join(dir, 'profiles');
  const userHome = join(dir, 'user home');
  const registry = join(userHome, '.letta/mods/packages.json');
  const packages = JSON.stringify({ packages: [{ source: 'npm:@verivolt/letta-code-vera', enabled: true }] });
  let listener;
  try {
    if (windows) await inspectWindowsProfile(userHome, 'directory');
    await mkdir(join(userHome, '.letta/mods'), { recursive: true });
    // Reproduce Lina's ACL shape: settings.json inherits an extra Allow entry.
    if (windows) windowsAcl(join(userHome, '.letta'), '/grant', '*S-1-1-0:(OI)(CI)(RX)');
    await writeFile(registry, packages);
    await writeFile(cli, `
      import assert from 'node:assert/strict';
      import { mkdir, readFile, writeFile } from 'node:fs/promises';
      import { join } from 'node:path';
      assert.deepEqual(process.argv.slice(2), ['server', '--computer-name=Fixture Mac']);
      assert.equal(process.cwd(), ${JSON.stringify(userHome)});
      assert.equal(process.env.HOME, ${JSON.stringify(userHome)});
      assert.equal(process.env.LETTA_API_KEY, undefined);
      assert.equal(process.env.COWORK_TOKEN, undefined);
      assert.equal(process.env.VERA_COWORK_ENV_PATH, undefined);
      assert.equal(process.env.COWORK_LETTA_REMOTE_LISTENER, undefined);
      assert.equal(await readFile(${JSON.stringify(registry)}, 'utf8'), ${JSON.stringify(packages)});
      const log = join(process.env.HOME, '.letta/logs/remote/fixture.log');
      await mkdir(join(process.env.HOME, '.letta/logs/remote'), { recursive: true });
      process.stdout.write('No API key found. Starting OAuth ');
      process.stdout.write('login...\\n');
      console.log('If it did not open, visit: https://app.letta.com/oauth/device?userCode=TEST-CODE');
      console.log('Your code: not-a-valid-code');
      process.stdout.write('Your code: TEST-');
      process.stdout.write('CODE\\n');
      console.log('Authenticated successfully.');
      console.log('Log file: ' + log);
      await writeFile(log, ${JSON.stringify(connecting + connected)});
      await writeFile(join(process.env.HOME, '.letta/settings.json'), JSON.stringify({ env: { LETTA_API_KEY: 'synthetic-fixture-only' } }));
      const id = process.env.LETTA_LISTENER_DEVICE_ID;
      await writeFile(join(process.env.HOME, 'fixture-device'), id);
      process.on('SIGTERM', async () => {
        await writeFile(join(process.env.HOME, 'fixture-clean-exit'), 'flushed');
        process.exit(0);
      });
      setInterval(() => {}, 500);
    `);
    const signIn = [];
    let accepted = false;
    let cloudError;
    let cloudChecks = 0;
    const signal = new AbortController().signal;
    listener = await launchBundledLettaListener({
      cli, dataRoot, userHome, verifyLease: async ({ apiKey, lease, deviceId }) => {
        cloudChecks++;
        assert.equal(apiKey, 'synthetic-fixture-only');
        assert.match(deviceId, /^[a-f\d-]{36}$/);
        assert.equal(lease, 'lease-1');
        if (cloudError) throw cloudError;
        return accepted;
      },
    }, target, signal, update => signIn.push(update));
    await until(() => signIn.length === 3);
    assert.deepEqual(signIn, [{ status: 'pending' }, { status: 'pending', userCode: 'TEST-CODE' }, { status: 'complete' }]);
    const deviceId = await readFile(join(dataRoot, target.owner, 'device-id'), 'utf8');
    await until(async () => (await readFile(join(userHome, 'fixture-device'), 'utf8').catch(() => '')) === deviceId);
    const readyLog = join(userHome, '.letta/logs/remote/fixture.log');
    const settings = join(userHome, '.letta/settings.json');
    assert.equal(await listener.probe(signal), 'cloud-lease-unconfirmed', 'Successful OAuth does not prove the listener is online');
    cloudError = Object.assign(Error('unsafe raw error'), { status: 401 });
    assert.equal(await listener.probe(signal), 'cloud-auth-rejected');
    cloudError = Error('synthetic transport error');
    assert.equal(await listener.probe(signal), 'cloud-check-failed');
    cloudError = undefined;
    accepted = true;
    assert.equal(await listener.probe(signal), 'online');
    if (windows) {
      await assert.rejects(inspectWindowsProfile(settings, 'file'), { message: 'LETTA_REMOTE_PROFILE_NOT_PRIVATE' });
      const checksBeforeDenial = cloudChecks;
      windowsAcl(settings, '/deny', '*S-1-1-0:(RD)');
      try {
        await assert.rejects(readFile(settings), { code: /^(EACCES|EPERM)$/ });
        assert.equal(await listener.probe(signal), 'credentials-unreadable');
        assert.equal(cloudChecks, checksBeforeDenial, 'Do not contact Cloud when Windows denies the read');
      } finally { windowsAcl(settings, '/remove:d', '*S-1-1-0'); }
    } else {
      await chmod(settings, 0o644);
      assert.equal(await listener.probe(signal), 'credentials-not-private', 'POSIX settings must still be private');
      await chmod(settings, 0o600);
    }
    assert.equal(await listener.probe(signal), 'online');
    await writeFile(settings, JSON.stringify({ env: { LETTA_API_KEY: 'must-not-reach-cloud', LETTA_BASE_URL: 'https://other.example' } }));
    assert.equal(await listener.probe(signal), 'credentials-missing');
    await writeFile(readyLog, connecting + connected + '[01:02:05.000] Disconnected.\n');
    assert.equal(await listener.probe(signal), 'listener-not-ready');
    assert.equal(listener.stop(), true);
    await listener.exited;
    assert.equal(await readFile(join(userHome, 'fixture-clean-exit'), 'utf8'), 'flushed');
    assert.equal(await readFile(registry, 'utf8'), packages);
  } finally {
    if (listener) { listener.stop(); await listener.exited; }
    await rm(dir, { recursive: true, force: true });
  }
});

test('refuses a non-private Cowork device directory before launching any executable', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cowork-letta-listener-perms-'));
  try {
    const shared = join(dir, 'public');
    if (windows) {
      await inspectWindowsProfile(shared, 'directory');
      windowsAcl(shared, '/grant', '*S-1-1-0:(RX)');
    } else await mkdir(shared, { mode: 0o755 });
    await assert.rejects(launchBundledLettaListener({ cli: '/must-not-launch', dataRoot: join(dir, 'public'), userHome: dir }, target,
      new AbortController().signal, () => assert.fail()), { message: 'LETTA_REMOTE_PROFILE_NOT_PRIVATE' });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('Windows creates fresh private listener state without inheriting a broader parent ACL', { skip: !windows }, async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'cowork-letta-listener-inheritance-')));
  try {
    windowsAcl(dir, '/grant', '*S-1-1-0:(OI)(CI)(RX)');
    const privateDir = join(dir, 'private');
    await inspectWindowsProfile(privateDir, 'directory');
    const file = join(privateDir, 'synthetic.txt');
    await writeFile(file, 'fixture');
    assert.equal(await inspectWindowsProfile(file, 'file'), 'fixture');
    windowsAcl(file, '/grant', '*S-1-1-0:(R)');
    await assert.rejects(inspectWindowsProfile(file, 'file'), { message: 'LETTA_REMOTE_PROFILE_NOT_PRIVATE' });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('refuses a symlink or junction as the Cowork device directory', async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'cowork-letta-listener-link-')));
  try {
    await mkdir(join(dir, 'real'), { mode: 0o700 });
    await symlink(join(dir, 'real'), join(dir, 'linked'), windows ? 'junction' : 'dir');
    await assert.rejects(launchBundledLettaListener({ cli: join(dir, 'must-not-launch'), dataRoot: join(dir, 'linked'), userHome: dir }, target,
      new AbortController().signal, () => assert.fail()), /LETTA_REMOTE_PROFILE_NOT_PRIVATE/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('installs Vera enabled in the normal profile and preserves an existing disabled installation', async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'cowork-vera-install-')));
  const userHome = join(dir, 'mac user');
  const mods = join(userHome, '.letta', 'mods');
  const registry = join(mods, 'fixture-vera-state');
  const cli = join(dir, 'fixture.mjs');
  const dataRoot = join(dir, 'devices');
  const stateDirectory = join(dataRoot, target.owner);
  const veraModPackage = fileURLToPath(new URL('../mods/letta-code-vera/', import.meta.url));
  let listener;
  try {
    await mkdir(mods, { recursive: true });
    await writeFile(cli, `
      import assert from 'node:assert/strict';
      import { readFile, writeFile } from 'node:fs/promises';
      import { join } from 'node:path';
      assert.equal(process.env.HOME, ${JSON.stringify(userHome)});
      const [action, arg] = process.argv.slice(2);
      const registry = join(process.env.HOME, '.letta', 'mods', 'fixture-vera-state');
      if (action === 'mods' && arg === 'list') {
        assert.equal(process.cwd(), ${JSON.stringify(stateDirectory)});
        const state = await readFile(registry, 'utf8').catch(() => '');
        if (state) console.log('  ' + state + '  npm:@verivolt/letta-code-vera@0.5.9    commands, tools');
      } else if (action === 'install') {
        assert.equal(process.cwd(), ${JSON.stringify(stateDirectory)});
        assert.equal(arg, ${JSON.stringify(veraModPackage)});
        await writeFile(registry, 'enabled', { flag: 'wx' });
      } else {
        assert.equal(action, 'server');
        assert.equal(process.cwd(), ${JSON.stringify(userHome)});
        await writeFile('started', await readFile(registry, 'utf8'));
        setInterval(() => {}, 1000);
      }
    `);
    const started = join(userHome, 'started');
    const start = () => launchBundledLettaListener({ cli, dataRoot, userHome, veraModPackage }, target,
      new AbortController().signal, () => {});
    listener = await start();
    await until(async () => (await readFile(started, 'utf8').catch(() => '')) === 'enabled');
    const deviceId = await readFile(join(stateDirectory, 'device-id'), 'utf8');
    listener.stop();
    await listener.exited;
    await writeFile(registry, 'disabled');
    listener = await start();
    await until(async () => (await readFile(started, 'utf8').catch(() => '')) === 'disabled');
    assert.equal(await readFile(join(stateDirectory, 'device-id'), 'utf8'), deviceId);
    assert.equal(await readFile(registry, 'utf8'), 'disabled');
  } finally {
    if (listener) {
      listener.stop();
      await listener.exited;
    }
    await rm(dir, { recursive: true, force: true });
  }
});
