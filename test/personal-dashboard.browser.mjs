import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const origin = 'http://127.0.0.1:5198';
const dev = spawn(
  'bun',
  ['run', 'dev:react', '--host', '127.0.0.1', '--port', '5198', '--strictPort'],
  { detached: true, stdio: ['ignore', 'pipe', 'pipe'] },
);
let log = '',
  browser;
dev.stdout.on('data', (value) => {
  log += value;
});
dev.stderr.on('data', (value) => {
  log += value;
});
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (dev.exitCode !== null) throw Error('Fixture server failed: ' + log.slice(-1000));
    try {
      ready = (await fetch(origin + '/test/personal-dashboard.fixture.html')).ok;
    } catch {}
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert(ready, 'Fixture server not ready');
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  const errors = [],
    outside = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(origin)) return route.continue();
    outside.push(url);
    return route.abort();
  });
  await page.goto(origin + '/test/personal-dashboard.fixture.html');
  await page.getByRole('heading', { name: 'Private one', exact: true }).waitFor();
  assert.equal(
    await page.locator('article img, article script, article a[href^="javascript:"]').count(),
    0,
  );
  assert.equal(await page.locator('article table').count(), 1);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page
    .getByLabel('Maintenance prompt', { exact: true })
    .fill('Keep this unsaved owner draft');
  await page.evaluate(() => {
    window.dashboardFixture.append();
    window.dashboardFixture.poll();
  });
  await page.getByText('New fixture outcome', { exact: true }).waitFor();
  assert.equal(
    await page.getByLabel('Maintenance prompt', { exact: true }).inputValue(),
    'Keep this unsaved owner draft',
  );
  await page.evaluate(() => window.dashboardFixture.conflict());
  await page.getByRole('button', { name: 'Save settings', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: '409 Settings changed' }).waitFor();
  assert.equal(
    await page.getByLabel('Maintenance prompt', { exact: true }).inputValue(),
    'Keep this unsaved owner draft',
  );
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.evaluate(() => {
    window.dashboardFixture.holdNext();
    window.dashboardFixture.poll();
  });
  await page.getByRole('button', { name: 'Refresh now', exact: true }).click();
  await page.getByText('Manual refresh outcome', { exact: true }).waitFor();
  await page.evaluate(() => window.dashboardFixture.release());
  await page.getByRole('button', { name: 'Switch fixture owner', exact: true }).click();
  await page.getByRole('heading', { name: 'Private two', exact: true }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Private one', exact: true }).count(), 0);
  await page.setViewportSize({ width: 420, height: 850 });
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    'Narrow layout overflow',
  );
  await mkdir('/tmp/cowork-dashboard-validation', { recursive: true });
  await page.screenshot({
    path: '/tmp/cowork-dashboard-validation/dashboard-narrow.png',
    fullPage: true,
  });
  assert.deepEqual(outside, [], 'No tracking-image or other external requests');
  assert.deepEqual(errors, [], 'No page runtime errors');
  console.log(
    'Dashboard browser fixture passed: safe rendering, prompt preservation, conflict handling, stale read fencing, owner switch, narrow layout.',
  );
} finally {
  await browser?.close();
  if (dev.exitCode === null) {
    try {
      process.kill(-dev.pid, 'SIGTERM');
    } catch {}
  }
}
