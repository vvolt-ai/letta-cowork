// Real Electron window-open behavior with a stub OS browser and isolated profile.
const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');
const { resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { pathToFileURL } = require('node:url');

if (!process.argv[2]) throw Error('Explicit isolated profile required');
app.setPath('userData', resolve(process.argv[2]));
const deadline = setTimeout(() => app.exit(1), 15000);

void app.whenReady().then(async () => {
  const { routeExternalLinks } = await import('../dist-electron/main/external-links.js');
  const fixture = resolve(__dirname, 'electron-external-links.fixture.html');
  const workspace = pathToFileURL(fixture).href;
  const window = new BrowserWindow({ show: false });
  const opened = [];
  routeExternalLinks(window.webContents, workspace, async (url) => { opened.push(url); });
  await window.loadFile(fixture, { hash: 'fixture' });
  for (const id of ['https', 'http', 'app', 'file', 'credentials']) {
    await window.webContents.executeJavaScript(`document.getElementById(${JSON.stringify(id)}).click()`, true);
  }
  await delay(100);
  assert.deepEqual(opened, [
    'https://example.invalid/search?q=a%20b&sort=asc#notes',
    'http://example.invalid/guide',
  ]);
  assert.equal(BrowserWindow.getAllWindows().length, 1);
  assert.equal(window.webContents.getURL(), `${workspace}#fixture`);

  await window.loadURL('data:text/html,<a target="_blank" href="https://example.invalid/other">Other page</a>');
  await window.webContents.executeJavaScript('document.querySelector("a").click()', true);
  await delay(100);
  assert.equal(opened.length, 2, 'An untrusted document cannot invoke the OS browser');
  assert.equal(BrowserWindow.getAllWindows().length, 1);
  console.log('Electron redirects HTTP(S) links to the OS browser without opening an internal window.');
  clearTimeout(deadline);
  app.exit(0);
}).catch((error) => {
  console.error(error);
  app.exit(1);
});
