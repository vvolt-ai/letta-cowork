import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { StartupState, isStartupSender } from '../dist-electron/main/startup-state.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
let serial = 0;

test('NSIS installs once, retains app identity/user data, and uses minimal entry', async () => {
  const config = JSON.parse(
    await readFile(new URL('../electron-builder.json', import.meta.url), 'utf8'),
  );
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(config.win.target, ['nsis']);
  assert.equal(config.appId, 'com.vera.cowork');
  assert.equal(config.productName, 'Vera Cowork');
  assert.equal(config.nsis.perMachine, false);
  assert.equal(config.nsis.deleteAppDataOnUninstall, false);
  assert.equal(pkg.main, 'dist-electron/main/bootstrap.js');
  assert.ok(config.files.includes('dist-electron'));
});

test('all platforms package the same square PNG used by the window and tray', async () => {
  const config = JSON.parse(
    await readFile(new URL('../electron-builder.json', import.meta.url), 'utf8'),
  );
  const icon = 'assets/vera-icon.png';
  assert.equal(config.mac.icon, icon);
  assert.equal(config.win.icon, icon);
  assert.equal(config.linux.icon, icon);
  assert.ok(config.extraResources.includes(icon));
  const png = await readFile(new URL(`../${icon}`, import.meta.url));
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const width = png.readUInt32BE(16);
  assert.ok(width >= 512);
  assert.equal(png.readUInt32BE(20), width);
});

test('requires both essential services and rendered auth/login screen', () => {
  const state = new StartupState(true, () => {});
  assert.equal(state.snapshot.showSplash, true);
  state.servicesReady();
  assert.equal(state.snapshot.ready, false);
  assert.equal(state.snapshot.showMain, false);
  state.rendererReady();
  assert.equal(state.snapshot.ready, true);
  assert.equal(state.snapshot.showMain, true);
  assert.equal(state.snapshot.showSplash, false);
});

test('early renderer notification cannot bypass essential service registration', () => {
  const state = new StartupState(true, () => {});
  state.rendererReady();
  assert.equal(state.snapshot.ready, false);
  state.servicesReady();
  assert.equal(state.snapshot.ready, true);
});

test('hidden launch stays hidden before and after readiness until activation', () => {
  const state = new StartupState(false, () => {});
  state.servicesReady();
  state.rendererReady();
  assert.equal(state.snapshot.showMain, false);
  assert.equal(state.snapshot.showSplash, false);
  state.requestVisible();
  assert.equal(state.snapshot.showMain, true);
});

test('slow startup can expose the existing UI without claiming readiness', () => {
  const state = new StartupState(true, () => {});
  state.openApp();
  assert.equal(state.snapshot.showMain, false);
  state.servicesReady();
  assert.equal(state.snapshot.canShowMain, false);
  state.tookTooLong();
  state.openApp();
  assert.equal(state.snapshot.showMain, true);
  assert.equal(state.snapshot.ready, false);
  state.rendererReady();
  assert.equal(state.snapshot.ready, true);
});

test('failed core cannot be bypassed or retried as a UI reload', () => {
  const state = new StartupState(true, () => {});
  state.failed('core');
  state.rendererReady();
  state.tookTooLong();
  state.openApp();
  assert.equal(state.snapshot.ready, false);
  assert.equal(state.snapshot.canReload, false);
  assert.equal(state.snapshot.showMain, false);
  assert.equal(state.retryInterface(), false);
});

test('interface retry preserves services but needs a fresh renderer handshake', () => {
  const state = new StartupState(true, () => {});
  state.servicesReady();
  state.failed('interface');
  assert.equal(state.snapshot.canReload, true);
  assert.equal(state.retryInterface(), true);
  assert.equal(state.snapshot.ready, false);
  state.rendererReady();
  assert.equal(state.snapshot.ready, true);
});

test('startup readiness rejects foreign webContents, subframes, and missing frame', () => {
  const contents = { mainFrame: {} };
  assert.equal(isStartupSender(contents, contents.mainFrame, contents), true);
  assert.equal(isStartupSender({}, contents.mainFrame, contents), false);
  assert.equal(isStartupSender(contents, {}, contents), false);
  assert.equal(isStartupSender(contents, null, contents), false);
  assert.equal(isStartupSender(contents, contents.mainFrame, null), false);
});

async function bootstrapFixture({
  locked = true,
  hidden = false,
  fail = false,
  failSplash = false,
  delayReady = false,
} = {}) {
  const key = '__startupFixture' + ++serial;
  const ready = deferred(),
    paint = deferred();
  const app = new EventEmitter();
  const ipcMain = new EventEmitter();
  ipcMain.handle = () => {};
  let isReady = !delayReady;
  const calls = {
    imports: 0,
    initialized: 0,
    splash: 0,
    quit: 0,
    show: 0,
    closed: 0,
    dialogs: 0,
    reloads: 0,
  };
  const timers = [];
  Object.assign(app, {
    requestSingleInstanceLock: () => locked,
    quit: () => {
      calls.quit++;
    },
    isReady: () => isReady,
    whenReady: () => (delayReady ? ready.promise : Promise.resolve()),
    getLoginItemSettings: () => ({}),
  });
  const webContents = Object.assign(new EventEmitter(), {
    mainFrame: {},
    reload: () => {
      calls.reloads++;
    },
  });
  const main = {
    webContents,
    isDestroyed: () => false,
    isMinimized: () => false,
    isVisible: () => calls.show > 0,
    show: () => {
      calls.show++;
    },
    focus: () => {},
  };
  const fixture = {
    app,
    ipcMain,
    dialog: {
      showErrorBox: () => {
        calls.dialogs++;
      },
    },
    hidden,
    setTimeout: (fn) => {
      timers.push(fn);
      return timers.length;
    },
    clearTimeout: () => {},
    createStartupSplash: (action) => {
      calls.splash++;
      if (failSplash) throw Error('synthetic window creation failure');
      fixture.action = action;
      return {
        ready: paint.promise,
        show: () => {},
        update: (view) => {
          fixture.view = view;
        },
        close: () => {
          calls.closed++;
        },
      };
    },
    loadDesktop: async () => {
      calls.imports++;
      if (fail) throw Error('synthetic initialization failure');
      return {
        initializeDesktop: () => {
          calls.initialized++;
          return main;
        },
        activateDesktopWindow: () => main,
      };
    },
  };
  globalThis[key] = fixture;
  const bootstrapUrl = new URL('../dist-electron/main/bootstrap.js', import.meta.url);
  let source = await readFile(bootstrapUrl, 'utf8');
  source = source
    .replace(
      /import \{ app, dialog, ipcMain \} from 'electron';/,
      `const {app,ipcMain,dialog}=globalThis.${key};`,
    )
    .replace(
      /import \{ shouldLaunchHidden \} from '.\/startup-policy.js';/,
      `const shouldLaunchHidden=()=>globalThis.${key}.hidden;`,
    )
    .replace(
      /import \{ createStartupSplash \} from '.\/startup-splash.js';/,
      `const createStartupSplash=globalThis.${key}.createStartupSplash;`,
    )
    .replace("await import('./index.js')", `await globalThis.${key}.loadDesktop()`)
    // A data: module has no directory. Resolve remaining imports relative to the real entry.
    .replace(
      /(\bfrom\s+|\bimport\(\s*)'((?:\.\/|\.\.\/)[^']+)'/g,
      (_match, prefix, specifier) =>
        `${prefix}${JSON.stringify(new URL(specifier, bootstrapUrl).href)}`,
    );
  source =
    `const {setTimeout,clearTimeout}=globalThis.${key};const console={info:()=>{}};\n` + source;
  await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  await tick();
  return {
    app,
    ipcMain,
    main,
    calls,
    fixture,
    paint,
    timers,
    finishReady: async () => {
      isReady = true;
      ready.resolve();
      await tick();
    },
    report: (sender) => ipcMain.emit('desktop-startup:phase', sender, 'ready'),
  };
}

test('secondary process quits without heavy imports or windows', async () => {
  const f = await bootstrapFixture({ locked: false });
  assert.equal(f.calls.quit, 1);
  assert.equal(f.calls.imports, 0);
  assert.equal(f.calls.splash, 0);
});

test('visible splash paints before heavy imports; repeated launches create one runtime', async () => {
  const f = await bootstrapFixture();
  assert.equal(f.calls.splash, 1);
  assert.equal(f.calls.imports, 0);
  f.app.emit('second-instance');
  f.app.emit('second-instance');
  assert.equal(f.calls.splash, 1);
  f.paint.resolve();
  await tick();
  assert.equal(f.calls.initialized, 1);
  assert.equal(f.calls.show, 0);
  f.report({ sender: {}, senderFrame: f.main.webContents.mainFrame });
  assert.equal(f.calls.show, 0);
  f.report({ sender: f.main.webContents, senderFrame: f.main.webContents.mainFrame });
  assert.equal(f.calls.show, 1);
  assert.equal(f.calls.closed, 1);
});

test('activation arriving before Electron readiness is not lost', async () => {
  const f = await bootstrapFixture({ hidden: true, delayReady: true });
  f.app.emit('second-instance');
  await f.finishReady();
  assert.equal(f.calls.splash, 1);
  f.paint.resolve();
  await tick();
  assert.equal(f.calls.initialized, 1);
});

test('background/login launch does not create a splash or show main window', async () => {
  const f = await bootstrapFixture({ hidden: true });
  assert.equal(f.calls.splash, 0);
  assert.equal(f.calls.initialized, 1);
  f.report({ sender: f.main.webContents, senderFrame: f.main.webContents.mainFrame });
  assert.equal(f.calls.show, 0);
  f.app.emit('second-instance');
  assert.equal(f.calls.show, 1);
});

test('a duplicate hidden launch does not focus or reveal the background app', async () => {
  const f = await bootstrapFixture({ hidden: true });
  f.app.emit('second-instance', {}, ['Vera Cowork.exe', '--hidden']);
  assert.equal(f.calls.splash, 0);
  assert.equal(f.calls.show, 0);
  assert.equal(f.calls.initialized, 1);
});

test('import failure leaves visible fixed error and does not reinitialize on another click', async () => {
  const f = await bootstrapFixture({ fail: true });
  f.paint.resolve();
  await tick();
  assert.match(f.fixture.view.status, /could not start/);
  f.app.emit('second-instance');
  assert.equal(f.calls.imports, 1);
  assert.equal(f.calls.initialized, 0);
});

test('splash creation failure uses a native error instead of an invisible locked process', async () => {
  const f = await bootstrapFixture({ failSplash: true });
  assert.equal(f.calls.dialogs, 1);
  assert.equal(f.calls.quit, 1);
  assert.equal(f.calls.imports, 0);
});

test('preload failure offers interface-only retry with a fresh watchdog', async () => {
  const f = await bootstrapFixture();
  f.paint.resolve();
  await tick();
  const timerCount = f.timers.length;
  f.main.webContents.emit('preload-error');
  assert.equal(f.fixture.view.canReload, true);
  assert.equal(f.fixture.view.busy, false);
  f.fixture.action('reload');
  assert.equal(f.calls.reloads, 1);
  assert.equal(f.calls.initialized, 1);
  assert.equal(f.timers.length, timerCount + 1);
  f.report({ sender: f.main.webContents, senderFrame: f.main.webContents.mainFrame });
  assert.equal(f.calls.show, 1);
});
