// Isolated native-Electron smoke test: no desktop runtime, auth, providers,
// login-item writes, model execution or existing userData access.
const { app, BrowserWindow } = require('electron');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');

if (!process.argv[2]) throw Error('Explicit isolated profile required');
app.setPath('userData', resolve(process.argv[2]));
app.disableHardwareAcceleration();
const deadline = setTimeout(() => {
  console.error('STARTUP_SPLASH_SMOKE_TIMEOUT');
  app.exit(1);
}, 15000);

void app
  .whenReady()
  .then(async () => {
    const { createStartupSplash, startupAction } = await import(
      pathToFileURL(resolve(__dirname, '../dist-electron/main/startup-splash.js')).href
    );
    for (const bad of [
      'https://example.invalid/quit',
      'vera-startup://show/path',
      'vera-startup://quit?x=1',
      'vera-startup://show:12',
    ]) {
      assert.equal(startupAction(bad), null);
    }
    let resolveAction;
    const action = new Promise((resolve) => {
      resolveAction = resolve;
    });
    const splash = createStartupSplash((value) => resolveAction(value));
    await splash.ready;
    const win = BrowserWindow.getAllWindows()[0];
    assert.equal(win.isVisible(), false);
    const prefs = win.webContents.getLastWebPreferences();
    assert.equal(prefs.sandbox, true);
    assert.equal(prefs.contextIsolation, true);
    assert.equal(prefs.nodeIntegration, false);
    assert.equal(prefs.preload, undefined);
    const text = 'Synthetic <script>throw new Error("must stay text")</script>';
    splash.update({ status: text, canShowMain: true, canReload: false, busy: false });
    const actual = await win.webContents.executeJavaScript(
      `({text:document.getElementById('status').textContent,spinner:document.getElementById('spinner').hidden,bridge:typeof window.electron,node:typeof require})`,
    );
    assert.deepEqual(actual, { text, spinner: true, bridge: 'undefined', node: 'undefined' });
    await win.webContents.executeJavaScript("document.getElementById('open').click()", true);
    assert.equal(await action, 'show');
    splash.close();
    clearTimeout(deadline);
    console.log('STARTUP_SPLASH_SMOKE_OK');
    app.exit(0);
  })
  .catch(() => {
    clearTimeout(deadline);
    console.error('STARTUP_SPLASH_SMOKE_FAILED');
    app.exit(1);
  });
