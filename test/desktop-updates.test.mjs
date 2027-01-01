import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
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
import {
  WINDOWS_INSTALL_KEY,
  WINDOWS_UPDATE_ARGS,
  prepareWindowsRestart,
} from '../dist-electron/services/desktop-updates/windows-restart.js';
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
test(
  'Windows helper binds to the current process and cancels without executing anything',
  { skip: process.platform !== 'win32' },
  async () => {
    const controller = new AbortController();
    // No registry changes, real staged installer, or commit.
    const handoff = await prepareWindowsRestart(
      join(tmpdir(), 'nonexistent-cowork-test.exe'),
      'a'.repeat(64),
      process.execPath,
      controller.signal,
    );
    handoff.cancel();
    assert.throws(() => handoff.commit(), /no longer ready/);
  },
);
test(
  'Windows helper rejects a mismatched parent image without starting an installer',
  { skip: process.platform !== 'win32' },
  async () => {
    await assert.rejects(
      prepareWindowsRestart(
        join(tmpdir(), 'nonexistent-cowork-test.exe'),
        'a'.repeat(64),
        join(tmpdir(), 'not-the-running-process.exe'),
        new AbortController().signal,
      ),
      /found a different parent executable/,
    );
  },
);
for (const commit of [true, false])
  test(
    commit
      ? 'Windows restart worker survives its committed parent and acts only after that parent exits'
      : 'Windows restart worker cleans up after its uncommitted parent exits without acting',
    { skip: process.platform !== 'win32', timeout: 35_000 },
    async () => {
      const helper = new URL(
        '../dist-electron/services/desktop-updates/windows-restart.js',
        import.meta.url,
      );
      const dir = await mkdtemp(join(tmpdir(), 'cowork-restart-survival-'));
      const marker = join(dir, 'worker-completed');
      const receipts = join(dir, 'receipts');
      await mkdir(receipts);
      const parent = spawn(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `
      import { prepareWindowsRestartWorker } from ${JSON.stringify(helper.href)};
      const handoff = await prepareWindowsRestartWorker(
        process.argv[1], 'a'.repeat(64), process.execPath, new AbortController().signal,
        "if (!$parentExited) { exit 5 }; $null = [IO.Directory]::CreateDirectory($env:VERA_UPDATE_FILE)",
      );
      // Hold the parent alive until the test observes readiness.
      process.stdin.once('data', () => process.exit(0));
      if (${commit}) handoff.commit();
      console.log('prepared');
    `,
          marker,
        ],
        {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'inherit'],
          env: { ...process.env, LOCALAPPDATA: receipts },
        },
      );
      const closed = new Promise((resolve) => parent.once('close', resolve));
      const lines = createInterface({ input: parent.stdout });
      parent.stdin.on('error', () => {});
      try {
        assert.equal(
          await Promise.race([
            once(lines, 'line', { signal: AbortSignal.timeout(15_000) }).then(([line]) => line),
            closed.then((code) => `parent exited early (${code})`),
          ]),
          'prepared',
        );
        await assert.rejects(stat(marker), { code: 'ENOENT' });
        parent.stdin.end('exit\n');
        assert.equal(await closed, 0);
        const deadline = performance.now() + 10_000;
        while ((await readdir(receipts)).length) {
          if (performance.now() >= deadline) assert.fail('Worker did not clean up its handoff');
          await delay(50);
        }
        if (!commit) {
          await assert.rejects(stat(marker), { code: 'ENOENT' });
          return;
        }
        for (;;) {
          try {
            assert.equal((await stat(marker)).isDirectory(), true);
            break;
          } catch (error) {
            if (error.code !== 'ENOENT' || performance.now() >= deadline) throw error;
            await delay(50);
          }
        }
      } finally {
        lines.close();
        parent.kill();
        await closed;
        await rm(dir, { recursive: true, force: true });
      }
    },
  );
test('Windows signed NSIS restart waits for an explicit click and transfers staged file ownership', async () => {
  const ops = [];
  const h = harness({
    platform: 'win32',
    arch: 'x64',
    variant: 'full',
    restart: (handoff) => {
      handoff.commit();
      ops.push('quit');
    },
    stage: async () => ({
      verify: async () => ops.push('verify'),
      open: async () => assert.fail('no manual execution of restart artifact'),
      discard: async () => ops.push('discard'),
      prepareRestart: async () => ({
        commit: () => ops.push('commit'),
        cancel: () => ops.push('cancel'),
      }),
    }),
  });
  h.data = windowsRelease();
  await h.service.check();
  await turn();
  assert.equal(h.service.getState().restartReady, true);
  h.service.dismiss('1.0.3');
  assert.deepEqual(ops, []);
  await assert.rejects(h.service.download('1.0.3', 'installer'), /Use Restart/);
  await h.service.download('1.0.3', 'restart');
  h.service.dispose();
  assert.deepEqual(ops, ['verify', 'commit', 'quit']);
  assert.equal(h.opened.length, 0);
});
test('busy Cowork does not commit a restart; changing a published opt-in invalidates staging', async () => {
  const ops = [];
  const h = harness({
    platform: 'win32',
    arch: 'x64',
    variant: 'full',
    restart: () => {
      throw Error('Finish active Cowork work before restarting.');
    },
    stage: async () => ({
      verify: async () => {},
      open: async () => assert.fail(),
      discard: async () => ops.push('discard'),
      prepareRestart: async () => ({
        commit: () => assert.fail(),
        cancel: () => ops.push('cancel'),
      }),
    }),
  });
  h.data = windowsRelease();
  await h.service.check();
  await turn();
  await assert.rejects(h.service.download('1.0.3', 'restart'), /Finish active/);
  assert.equal(h.service.getState().restartReady, true);
  assert.deepEqual(ops, ['cancel']);
  const withdrawn = windowsRelease();
  delete withdrawn.release.windowsRestart;
  h.data = withdrawn;
  await assert.rejects(h.service.download('1.0.3', 'restart'), /details changed/);
  assert.deepEqual(ops, ['cancel', 'discard']);
});
test('Windows restart only accepts an explicit checksum and edition, and preserves the NSIS upgrade contract', async () => {
  assert.deepEqual(WINDOWS_UPDATE_ARGS, ['--updated', '/S', '--force-run']);
  assert.equal(WINDOWS_INSTALL_KEY, 'Software\\779b75a3-e650-5cb6-9217-76a917cf6bbb');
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
