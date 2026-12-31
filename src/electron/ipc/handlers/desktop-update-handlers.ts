import { app, ipcMain, shell, type BrowserWindow } from 'electron';
import Store from 'electron-store';
import { release } from 'node:os';
import { getVeraCoworkApiClient } from '../../api/index.js';
import { validateEventFrame } from '../../utils/index.js';
import { REMOTE_APP_ONLY } from '../../app-mode.js';
import { restartForWindowsUpdate } from '../../main/lifecycle.js';
import {
  prepareWindowsRestart,
  verifyWindowsUpdate,
} from '../../services/desktop-updates/windows-restart.js';
import {
  AUTO_UPDATE_CHECK_INTERVAL_MS,
  DesktopUpdateService,
  targetOsVersion,
} from '../../services/desktop-updates/update-service.js';
import { fetchDesktopRelease } from '../../services/desktop-updates/update-transport.js';
import { registerUpdateIpc } from '../../services/desktop-updates/update-ipc.js';
import {
  markInstallerOrigin,
  stageInstaller,
} from '../../services/desktop-updates/update-installer.js';
let disposePrevious: (() => void) | undefined;
export function registerDesktopUpdateHandlers(window: BrowserWindow) {
  disposePrevious?.();
  let disposed = false;
  const preferences = new Store<{ snooze?: { scope: string; version: string; until: number } }>({
    name: 'desktop-update-preferences',
  });
  const alive = () => !disposed && !window.isDestroyed() && !window.webContents.isDestroyed();
  const variant = REMOTE_APP_ONLY ? 'remote-only' : 'full';
  const clients = new WeakMap<object, number>();
  let nextClient = 0;
  const service = new DesktopUpdateService({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    isPackaged: app.isPackaged,
    variant,
    ...(process.platform === 'win32' && { restart: restartForWindowsUpdate }),
    now: Date.now,
    scope: () => {
      const api = getVeraCoworkApiClient(),
        user = api.currentUser,
        token = api.accessToken;
      if (!api.isAuthenticated() || !user || !token) return null;
      const base = api.apiBaseUrl;
      if (!clients.has(api)) clients.set(api, ++nextClient);
      return {
        key: JSON.stringify([
          base,
          clients.get(api),
          user.id,
          user.currentOrganization?.organizationId ?? user.organizationId,
          api.authContextRevision,
        ]),
        fetchLatest: () =>
          fetchDesktopRelease(base, token, {
            version: app.getVersion(),
            platform: process.platform,
            arch: process.arch,
            variant,
            osVersion:
              typeof process.getSystemVersion === 'function'
                ? process.getSystemVersion()
                : targetOsVersion(process.platform, release()),
          }),
      };
    },
    readSnooze: () => preferences.get('snooze'),
    writeSnooze: (value) => preferences.set('snooze', value),
    openDownload: async (url) => {
      if (!alive()) throw Error('Update window closed');
      await shell.openExternal(url);
    },
    stage: (asset, signal) =>
      stageInstaller(asset, signal, {
        tempDir: app.getPath('temp'),
        markOrigin: (path) => markInstallerOrigin(path, process.platform),
        ...(process.platform === 'win32' &&
          asset.windowsRestart && {
            windowsRestart: {
              verify: (path: string, signal: AbortSignal) =>
                verifyWindowsUpdate(path, asset.sha256, app.getPath('exe'), signal),
              prepare: (path: string, signal: AbortSignal) =>
                prepareWindowsRestart(path, asset.sha256, app.getPath('exe'), signal),
            },
          }),
        openLocal: async (path) => {
          if (!alive()) throw Error('Update window closed');
          if (process.platform === 'linux') shell.showItemInFolder(path);
          else if (await shell.openPath(path)) throw Error('Could not open installer');
        },
      }),
    emit: (state) => {
      if (alive()) window.webContents.send('desktop-updates:state', state);
    },
  });
  const unwire = registerUpdateIpc(window, service, ipcMain, validateEventFrame, alive);
  const initial = setTimeout(() => void service.check(false).catch(() => {}), 30000);
  initial.unref();
  // Scheduled ticks must not be skipped by a startup/auth/manual check that
  // happened after the timer started. Keep the packaged/auth/snooze gates.
  const interval = setInterval(
    () => void service.check(false, true).catch(() => {}),
    AUTO_UPDATE_CHECK_INTERVAL_MS,
  );
  interval.unref();
  // Invalidate pending files promptly on logout or account/origin switch, even
  // when no renderer is currently displaying update status.
  const scopeCheck = setInterval(() => service.getState(), 2000);
  scopeCheck.unref();
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearTimeout(initial);
    clearInterval(interval);
    clearInterval(scopeCheck);
    service.dispose();
    unwire();
    app.off('before-quit', dispose);
    window.off('closed', dispose);
  };
  disposePrevious = dispose;
  app.once('before-quit', dispose);
  window.once('closed', dispose);
  return dispose;
}
