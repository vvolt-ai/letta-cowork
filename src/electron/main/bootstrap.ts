/** Keep this entry small: lock + visible feedback before desktop dependency imports. */
import { app, dialog, ipcMain, type BrowserWindow } from 'electron';

import { shouldLaunchHidden } from './startup-policy.js';
import { createStartupSplash } from './startup-splash.js';
import { StartupState, isStartupSender } from './startup-state.js';
import { CONVERSATION_LINK_SCHEME, CoworkConversationInbox } from './conversation-links.js';

const started = performance.now();
const timing = (stage: string) =>
  console.info(
    '[desktop-startup]',
    JSON.stringify({ stage, elapsedMs: Math.round(performance.now() - started) }),
  );

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let main: BrowserWindow | null = null;
  let splash: ReturnType<typeof createStartupSplash> | undefined;
  let state: StartupState | undefined;
  let explicitActivation = false;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let reopen: (() => BrowserWindow) | undefined;
  let reportedReady = false;
  const conversationInbox = new CoworkConversationInbox();
  let chatLinksEnabled = false;

  function armWatchdog() {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      timing('startup_slow');
      state?.tookTooLong();
    }, 45000);
  }

  function reconcile() {
    if (!state || !app.isReady()) return;
    const view = state.snapshot;
    if (view.showSplash) {
      splash ??= createStartupSplash((action) => {
        if (action === 'quit') app.quit();
        if (action === 'show') state?.openApp();
        if (action === 'reload' && state?.retryInterface() && main && !main.isDestroyed()) {
          armWatchdog();
          main.webContents.reload();
        }
      });
      splash.update(view);
      splash.show();
    }
    if (view.showMain && main && !main.isDestroyed()) {
      if (main.isMinimized()) main.restore();
      if (!main.isVisible()) main.show();
      main.focus();
    }
    if (!view.showSplash) {
      splash?.close();
      splash = undefined;
    }
    if (view.ready) {
      clearTimeout(watchdog);
      if (!reportedReady) {
        reportedReady = true;
        timing('desktop_ready');
      }
    }
  }

  function activate() {
    explicitActivation = true;
    if (state?.snapshot.ready && main?.isDestroyed() && reopen) main = reopen();
    state?.requestVisible();
  }
  function receiveConversationLink(values: string[]) {
    if (!conversationInbox.receive(values)) return false;
    activate();
    if (chatLinksEnabled && main && !main.isDestroyed() && !main.webContents.isDestroyed()) {
      // Wakeup only. The signed-in workspace pulls the exact link after mounting.
      main.webContents.send('cowork-conversation-link:available');
    }
    return true;
  }
  // Install before loading services; remember requests arriving before a window exists.
  receiveConversationLink(process.argv);
  app.on('open-url', (event, url) => {
    if (receiveConversationLink([url])) event.preventDefault();
  });
  app.on('second-instance', (_event, commandLine) => {
    if (Array.isArray(commandLine) && receiveConversationLink(commandLine)) return;
    // A duplicate login/background invocation must not expose the workspace.
    if (!Array.isArray(commandLine) || !commandLine.includes('--hidden')) activate();
  });
  app.on('activate', activate);
  app.on('will-quit', () => clearTimeout(watchdog));
  ipcMain.handle('cowork-conversation-link:take', (event) => {
    if (!chatLinksEnabled || !main || main.isDestroyed() ||
      !isStartupSender(event.sender, event.senderFrame, main.webContents)) return;
    return conversationInbox.take();
  });
  ipcMain.on('desktop-startup:phase', (event, phase: unknown) => {
    if (
      !main ||
      main.isDestroyed() ||
      !isStartupSender(event.sender, event.senderFrame, main.webContents)
    )
      return;
    if (phase === 'ready') state?.rendererReady();
    // Other payloads cannot claim readiness or execute privileged actions.
  });

  void app
    .whenReady()
    .then(async () => {
      const login = process.platform === 'darwin' ? app.getLoginItemSettings() : {};
      const visible =
        explicitActivation || !shouldLaunchHidden(process.argv, process.platform, login);
      state = new StartupState(visible, reconcile);
      timing('electron_ready');
      reconcile();
      // A rendered lightweight window precedes evaluation of the heavy import graph.
      // Do not hang initialization if the splash renderer itself fails to paint.
      if (splash) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          splash.ready,
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, 3000);
          }),
        ]);
        clearTimeout(timer);
        timing('splash_prepared');
      }
      armWatchdog();
      const desktop = await import('./index.js');
      const { REMOTE_APP_ONLY } = await import('../app-mode.js');
      chatLinksEnabled = !REMOTE_APP_ONLY;
      if (chatLinksEnabled && app.isPackaged && process.platform === 'win32') {
        app.setAsDefaultProtocolClient(CONVERSATION_LINK_SCHEME);
      }
      timing('services_imported');
      main = desktop.initializeDesktop();
      reopen = desktop.activateDesktopWindow;
      main.webContents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
        if (isMainFrame && code !== -3 && !state?.snapshot.ready) {
          clearTimeout(watchdog);
          timing('interface_load_failed');
          state?.failed('interface');
        }
      });
      main.webContents.on('render-process-gone', () => {
        if (!state?.snapshot.ready) {
          clearTimeout(watchdog);
          timing('interface_process_failed');
          state?.failed('interface');
        }
      });
      main.webContents.on('preload-error', () => {
        if (!state?.snapshot.ready) {
          clearTimeout(watchdog);
          timing('interface_preload_failed');
          state?.failed('interface');
        }
      });
      state.servicesReady();
      timing('services_registered');
    })
    .catch(() => {
      clearTimeout(watchdog);
      timing('startup_failed');
      try {
        if (state) {
          state.failed('core');
          return;
        }
      } catch {
        /* A failed splash must not leave an invisible locked process. */
      }
      dialog.showErrorBox(
        'Vera Cowork could not start',
        'The startup window could not be created. Close and restart Vera Cowork.',
      );
      app.quit();
    });
}
