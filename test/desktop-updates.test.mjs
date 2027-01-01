import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import {
  AUTO_UPDATE_CHECK_INTERVAL_MS,
  DesktopUpdateService,
  newerVersion,
  safeDownloadUrl,
  targetOsVersion,
} from '../dist-electron/services/desktop-updates/update-service.js';
import { fetchDesktopRelease } from '../dist-electron/services/desktop-updates/update-transport.js';
import { registerUpdateIpc } from '../dist-electron/services/desktop-updates/update-ipc.js';
import { stageInstaller } from '../dist-electron/services/desktop-updates/update-installer.js';
import { UpdateWorkAdmission } from '../dist-electron/services/desktop-updates/work-admission.js';
test('update IPC accepts only the owned live main frame and cleans up handlers', () => {
  const callbacks = new Map(),
    frame = { url: 'file:///fixture' },
    contents = { mainFrame: frame },
    owner = { webContents: contents };
  let live = true,
    validated = 0,
    checks = 0;
  const off = registerUpdateIpc(
    owner,
    {
      getState: () => ({ status: 'idle' }),
      check: (manual) => {
        checks++;
        return manual;
      },
      dismiss: () => {},
      download: () => {},
    },
    { handle: (key, fn) => callbacks.set(key, fn), removeHandler: (key) => callbacks.delete(key) },
    (given) => {
      assert.equal(given, frame);
      validated++;
    },
    () => live,
  );
  const event = { sender: contents, senderFrame: frame };
  assert.equal(callbacks.get('desktop-updates:check')(event, false), false);
  assert.equal(checks, 1);
  assert.equal(validated, 1);
  for (const bad of [
    { sender: {}, senderFrame: frame },
    { sender: contents, senderFrame: {} },
    { sender: contents, senderFrame: null },
  ])
    assert.throws(() => callbacks.get('desktop-updates:check')(bad, true), /Untrusted/);
  assert.throws(
    () => callbacks.get('desktop-updates:check')(event, 'true'),
    /Invalid update check/,
  );
  live = false;
  assert.throws(() => callbacks.get('desktop-updates:get')(event), /Untrusted/);
  off();
  assert.equal(callbacks.size, 0);
});
const good = (version = '1.0.3') => ({
  schemaVersion: 1,
  currentVersion: '1.0.2',
  status: 'available',
  release: {
    version,
    publishedAt: '2020-01-01T00:00:00Z',
    notes: 'Plain text <script>not HTML</script>',
    platform: 'darwin',
    arch: 'arm64',
    format: 'dmg',
    sha256: 'a'.repeat(64),
    downloadUrl: 'https://downloads.example.test/app.dmg',
  },
});
function harness(overrides = {}) {
  let now = Date.parse('2026-10-26T00:00:00Z'),
    key = 'scope-a',
    snooze,
    data = good(),
    calls = 0;
  const opened = [],
    events = [];
  const deps = {
    version: '1.0.2',
    platform: 'darwin',
    arch: 'arm64',
    isPackaged: true,
    now: () => now,
    scope: () =>
      key
        ? {
            key,
            fetchLatest: async () => {
              calls++;
              return data;
            },
          }
        : null,
    readSnooze: () => snooze,
    writeSnooze: (v) => {
      snooze = v;
    },
    openDownload: async (url) => {
      opened.push(url);
    },
    emit: (state) => events.push(state),
    ...overrides,
  };
  const service = new DesktopUpdateService(deps);
  return {
    service,
    deps,
    opened,
    events,
    get calls() {
      return calls;
    },
    set key(v) {
      key = v;
    },
    set data(v) {
      data = v;
    },
    advance: (ms) => {
      now += ms;
    },
    get snooze() {
      return snooze;
    },
  };
}
test('automatic checks poll again at one hour, but not before the boundary', async () => {
  assert.equal(AUTO_UPDATE_CHECK_INTERVAL_MS, 3600000);
  const h = harness();
  await h.service.check(false);
  assert.equal(h.calls, 1);
  h.advance(3599999);
  await h.service.check(false);
  assert.equal(h.calls, 1);
  h.advance(1);
  await h.service.check(false);
  assert.equal(h.calls, 2);
});
test('scheduled checks do not skip an hourly tick because startup checked 30 seconds later', async () => {
  const h = harness();
  await h.service.check(false);
  h.advance(AUTO_UPDATE_CHECK_INTERVAL_MS - 30000);
  await h.service.check(false, true);
  assert.equal(h.calls, 2);
  await h.service.check(false);
  assert.equal(h.calls, 2);
});
test('stable version comparison and OS fallback do not confuse 1.10 with 1.9', () => {
  assert.equal(newerVersion('1.10.0', '1.9.9'), true);
  assert.equal(newerVersion('1.0.3-beta', '1.0.2'), false);
  assert.equal(newerVersion('1.0.2', '1.0.3'), false);
  assert.equal(targetOsVersion('darwin', '22.6.0'), '13.0.0');
});
test('available update notification contains only safe display metadata, not download URLs', async () => {
  const h = harness();
  const state = await h.service.check(false);
  assert.equal(state.status, 'available');
  assert.equal(state.showPrompt, true);
  assert.equal(state.release.version, '1.0.3');
  assert.ok(!JSON.stringify(h.events).includes('https://'));
});
test('Later persists a bounded per-scope/per-version 24-hour snooze; manual check can override it', async () => {
  const h = harness();
  await h.service.check();
  h.service.dismiss('1.0.3');
  assert.equal(h.service.getState().showPrompt, false);
  assert.equal(h.snooze.version, '1.0.3');
  h.advance(6 * 3600000);
  assert.equal((await h.service.check()).showPrompt, false);
  assert.equal((await h.service.check(true)).showPrompt, true);
});
test('newer versions are not hidden by an old version snooze', async () => {
  const h = harness();
  await h.service.check();
  h.service.dismiss('1.0.3');
  h.data = good('1.0.4');
  h.advance(6 * 3600000);
  assert.equal((await h.service.check()).showPrompt, true);
});
test('automatic checks are disabled in development, but manual checking works', async () => {
  const h = harness({ isPackaged: false });
  await h.service.check(false);
  assert.equal(h.calls, 0);
  await h.service.check(true);
  assert.equal(h.calls, 1);
});
test('signed out clients make no update request', async () => {
  const h = harness();
  h.key = null;
  assert.equal((await h.service.check(true)).status, 'signed-out');
  assert.equal(h.calls, 0);
});
test('manual requests are deduplicated and background checks are throttled', async () => {
  let resolve,
    calls = 0;
  const wait = new Promise((r) => (resolve = r));
  const h = harness({
    scope: () => ({
      key: 'x',
      fetchLatest: () => {
        calls++;
        return wait;
      },
    }),
  });
  const a = h.service.check(true),
    b = h.service.check(true);
  assert.equal(calls, 1);
  resolve(good());
  await Promise.all([a, b]);
  await h.service.check(false);
  assert.equal(calls, 1);
});
test('a late response cannot cross account or origin scope', async () => {
  let scope = 'a',
    resolveA;
  const wait = new Promise((r) => (resolveA = r));
  const h = harness({
    scope: () => ({
      key: scope,
      fetchLatest: () => (scope === 'a' ? wait : Promise.resolve(good('1.0.4'))),
    }),
  });
  const pending = h.service.check(true);
  scope = 'b';
  assert.equal((await h.service.check(true)).release.version, '1.0.4');
  resolveA(good());
  await pending;
  assert.equal(h.service.getState().release.version, '1.0.4');
});
test('logout clears previously approved download state', async () => {
  const h = harness();
  await h.service.check(true);
  h.key = null;
  assert.equal(h.service.getState().status, 'signed-out');
  await assert.rejects(h.service.download('1.0.3'), /Sign in/);
  assert.equal(h.opened.length, 0);
});
test('download requires explicit current version and revalidates the feed before opening the browser', async () => {
  const h = harness();
  await h.service.check(true);
  assert.equal(h.opened.length, 0);
  assert.deepEqual(await h.service.download('1.0.3'), { opened: true });
  assert.equal(h.calls, 2);
  assert.deepEqual(h.opened, ['https://downloads.example.test/app.dmg']);
  assert.equal(h.service.getState().downloadOpened, true);
});
test('a changed release cannot silently become a different download after a click', async () => {
  const h = harness();
  await h.service.check(true);
  h.data = good('1.0.4');
  await assert.rejects(h.service.download('1.0.3'), /details changed/);
  assert.equal(h.opened.length, 0);
});
test('an installer digest change requires renewed user approval', async () => {
  const h = harness();
  await h.service.check(true);
  const changed = good();
  changed.release.sha256 = 'b'.repeat(64);
  h.data = changed;
  await assert.rejects(h.service.download('1.0.3'), /details changed/);
  assert.equal(h.opened.length, 0);
});
test('updates without a checksum can be displayed and opened', async () => {
  for (const checksum of [undefined, '']) {
    const h = harness();
    const data = good();
    if (checksum === undefined) delete data.release.sha256;
    else data.release.sha256 = checksum;
    h.data = data;
    const result = await h.service.check(true);
    assert.equal(result.status, 'available');
    assert.equal(result.release.sha256, undefined);
    await h.service.download('1.0.3');
    assert.equal(h.opened.length, 1);
  }
});
test('a changed URL without checksums still requires renewed approval', async () => {
  const h = harness();
  const initial = good();
  delete initial.release.sha256;
  h.data = initial;
  await h.service.check(true);
  const changed = good();
  delete changed.release.sha256;
  changed.release.downloadUrl = 'https://downloads.example.test/changed.dmg';
  h.data = changed;
  await assert.rejects(h.service.download('1.0.3'), /details changed/);
  assert.equal(h.opened.length, 0);
});
test('adding or removing a checksum requires renewed approval', async () => {
  for (const remove of [true, false]) {
    const h = harness();
    const initial = good();
    if (!remove) delete initial.release.sha256;
    h.data = initial;
    await h.service.check(true);
    const changed = good();
    if (remove) delete changed.release.sha256;
    h.data = changed;
    await assert.rejects(h.service.download('1.0.3'), /details changed/);
    assert.equal(h.opened.length, 0);
  }
});
test('a version guess cannot open a download without a prior approved result', async () => {
  const h = harness();
  await assert.rejects(h.service.download('1.0.3'), /Check for updates/);
  assert.equal(h.calls, 0);
  assert.equal(h.opened.length, 0);
});
test('renderer-supplied URLs are not accepted as download arguments', async () => {
  const h = harness();
  await assert.rejects(h.service.download('https://evil.test'), /Invalid update version/);
  assert.equal(h.calls, 0);
});
test('unconfigured and unavailable servers are not reported as up to date', async () => {
  const h = harness();
  h.data = { schemaVersion: 1, currentVersion: '1.0.2', status: 'unconfigured' };
  assert.equal((await h.service.check(true)).status, 'unconfigured');
  const other = harness({
    scope: () => ({
      key: 'x',
      fetchLatest: async () => {
        throw Object.assign(Error('private body not shown'), { status: 404 });
      },
    }),
  });
  const state = await other.service.check(true);
  assert.equal(state.status, 'unconfigured');
  assert.ok(!state.message.includes('private body'));
});
test('malformed, wrong-target and downgrade responses fail closed', async () => {
  for (const mutate of [
    (r) => (r.release.arch = 'x64'),
    (r) => (r.release.version = '1.0.1'),
    (r) => (r.release.sha256 = 'bad'),
    (r) => (r.currentVersion = '9.0.0'),
    (r) => (r.release.downloadUrl = 'file:///tmp/evil'),
  ]) {
    const h = harness(),
      data = good();
    mutate(data);
    h.data = data;
    assert.equal((await h.service.check(true)).status, 'error');
    assert.equal(h.opened.length, 0);
  }
});
test('unsafe URL schemes, credentials, local hosts and fragments are rejected', () => {
  for (const url of [
    'http://evil.test',
    'file:///tmp/test',
    'https://x:y@evil.test/a',
    'https://127.0.0.1/a',
    'https://localhost/a',
    'https://evil.test/#x',
  ])
    assert.throws(() => safeDownloadUrl(url));
});
test('transport preserves the selected Vera base path, sends auth only in headers and forbids redirects', async () => {
  let request;
  await fetchDesktopRelease(
    'https://vera.example.test/api',
    'fixture-token',
    { version: '1.0.2', platform: 'darwin', arch: 'arm64', osVersion: '13.6' },
    async (url, options) => {
      request = { url: new URL(url), options };
      return new Response(JSON.stringify(good()), {
        headers: { 'content-type': 'application/json' },
      });
    },
  );
  assert.equal(request.url.pathname, '/api/desktop-updates/latest');
  assert.equal(request.options.redirect, 'error');
  assert.equal(request.options.headers.Authorization, 'Bearer fixture-token');
  assert.ok(!request.url.href.includes('fixture-token'));
  assert.equal(request.url.searchParams.get('arch'), 'arm64');
  assert.equal(request.url.searchParams.has('windowsZip'), false);
});
test('the Windows release request can advertise the ZIP capability without changing authentication', async () => {
  await fetchDesktopRelease(
    'https://vera.example.test',
    'fixture-token',
    {
      version: '1.0.2',
      platform: 'win32',
      arch: 'x64',
      osVersion: '10.0.0',
      variant: 'full',
      windowsZip: 'true',
    },
    async (url, options) => {
      assert.equal(url.searchParams.get('windowsZip'), 'true');
      assert.equal(url.searchParams.get('variant'), 'full');
      assert.equal(options.headers.Authorization, 'Bearer fixture-token');
      return new Response(JSON.stringify(zipRelease()));
    },
  );
});
test('transport rejects oversized metadata and insecure non-loopback API origins', async () => {
  const target = { version: '1.0.2', platform: 'darwin', arch: 'arm64', osVersion: '13' };
  await assert.rejects(
    fetchDesktopRelease('http://remote.example.test', 'fixture', target),
    /secure Vera/,
  );
  await assert.rejects(
    fetchDesktopRelease(
      'https://vera.example.test',
      'fixture',
      target,
      async () => new Response('x'.repeat(32769)),
    ),
    /too large/,
  );
});

const turn = () => new Promise((resolve) => setImmediate(resolve));
const tagged = (variant = 'full') => {
  const result = good();
  result.release.variant = variant;
  return result;
};
const windowsRelease = () => {
  const update = tagged();
  Object.assign(update.release, {
    platform: 'win32',
    arch: 'x64',
    format: 'exe',
    windowsRestart: true,
  });
  return update;
};

const zipEntry = 'Vera Cowork-Setup-1.0.3-x64.exe';
const installerBytes = Buffer.from('fixture bytes only; not an executable');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

// Minimal conventional deflated ZIP fixture, with no external binary or shell dependency.
function zipFixture(names) {
  const payload = deflateRawSync(installerBytes),
    local = [],
    central = [];
  let offset = 0;
  for (const name of names) {
    const filename = Buffer.from(name),
      item = Buffer.alloc(30),
      index = Buffer.alloc(46);
    item.writeUInt32LE(0x04034b50, 0);
    item.writeUInt16LE(20, 4);
    item.writeUInt16LE(8, 8);
    item.writeUInt32LE(crc32(installerBytes), 14);
    item.writeUInt32LE(payload.length, 18);
    item.writeUInt32LE(installerBytes.length, 22);
    item.writeUInt16LE(filename.length, 26);
    index.writeUInt32LE(0x02014b50, 0);
    item.copy(index, 6, 4, 28);
    index.writeUInt16LE(20, 4);
    index.writeUInt32LE(offset, 42);
    central.push(index, filename);
    local.push(item, filename, payload);
    offset += item.length + filename.length + payload.length;
  }
  const end = Buffer.alloc(22),
    directory = Buffer.concat(central);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

function zipRelease(archive = zipFixture([zipEntry])) {
  const update = windowsRelease();
  delete update.release.windowsRestart;
  Object.assign(update.release, {
    format: 'zip',
    sha256: sha(archive),
    downloadUrl: 'https://downloads.example.test/cowork.zip',
    installer: { entryName: zipEntry, sha256: sha(installerBytes) },
  });
  return update;
}

function quitInstallFixture({ confirm, open, verify } = {}) {
  const gate = new UpdateWorkAdmission(),
    ops = [];
  let otherWork = false;
  const h = harness({
    platform: 'win32',
    arch: 'x64',
    variant: 'full',
    windowsInstall: {
      confirm: async () => {
        ops.push('confirm');
        return confirm ? confirm() : true;
      },
      reserve: () => gate.reserve(() => otherWork),
      quit: () => {
        ops.push('quit');
      },
    },
    stage: async () => ({
      verify: async (signal, requiresTrust) => {
        assert.equal(requiresTrust, true);
        ops.push('verify');
        await verify?.(signal);
      },
      open: async () => {
        ops.push('open');
        await open?.();
      },
      discard: async () => {
        ops.push('discard');
      },
    }),
  });
  h.data = zipRelease();
  return {
    ...h,
    gate,
    ops,
    setOtherWork: (active) => {
      otherWork = active;
    },
    setScope: (key) => {
      h.key = key;
    },
    async stage() {
      await h.service.check();
      await turn();
      assert.equal(h.service.getState().backgroundDownload, 'ready');
    },
    install: () => h.service.download('1.0.3', 'quit-and-install'),
  };
}

test('Quit and install never opens or quits on confirmation cancellation', async () => {
  const h = quitInstallFixture({ confirm: () => false });
  await h.stage();
  assert.deepEqual(await h.install(), { opened: false });
  assert.deepEqual(h.ops, ['confirm']);
  assert.equal(h.service.getState().backgroundDownload, 'ready');
  const end = h.gate.begin();
  end();
  h.service.dispose();
  assert.deepEqual(h.ops, ['confirm', 'discard']);
});

test('Quit and install defers active work that begins during EXE verification', async () => {
  let finishWork;
  const h = quitInstallFixture({
    verify: () => {
      finishWork = h.gate.begin();
    },
  });
  await h.stage();
  await assert.rejects(h.install(), /Finish active chats and local scheduled runs/);
  assert.deepEqual(h.ops, ['confirm', 'verify']);
  assert.equal(h.service.getState().backgroundDownload, 'ready');
  finishWork();
  h.setOtherWork(true);
  assert.throws(() => h.gate.reserve(() => true), /Finish active/);
  h.service.dispose();
});

test('Quit and install checks unverified SDK ownership, then retains installer across successful shutdown', async () => {
  const { promise: launching, resolve: started } = Promise.withResolvers();
  const { promise: launch, resolve: finishLaunch } = Promise.withResolvers();
  const h = quitInstallFixture({
    open: () => {
      started();
      return launch;
    },
  });
  await h.stage();
  h.setOtherWork(true);
  await assert.rejects(h.install(), /Finish active/);
  h.setOtherWork(false);
  const opening = h.install();
  await launching;
  assert.throws(() => h.gate.begin(), /opening an update installer/);
  await assert.rejects(h.install(), /already opening/);
  assert.ok(!h.ops.includes('quit'));
  h.setScope('new-scope');
  h.service.getState();
  h.service.dispose();
  assert.ok(!h.ops.includes('discard'));
  finishLaunch();
  assert.deepEqual(await opening, { opened: true });
  assert.deepEqual(h.ops, ['confirm', 'verify', 'confirm', 'verify', 'open', 'quit']);
  assert.throws(() => h.gate.begin(), /opening an update installer/);
});

test('Quit and install resumes admissions and discards the file when launch fails', async () => {
  const h = quitInstallFixture({
    open: () => {
      throw Error('Could not open installer');
    },
  });
  await h.stage();
  await assert.rejects(h.install(), /Could not open installer/);
  assert.deepEqual(h.ops, ['confirm', 'verify', 'open', 'discard']);
  assert.equal(h.service.getState().backgroundDownload, 'failed');
  const end = h.gate.begin();
  end();
  h.service.dispose();
});

test('Quit and install does not launch after scope changes during confirmation', async () => {
  const h = quitInstallFixture({
    confirm: () => {
      h.setScope('new-scope');
      return true;
    },
  });
  await h.stage();
  await assert.rejects(h.install(), /details changed/);
  assert.deepEqual(h.ops, ['confirm', 'discard']);
  h.service.dispose();
});

test('Quit and install is not available on other platforms or development builds', async () => {
  const windowsInstall = { confirm: () => assert.fail('confirmation unavailable') };
  for (const override of [{ platform: 'darwin' }, { platform: 'win32', isPackaged: false }]) {
    const h = harness({ windowsInstall, ...override });
    await assert.rejects(h.service.download('1.0.3', 'quit-and-install'), /unavailable/);
  }
});

test(
  'a Windows ZIP stages its signed installer and opens it only on an explicit click',
  { timeout: 5000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'cowork-stage-zip-'));
    const archive = zipFixture([zipEntry]),
      feed = zipRelease(archive),
      operations = [];
    let stagedPath;
    const { promise: settled, resolve } = Promise.withResolvers();
    const h = harness({
      platform: 'win32',
      arch: 'x64',
      variant: 'full',
      emit: (state) => {
        if (['ready', 'failed'].includes(state.backgroundDownload)) resolve(state);
      },
      stage: (asset, signal) =>
        stageInstaller(asset, signal, {
          tempDir: dir,
          fetcher: async (url, options) => {
            assert.equal(url, feed.release.downloadUrl);
            assert.equal(options.credentials, 'omit');
            assert.equal(options.redirect, 'error');
            return new Response(archive);
          },
          markOrigin: async (path) => {
            stagedPath = path;
            operations.push('origin');
          },
          verifyWindowsTrust: async (path, _signal, digest) => {
            assert.equal(path, stagedPath);
            assert.equal(digest, sha(installerBytes));
            assert.deepEqual(await readFile(path), installerBytes);
            operations.push('trust');
          },
          openLocal: async (path) => {
            assert.equal(path, stagedPath);
            operations.push('open');
          },
        }),
    });
    try {
      h.data = feed;
      await h.service.check();
      const stagedState = await settled;
      assert.equal(stagedState.backgroundDownload, 'ready');
      assert.equal(stagedState.release.installer, undefined);
      assert.match(stagedPath, /-Setup\.exe$/);
      assert.deepEqual(await readdir(dirname(stagedPath)), ['Vera-Cowork-1.0.3-Setup.exe']);
      assert.deepEqual(operations, ['origin', 'trust']);
      await h.service.download('1.0.3', 'installer');
      assert.deepEqual(operations, ['origin', 'trust', 'origin', 'trust', 'open']);
      assert.equal(h.calls, 2);
      await writeFile(stagedPath, Buffer.alloc(installerBytes.length, 1));
      await assert.rejects(
        h.service.download('1.0.3', 'installer'),
        /Staged installer checksum mismatch/,
      );
      assert.equal(operations.filter((op) => op === 'open').length, 1);
    } finally {
      h.service.dispose();
      await rm(dir, { recursive: true, force: true });
    }
  },
);

test('ZIP staging rejects the wrong archive, wrong contents, or missing trust verifier', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cowork-reject-zip-'));
  const signal = new AbortController().signal;
  const archive = zipFixture([zipEntry]);
  const { release } = zipRelease(archive);
  const asset = { ...release, url: release.downloadUrl };
  const deps = {
    tempDir: dir,
    fetcher: async () => new Response(archive),
    markOrigin: async () => assert.fail('invalid archive reached the operating system'),
    openLocal: async () => assert.fail('invalid archive reached install'),
  };
  const verifyWindowsTrust = async () => assert.fail('invalid archive reached signer verification');
  try {
    await assert.rejects(stageInstaller(asset, signal, deps), /trust verification unavailable/);
    await assert.rejects(
      stageInstaller({ ...asset, sha256: 'b'.repeat(64) }, signal, { ...deps, verifyWindowsTrust }),
      /checksum mismatch/,
    );
    await assert.rejects(
      stageInstaller(
        { ...asset, installer: { ...asset.installer, sha256: 'b'.repeat(64) } },
        signal,
        { ...deps, verifyWindowsTrust },
      ),
      /Extracted installer checksum mismatch/,
    );
    for (const entries of [[`folder/${zipEntry}`], ['Vera Cowork.exe'], [zipEntry, 'README.txt']]) {
      const wrong = zipFixture(entries);
      await assert.rejects(
        stageInstaller({ ...asset, sha256: sha(wrong) }, signal, {
          ...deps,
          verifyWindowsTrust,
          fetcher: async () => new Response(wrong),
        }),
        /approved setup file|exactly one file/,
      );
      assert.deepEqual(await readdir(dir), []);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('ZIP metadata is validated and withdrawn installer approval cannot launch the old file', async () => {
  const operations = [];
  const h = harness({
    platform: 'win32',
    arch: 'x64',
    variant: 'full',
    stage: async () => ({
      verify: async () => operations.push('verify'),
      open: async () => operations.push('open'),
      discard: async () => operations.push('discard'),
    }),
  });
  h.data = zipRelease();
  await h.service.check();
  await turn();
  assert.equal(h.service.getState().backgroundDownload, 'ready');
  const changed = zipRelease();
  changed.release.installer.sha256 = 'b'.repeat(64);
  h.data = changed;
  await assert.rejects(h.service.download('1.0.3', 'installer'), /details changed/);
  assert.deepEqual(operations, ['discard']);
  const malformed = zipRelease();
  malformed.release.installer.entryName = 'Vera Cowork.exe';
  h.data = malformed;
  assert.equal((await h.service.check(true, true)).status, 'error');
});
test('a Windows pilot release stages for manual opening but cannot request an automatic restart', async () => {
  const ops = [];
  const h = harness({
    platform: 'win32',
    arch: 'x64',
    variant: 'full',
    stage: async (asset) => {
      assert.equal(asset.requireWindowsInstallerTrust, true);
      ops.push('stage');
      return {
        verify: async () => ops.push('verify'),
        open: async () => ops.push('open'),
        discard: async () => ops.push('discard'),
      };
    },
  });
  h.data = windowsRelease();
  await h.service.check();
  await turn();
  assert.equal(h.service.getState().backgroundDownload, 'ready');
  assert.equal('restartReady' in h.service.getState(), false);
  h.service.dismiss('1.0.3');
  await assert.rejects(h.service.download('1.0.3', 'restart'), /Invalid update action/);
  assert.deepEqual(ops, ['stage']);
  assert.deepEqual(h.opened, []);
  assert.deepEqual(await h.service.download('1.0.3', 'installer'), { opened: true });
  assert.deepEqual(ops, ['stage', 'verify', 'open']);
  assert.equal(h.service.getState().installerOpened, true);
  h.service.dispose();
  assert.deepEqual(ops, ['stage', 'verify', 'open', 'discard']);
});
test('a Windows pilot release remains downloadable in the browser when installer trust fails', async () => {
  const h = harness({
    platform: 'win32',
    arch: 'x64',
    variant: 'full',
    stage: async () => {
      throw Error('Installer signer does not match Cowork');
    },
  });
  const release = windowsRelease();
  h.data = release;
  await h.service.check();
  await turn();
  assert.equal(h.service.getState().backgroundDownload, 'failed');
  await assert.rejects(h.service.download('1.0.3', 'installer'), /No verified installer staged/);
  assert.deepEqual(await h.service.download('1.0.3', 'browser'), { opened: true });
  assert.deepEqual(h.opened, [release.release.downloadUrl]);
});
test('Windows pilot metadata still requires a checksum and edition', async () => {
  for (const field of ['sha256', 'variant']) {
    const h = harness({ platform: 'win32', arch: 'x64', variant: 'full' });
    const unapproved = windowsRelease();
    delete unapproved.release[field];
    h.data = unapproved;
    assert.equal((await h.service.check()).status, 'error');
  }
});
test('only a packaged, explicit matching edition with a checksum stages an installer', async () => {
  let staged = 0;
  const deps = {
    variant: 'full',
    stage: async () => {
      staged++;
      throw Error();
    },
  };
  const legacy = harness(deps);
  await legacy.service.check();
  const hashless = harness(deps);
  const noDigest = tagged();
  delete noDigest.release.sha256;
  hashless.data = noDigest;
  await hashless.service.check();
  const dev = harness({ ...deps, isPackaged: false });
  dev.data = tagged();
  await dev.service.check(true);
  const remote = harness({ ...deps, variant: 'remote-only' });
  assert.equal((await remote.service.check()).status, 'unsupported');
  remote.data = tagged('remote-only');
  assert.equal((await remote.service.check(true, true)).backgroundDownload, 'downloading');
  await turn();
  assert.equal(staged, 1);
  assert.equal(remote.service.getState().backgroundDownload, 'failed');
});
test('background staging does not open anything; a matching click rechecks feed and bytes', async () => {
  const operations = [];
  const h = harness({
    variant: 'full',
    stage: async () => ({
      verify: async () => operations.push('verify'),
      open: async () => operations.push('open'),
      discard: async () => operations.push('discard'),
    }),
  });
  h.data = tagged();
  await h.service.check();
  await turn();
  assert.equal(h.service.getState().backgroundDownload, 'ready');
  assert.deepEqual(operations, []);
  await h.service.download('1.0.3', 'browser');
  assert.deepEqual(operations, []);
  assert.equal(h.opened.length, 1);
  await h.service.download('1.0.3', 'installer');
  assert.equal(h.calls, 3);
  assert.deepEqual(operations, ['verify', 'open']);
  assert.equal(h.opened.length, 1);
  h.data = { schemaVersion: 1, currentVersion: '1.0.2', status: 'unconfigured' };
  await assert.rejects(h.service.download('1.0.3', 'installer'), /details changed/);
  assert.deepEqual(operations, ['verify', 'open', 'discard']);
});
test('logout aborts a pending download and discards its late completion', async () => {
  let finish,
    signal,
    discarded = 0;
  const pending = new Promise((resolve) => {
    finish = resolve;
  });
  const h = harness({
    variant: 'full',
    stage: (_asset, given) => {
      signal = given;
      return pending;
    },
  });
  h.data = tagged();
  await h.service.check();
  h.key = null;
  assert.equal(h.service.getState().status, 'signed-out');
  assert.equal(signal.aborted, true);
  finish({ discard: async () => discarded++ });
  await turn();
  assert.equal(discarded, 1);
  assert.equal(h.service.getState().backgroundDownload, undefined);
});
test('an account change during file verification prevents installer launch', async () => {
  const operations = [];
  let h;
  h = harness({
    variant: 'full',
    stage: async () => ({
      verify: async () => {
        h.key = 'scope-b';
      },
      open: async () => operations.push('open'),
      discard: async () => operations.push('discard'),
    }),
  });
  h.data = tagged();
  await h.service.check();
  await turn();
  await assert.rejects(h.service.download('1.0.3', 'installer'), /details changed/);
  assert.deepEqual(operations, ['discard']);
  assert.deepEqual(h.opened, []);
});
test('installer transport omits credentials and redirects, cleans partial files, and detects changed bytes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cowork-installer-test-'));
  const data = 'fixture bytes';
  const digest = createHash('sha256').update(data).digest('hex');
  const asset = {
    url: 'https://updates.example.test/file.dmg',
    version: '2.0.10',
    format: 'dmg',
    sha256: digest,
  };
  const signal = new AbortController().signal;
  let path,
    marks = 0;
  const deps = {
    tempDir: dir,
    markOrigin: async (p) => {
      path = p;
      marks++;
    },
    openLocal: async () => assert.fail('no real installer launch'),
    fetcher: async (url, options) => {
      assert.equal(url, asset.url);
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      assert.equal(options.headers.Authorization, undefined);
      return new Response(data);
    },
  };
  try {
    await assert.rejects(
      stageInstaller({ ...asset, sha256: 'a'.repeat(64) }, signal, deps),
      /checksum mismatch/,
    );
    assert.deepEqual(await readdir(dir), []);
    await assert.rejects(
      stageInstaller(asset, signal, {
        ...deps,
        fetcher: async () => new Response(data, { headers: { 'content-length': '2147483649' } }),
      }),
      /too large/,
    );
    assert.deepEqual(await readdir(dir), []);
    await assert.rejects(
      stageInstaller(asset, signal, {
        ...deps,
        markOrigin: async () => {
          throw Error('provenance unavailable');
        },
      }),
      /provenance unavailable/,
    );
    assert.deepEqual(await readdir(dir), []);
    const pilot = { ...asset, format: 'exe', requireWindowsInstallerTrust: true };
    await assert.rejects(stageInstaller(pilot, signal, deps), /trust verification unavailable/);
    assert.deepEqual(await readdir(dir), []);
    const trustChecks = [];
    const trustedInstaller = await stageInstaller(pilot, signal, {
      ...deps,
      markOrigin: async (p) => {
        path = p;
      },
      verifyWindowsTrust: async (p, check) => {
        assert.equal(p, path);
        check.throwIfAborted();
        trustChecks.push(p);
        if (trustChecks.length === 2) throw Error('Signer check failed before opening');
      },
    });
    assert.equal(trustChecks.length, 1);
    await assert.rejects(trustedInstaller.verify(signal), /Signer check failed/);
    assert.equal(trustChecks.length, 2);
    await trustedInstaller.discard();
    assert.deepEqual(await readdir(dir), []);
    const file = await stageInstaller(asset, signal, deps);
    await file.verify(signal);
    assert.equal(marks, 2);
    await writeFile(path, 'tampered byte');
    await assert.rejects(file.verify(signal), /checksum mismatch/);
    await file.discard();
    assert.deepEqual(await readdir(dir), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
