import { BrowserWindow } from 'electron';

type Feedback = { status: string; canShowMain: boolean; canReload: boolean; busy: boolean };

export const startupHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Starting Vera Cowork</title><style>
*{box-sizing:border-box}body{margin:0;background:#faf9f6;color:#202629;font:15px system-ui,sans-serif}
main{padding:38px 32px;text-align:center}.brand{margin:auto;width:55px;height:55px;border-radius:16px;background:#173f47;color:white;font-size:35px;font-weight:700}
h1{font-size:23px;margin:18px 0 8px}.spinner{width:24px;height:24px;margin:22px auto;border:3px solid #d8e2e1;border-top-color:#23656a;border-radius:50%;animation:spin 1s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}#status{min-height:44px;line-height:1.5;margin:12px 0}footer{color:#657174;font-size:12px;line-height:1.5}
nav{margin-top:18px;display:flex;justify-content:center;gap:20px}a{color:#23656a;text-decoration:underline;font-size:13px}a[hidden]{display:none}
</style></head><body><main><div class="brand" aria-hidden="true">V</div><h1>Vera Cowork</h1>
<div id="spinner" class="spinner" aria-hidden="true"></div><p id="status" role="status" aria-live="polite">Starting Vera Cowork…</p>
<footer>Please keep this window open—there is no need to launch the app again.<br>Optional services continue connecting in the background.</footer>
<nav><a id="open" href="vera-startup://show" hidden>Open app</a><a id="reload" href="vera-startup://reload" hidden>Reload interface</a><a href="vera-startup://quit">Quit</a></nav>
</main></body></html>`;

export function startupAction(url: string): 'show' | 'reload' | 'quit' | null {
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== 'vera-startup:' ||
      parsed.username ||
      parsed.password ||
      parsed.port ||
      parsed.search ||
      parsed.hash ||
      !['', '/'].includes(parsed.pathname)
    )
      return null;
    return ['show', 'reload', 'quit'].includes(parsed.hostname)
      ? (parsed.hostname as 'show' | 'reload' | 'quit')
      : null;
  } catch {
    return null;
  }
}

export function createStartupSplash(action: (value: 'show' | 'reload' | 'quit') => void) {
  const window = new BrowserWindow({
    width: 480,
    height: 380,
    show: false,
    frame: false,
    resizable: false,
    backgroundColor: '#faf9f6',
    title: 'Starting Vera Cowork',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  let painted = false,
    visible = false;
  let latest: Feedback = {
    status: 'Loading desktop services…',
    canShowMain: false,
    canReload: false,
    busy: true,
  };
  const update = (feedback: Feedback) => {
    latest = feedback;
    if (!painted || window.isDestroyed()) return;
    // Fixed DOM operation, JSON-encoded text only; no remote content or preload.
    void window.webContents
      .executeJavaScript(
        `(() => {
      const state = ${JSON.stringify(latest)};
      document.getElementById('status').textContent = state.status;
      document.getElementById('spinner').hidden = !state.busy;
      document.getElementById('open').hidden = !state.canShowMain;
      document.getElementById('reload').hidden = !state.canReload;
    })()`,
      )
      .catch(() => {
        /* Closing the splash must not fail startup. */
      });
  };
  const ready = new Promise<void>((resolve) => {
    window.once('ready-to-show', () => {
      painted = true;
      update(latest);
      if (visible) window.show();
      resolve();
    });
    window.once('closed', () => resolve());
    void window
      .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(startupHtml)}`)
      .catch(() => resolve());
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    event.preventDefault();
    const value = startupAction(url);
    if (value) action(value);
  });
  return {
    ready,
    update,
    show() {
      visible = true;
      if (painted && !window.isDestroyed()) {
        if (window.isMinimized()) window.restore();
        window.show();
        window.focus();
      }
    },
    close() {
      if (!window.isDestroyed()) window.destroy();
    },
  };
}
