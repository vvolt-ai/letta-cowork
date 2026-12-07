import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { chromium } from 'playwright';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  artifacts = await mkdtemp(join(tmpdir(), 'mcp-personal-auth-'));
let vite, browser;
const errors = [];
try {
  vite = await createServer({
    root,
    configFile: false,
    envDir: false,
    cacheDir: join(artifacts, 'cache'),
    plugins: [react(), tailwind()],
    resolve: { dedupe: ['react', 'react-dom'] },
    server: { host: '127.0.0.1', port: 0, fs: { allow: [resolve(root, '..')] } },
  });
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const variant of ['desktop', 'web']) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    );
    await page.goto(
      origin + '/test/fixtures/mcp-personal-auth.html' + (variant === 'web' ? '?web' : ''),
    );
    await page.getByRole('button', { name: 'My credentials', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Edit', exact: true }).count(), 0);
    const open = () => page.getByRole('button', { name: 'My credentials', exact: true }).click();
    await open();
    const token = page.getByLabel('Personal token', { exact: true });
    await token.waitFor();
    assert.equal(await token.inputValue(), '');
    assert.equal(await page.getByText('SAVED_SECRET_MUST_NOT_HYDRATE').count(), 0);
    await page.evaluate(() => (window.personalFixture.mode = 'fail'));
    await token.fill('SYNTHETIC_PERSONAL_TOKEN');
    await page.getByRole('button', { name: 'Save personal token', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Request failed' }).waitFor();
    assert.equal(await token.inputValue(), 'SYNTHETIC_PERSONAL_TOKEN');
    assert.equal(await page.getByText('PRIVATE_FAILURE_MUST_NOT_RENDER').count(), 0);
    assert.equal(
      await page.evaluate(
        () => window.personalFixture.calls.filter((c) => c.method === 'PUT').length,
      ),
      1,
    );
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await open();
    await token.waitFor();
    assert.equal(await token.inputValue(), '');
    await token.fill('SYNTHETIC_PERSONAL_TOKEN_2');
    await page.evaluate(() => (window.personalFixture.mode = 'pending'));
    await page.getByRole('button', { name: 'Save personal token', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'Close', exact: true }).isDisabled(), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('dialog').count(), 1);
    await page.evaluate(() => {
      window.personalFixture.mode = 'ok';
      window.personalFixture.resolve();
    });
    await page.getByText('Personal token saved for your account only.', { exact: true }).waitFor();
    assert.equal(await token.inputValue(), '');
    const calls = await page.evaluate(() => window.personalFixture.calls);
    assert.deepEqual(calls.filter((c) => c.method === 'PUT').at(-1).data, {
      contextId: 'a'.repeat(64),
      authToken: 'SYNTHETIC_PERSONAL_TOKEN_2',
      authHeaderName: 'Authorization',
    });
    await page.getByRole('button', { name: 'Use shared credentials', exact: true }).click();
    await page
      .getByText('Personal override removed. Server authentication will be used.', { exact: true })
      .waitFor();
    assert.equal(
      await page.evaluate(
        () => window.personalFixture.calls.filter((c) => c.method === 'DELETE').length,
      ),
      1,
    );
    await page.setViewportSize({ width: 375, height: 812 });
    const box = await page.getByRole('dialog').boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 376);
    await page.screenshot({ path: join(artifacts, variant + '-mobile.png') });
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      verified: [
        'desktop and web read-only shared server action',
        'write-only tokens',
        'save/remove own override',
        'failed draft preservation/no retry',
        'busy/escape protection',
        'mobile layout',
      ],
      artifacts,
      liveRequests: 0,
    }),
  );
} finally {
  await browser?.close();
  await vite?.close();
}
