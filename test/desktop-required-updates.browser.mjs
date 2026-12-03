// Actual components, isolated local IPC fixture, no account or real downloads.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cacheDir = await mkdtemp(join(tmpdir(), 'cowork-required-ui-'));
let server, browser;
try {
  server = await createServer({
    root,
    configFile: false,
    envDir: false,
    cacheDir,
    plugins: [react(), tailwindcss()],
    server: { host: '127.0.0.1', port: 0 },
  });
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(origin + '/test/desktop-updates.fixture.html?required=true');
  const gate = page.getByRole('alertdialog');
  await gate.waitFor({ state: 'visible' });
  assert.equal(await gate.evaluate((node) => node.matches(':modal')), true);
  assert.equal(await page.getByRole('button', { name: 'Later', exact: true }).count(), 0);
  assert.equal(
    await page.getByRole('button', { name: 'Remind me tomorrow', exact: true }).count(),
    0,
  );
  await page.keyboard.press('Escape');
  assert.equal(await gate.evaluate((node) => node.open), true);
  await page.mouse.click(5, 5);
  assert.equal(await gate.evaluate((node) => node.open), true);
  const background = await page
    .getByRole('button', { name: 'Simulate current', exact: true })
    .boundingBox();
  assert.ok(background);
  await page.mouse.click(background.x + background.width / 2, background.y + background.height / 2);
  assert.equal(
    await page.evaluate(() => window.__desktopUpdateFixture.state().status),
    'available',
  );
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press(key);
      assert.equal(
        await page.evaluate(() => Boolean(document.activeElement?.closest('dialog'))),
        true,
      );
    }
  }
  await gate.getByRole('button', { name: 'Download update', exact: true }).click();
  await page.waitForFunction(() => window.__desktopUpdateFixture.counts().downloads === 1);
  assert.equal(await gate.evaluate((node) => node.open), true);
  await gate.getByRole('button', { name: 'Check again', exact: true }).click();
  await page.waitForFunction(() => window.__desktopUpdateFixture.counts().checks === 1);
  assert.equal(await gate.evaluate((node) => node.open), true);
  await page.evaluate(() => {
    const fixture = window.__desktopUpdateFixture;
    fixture.publish({
      ...fixture.state(),
      showPrompt: false,
      status: 'error',
      message: 'Fixture offline',
    });
  });
  assert.equal(await gate.evaluate((node) => node.open), true);
  await page.evaluate(() => {
    const fixture = window.__desktopUpdateFixture;
    fixture.publish({
      ...fixture.state(),
      status: 'up-to-date',
      showPrompt: false,
      release: undefined,
    });
  });
  await gate.waitFor({ state: 'detached' });
  await page.goto(origin + '/test/desktop-updates.fixture.html?required=false');
  const optional = page.locator('aside[role="status"]');
  await optional.waitFor({ state: 'visible' });
  await optional.getByRole('button', { name: 'Later', exact: true }).click();
  await optional.waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      verified: [
        'native modal top layer',
        'Escape/outside/background cannot dismiss',
        'focus stays inside modal',
        'no Later/reminder controls',
        'download/recheck preserve gate',
        'retained requirement survives UI error/hidden-prompt state',
        'valid current response removes gate',
        'optional Later still works',
      ],
      realDownloads: 0,
      liveAccountRequests: 0,
    }),
  );
} finally {
  await browser?.close();
  await server?.close();
  await rm(cacheDir, { recursive: true, force: true });
}
