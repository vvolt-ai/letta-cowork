import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const origin = 'http://127.0.0.1:5199';
const dev = spawn(
  'bun',
  ['run', 'dev:react', '--host', '127.0.0.1', '--port', '5199', '--strictPort'],
  { detached: true, stdio: ['ignore', 'pipe', 'pipe'] },
);
let log = '',
  browser;
dev.stdout.on('data', (data) => {
  log += data;
});
dev.stderr.on('data', (data) => {
  log += data;
});
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (dev.exitCode !== null) throw Error(log.slice(-1000));
    try {
      ready = (await fetch(origin + '/test/dashboard-collection.fixture.html')).ok;
    } catch {}
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert(ready, 'Collection fixture server not ready');
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1320, height: 880 } });
  page.setDefaultTimeout(10000);
  const errors = [],
    external = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => {
    if (route.request().url().startsWith(origin)) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  await page.goto(origin + '/test/dashboard-collection.fixture.html');
  await page.getByRole('heading', { name: 'Contracts fixture summary', exact: true }).waitFor();
  await page.locator('.overscroll-contain').evaluate((element) => {
    element.scrollTop = 480;
  });
  await page.waitForFunction(() => document.querySelector('.overscroll-contain')?.scrollTop > 300);
  await page.getByRole('button', { name: 'Logistics', exact: true }).click();
  await page.getByRole('heading', { name: 'Logistics fixture summary', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Contracts · Default', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.overscroll-contain')?.scrollTop > 300);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Maintenance prompt', exact: true })
    .fill('unsaved contracts instructions');
  await page.getByRole('button', { name: 'Logistics', exact: true }).click();
  await page.getByRole('heading', { name: 'Logistics fixture summary', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Contracts · Default', exact: true }).click();
  await page.getByRole('textbox', { name: 'Maintenance prompt', exact: true }).waitFor();
  assert.equal(
    await page.getByRole('textbox', { name: 'Maintenance prompt', exact: true }).inputValue(),
    'unsaved contracts instructions',
  );
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Ask agent', exact: true }).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Refresh now', exact: true }).count(), 0);
  const snapshot = await page.evaluate(() => window.collectionFixture.snapshot());
  assert.equal(snapshot.calls.filter(call => call.type === 'session.continue').length, 0);
  assert.equal(snapshot.active, 'conv-main');
  assert.equal(snapshot.prompt, 'main chat unsent draft');
  await page.getByRole('button', { name: '+ New dashboard', exact: true }).click();
  await page.getByRole('button', { name: 'Invoices', exact: true }).click();
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Accounts review');
  await page.getByRole('button', { name: 'Maintaining agent', exact: true }).click();
  await page.getByText('Fixture agent', { exact: true }).click();
  await page.getByRole('button', { name: 'Save settings', exact: true }).click();
  await page.getByRole('button', { name: 'Accounts review', exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    'No narrow-screen horizontal page overflow',
  );
  await page.evaluate(() =>
    window.collectionFixture.holdRead('11111111-1111-4111-8111-111111111111'),
  );
  await page.getByRole('button', { name: 'Contracts · Default', exact: true }).click();
  await page.waitForFunction(() => window.collectionFixture.snapshot().heldRead);
  await page.getByRole('button', { name: 'Switch fixture owner', exact: true }).click();
  await page.evaluate(() => window.collectionFixture.releaseRead());
  await page.getByRole('heading', { name: 'Other owner fixture summary', exact: true }).waitFor();
  assert.equal(
    await page.getByRole('region', { name: 'Dashboard agent conversation', exact: true }).count(),
    0,
  );
  assert.equal(await page.getByText('Contracts fixture summary', { exact: true }).count(), 0);
  assert.equal(await page.getByText('private invoice draft', { exact: true }).count(), 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(
    external,
    [],
    'Summary and embedded-chat Markdown must not load tracking images',
  );
  console.log(
    'Dashboard collection browser fixture passed: multiple stored boards/templates, independent settings/drafts, no execution controls or model dispatch, global draft isolation, safe rendering, owner switch and narrow layout.',
  );
} finally {
  await browser?.close();
  if (dev.exitCode === null) {
    try {
      process.kill(-dev.pid, 'SIGTERM');
    } catch {}
  }
}
