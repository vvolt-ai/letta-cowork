import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
let browser;
try {
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage();
  const outside = [], errors = [];
  await page.route('**/*', route => {
    if (route.request().url().startsWith(origin + '/')) return route.continue();
    outside.push(route.request().url());
    return route.abort();
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin + '/test/remote-access.fixture.html');
  const mode = page.getByLabel('Make available on');
  const toggle = page.getByRole('switch', { name: 'Enable remote access' });
  const name = page.getByLabel('Environment name');
  const status = page.getByRole('status');
  await page.getByText('online', { exact: true }).waitFor();
  assert.equal(await toggle.count(), 1);
  assert.equal(await mode.inputValue(), 'vera');
  assert.deepEqual(await page.evaluate(() => window.remoteFixture.updates), []);
  await mode.selectOption('vera-and-letta');
  await page.getByText('Vera’s allowed directories do not restrict Letta tools', { exact: false }).waitFor();
  await name.fill('Renamed Office Mac');
  await page.evaluate(() => window.remoteFixture.lettaStatus('disabled'));
  assert.equal(await name.inputValue(), 'Renamed Office Mac');
  await page.getByRole('button', { name: 'Save remote access' }).click();
  await status.getByText('Sign-in required', { exact: true }).waitFor();
  await page.getByText('TEST-CODE', { exact: true }).waitFor();
  assert.match(await status.innerText(), /Vera:\s*online.*Letta:\s*Sign-in required/);
  await page.evaluate(() => window.remoteFixture.lettaStatus('online'));
  await status.getByText('Online', { exact: true }).waitFor();
  assert.equal(await page.getByText('TEST-CODE', { exact: true }).count(), 0);
  await toggle.click();
  await status.getByText('Stopping…', { exact: true }).waitFor();
  assert.equal(await toggle.getAttribute('aria-checked'), 'false');
  const changes = await page.evaluate(() => window.remoteFixture.updates);
  assert.deepEqual(changes, [{ environmentName: 'Renamed Office Mac', providerMode: 'vera-and-letta', allowedDirectories: ['/fixture'] }, { enabled: false }]);
  assert.deepEqual(errors, []);
  assert.deepEqual(outside, []);
  console.log('Combined switch, explicit Vera/Letta choice, independent statuses, and draft preservation passed.');
} finally {
  await browser?.close();
  await server.close();
}
