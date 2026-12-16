import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const artifacts = await mkdtemp(join(tmpdir(), 'cowork-codex-ui-'));
let server, browser;
const errors = [],
  external = [];
try {
  server = await createServer({
    root,
    configFile: false,
    envDir: false,
    cacheDir: join(artifacts, 'cache'),
    plugins: [react(), tailwind()],
    resolve: { alias: { '@': join(root, 'src') } },
    server: { host: '127.0.0.1', port: 0 },
  });
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  const page = await browser.newPage({ viewport: { width: 1150, height: 900 } });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => {
    if (new URL(route.request().url()).origin !== origin) {
      external.push('blocked external request');
      return route.abort();
    }
    return route.continue();
  });
  await page.goto(origin + '/test/fixtures/codex-settings.html');
  const enable = page.getByLabel('Enable Codex delegation for this account');
  const acknowledgment = page.getByLabel(/I authorize this account/);
  const save = page.getByRole('button', { name: 'Save configuration', exact: true });
  const check = page.getByRole('button', { name: 'Check version and login', exact: true });
  await enable.waitFor();
  assert.equal(await enable.isChecked(), false);
  await check.click();
  await page.getByRole('status').filter({ hasText: 'Logged in (chatgpt)' }).waitFor();
  let calls = await page.evaluate(() => window.codexFixture.calls);
  assert.equal(calls[0].kind, 'probe');
  assert.equal(calls[0].settings.enabled, false);
  await enable.check();
  assert.equal(await save.isDisabled(), true);
  await acknowledgment.check();
  assert.equal(await save.isDisabled(), false);
  await save.click();
  await page.getByRole('status').filter({ hasText: 'Saved for this account' }).waitFor();
  calls = await page.evaluate(() => window.codexFixture.calls);
  assert.equal(calls[1].scope, 'actor-A');
  assert.equal(calls[1].settings.acknowledgeFullAccess, true);
  await page
    .getByLabel(/Authorized Codex profile directory/)
    .fill('/fixture/actor-A/changed-profile');
  assert.equal(
    await acknowledgment.isChecked(),
    false,
    'Changed profile requires fresh operator acknowledgment',
  );
  assert.equal(await save.isDisabled(), true);
  await acknowledgment.check();
  await page.screenshot({ path: join(artifacts, 'codex-desktop.png'), fullPage: true });
  await page.evaluate(() => window.codexFixture.hold());
  await check.click();
  await page.getByRole('button', { name: 'Switch account fixture' }).click();
  await page.getByLabel(/Authorized Codex profile directory/).waitFor();
  await page.evaluate(() => window.codexFixture.finish());
  await page.waitForFunction(() =>
    document.querySelector('input[value="/fixture/actor-B/.codex"]'),
  );
  assert.equal(await enable.isChecked(), false);
  assert.equal(
    await page.getByRole('status').filter({ hasText: 'Logged in' }).count(),
    0,
    'Old-account diagnostics cannot paint the new account',
  );
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.screenshot({ path: join(artifacts, 'codex-mobile.png'), fullPage: true });
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log(
    JSON.stringify({
      verified: [
        'explicit profile paths',
        'disabled by default',
        'full-access acknowledgment',
        'non-model status probe',
        'account-scoped save',
        'late-result isolation',
        'desktop/mobile layout',
      ],
      artifacts,
      liveCalls: 0,
    }),
  );
} finally {
  await browser?.close();
  await server?.close();
}
