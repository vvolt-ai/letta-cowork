import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jzZkAAAAASUVORK5CYII=', 'base64');
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  const page = await browser.newPage();
  const errors = [], downloads = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('download', download => downloads.push(download.suggestedFilename()));
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url === 'https://filemanage.ngrok.app/files/fixture-image') {
      return route.fulfill({ body: png, contentType: 'application/octet-stream', headers: { 'content-disposition': 'attachment; filename="fixture.png"' } });
    }
    return url.startsWith(origin + '/') ? route.continue() : route.abort();
  });
  await page.goto(origin + '/test/chat-image-preview.fixture.html');
  for (const name of ['draft.png', 'history.png', 'remote.png']) {
    const button = page.getByRole('button', { name: `Preview ${name}` });
    await button.getByRole('img').evaluate(img => img.decode());
    await button.click();
    const dialog = page.getByRole('dialog', { name });
    await dialog.getByRole('img').evaluate(img => img.decode());
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  }
  assert.deepEqual(downloads, []);
  assert.deepEqual(errors, []);
  assert.equal(browser.contexts()[0].pages().length, 1);
  console.log('Composer blob, history data, and download-header images open in the dialog without downloads.');
} finally {
  await browser?.close();
  await server.close();
}
