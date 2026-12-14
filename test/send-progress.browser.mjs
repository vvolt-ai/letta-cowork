import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
const origin = 'http://127.0.0.1:5197';
const server = spawn(
  'bun',
  ['run', 'dev:react', '--host', '127.0.0.1', '--port', '5197', '--strictPort'],
  { detached: true, stdio: ['ignore', 'pipe', 'pipe'] },
);
let output = '',
  browser;
server.stdout.on('data', (x) => (output += x));
server.stderr.on('data', (x) => (output += x));
try {
  for (let attempt = 0; ; attempt++) {
    if (server.exitCode !== null || attempt === 100) throw Error(output.slice(-2000));
    try {
      if ((await fetch(origin + '/test/prompt-controls.fixture.html')).ok) break;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } }),
    errors = [],
    outside = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => {
    const request = route.request();
    if (request.url().startsWith(origin)) return route.continue();
    if (request.method() === 'POST' && request.url().includes('/upload'))
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({
          success: true,
          file_id: `fixture-${Date.now()}`,
          file_name: 'fixture.txt',
          url: origin + '/fixture-file',
        }),
      });
    outside.push(request.url());
    return route.abort();
  });
  await page.goto(origin + '/test/prompt-controls.fixture.html');
  await page.waitForFunction(() => Boolean(window.promptFixture));
  await page.evaluate(() => window.promptFixture.select('conv-ui-a'));
  const input = page.locator('textarea');
  await input.fill('First original draft');
  await page.getByRole('button', { name: 'Send prompt', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Sending your message…' }).waitFor();
  assert.equal(await input.inputValue(), 'First original draft');
  await mkdir('test-results/send-progress', { recursive: true });
  await page.screenshot({ path: 'test-results/send-progress/sending.png', fullPage: true });
  await input.press('Control+Enter');
  await input.press('Control+Enter');
  assert.equal((await page.evaluate(() => window.promptFixture.snapshot().calls)).length, 1);
  await page.evaluate(() => window.promptFixture.receipt(0, 'preparing'));
  await page.getByRole('status').filter({ hasText: 'Preparing your request…' }).waitFor();
  await input.fill('Newer text while waiting');
  await page.evaluate(() => window.promptFixture.receipt(0, 'queued'));
  await page.getByRole('status').filter({ hasText: 'Message accepted and queued…' }).waitFor();
  assert.equal(await input.inputValue(), 'Newer text while waiting');
  await page.evaluate(() => {
    window.promptFixture.receipt(0, 'dispatched');
    window.promptFixture.receipt(0, 'accepted');
    window.promptFixture.complete('conv-ui-a');
  });
  await page.getByRole('button', { name: 'Send prompt', exact: true }).waitFor();

  // Uploaded files stay until exact admission; files added during the wait stay.
  await page
    .locator('input[type=file]')
    .setInputFiles({
      name: 'before.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('synthetic fixture only'),
    });
  await page.waitForFunction(() => !document.body.textContent.includes('Uploading'));
  await page.getByRole('button', { name: 'Send prompt', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Sending your message…' }).waitFor();
  await page
    .locator('input[type=file]')
    .setInputFiles({
      name: 'after.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('new attachment'),
    });
  await page.waitForFunction(() => document.body.textContent.includes('after.txt'));
  await page.evaluate(() => window.promptFixture.receipt(1, 'failed'));
  await page
    .getByRole('status')
    .filter({ hasText: 'Message was not accepted. Your draft was kept.' })
    .waitFor();
  assert.equal(await input.inputValue(), 'Newer text while waiting');
  assert(await page.getByText('before.txt', { exact: true }).count());
  assert(await page.getByText('after.txt', { exact: true }).count());

  // A late receipt is scoped even after the user moves to another thread.
  await page.getByRole('button', { name: 'Send prompt', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Sending your message…' }).waitFor();
  await page.locator('input[type=file]').setInputFiles({ name: 'third.txt', mimeType: 'text/plain', buffer: Buffer.from('later attachment stays') });
  await page.getByText('third.txt', { exact: true }).waitFor();
  await page.evaluate(() => window.promptFixture.select('conv-ui-b'));
  await input.fill('Other conversation draft');
  await page.evaluate(() => window.promptFixture.receipt(2, 'queued'));
  assert.equal(await input.inputValue(), 'Other conversation draft');
  assert(await page.getByText('third.txt', { exact: true }).count());
  await page.getByText('before.txt', { exact: true }).waitFor({ state: 'detached' });
  await page.getByText('after.txt', { exact: true }).waitFor({ state: 'detached' });
  assert.equal(await page.getByText('before.txt', { exact: true }).count(), 0);
  assert.equal(await page.getByText('after.txt', { exact: true }).count(), 0);
  assert.equal(await page.getByRole('status').count(), 0);
  await page.evaluate(() => window.promptFixture.select('conv-ui-a'));
  await page.getByRole('status').filter({ hasText: 'Message accepted and queued…' }).waitFor();
  await mkdir('test-results/send-progress', { recursive: true });
  await page.screenshot({ path: 'test-results/send-progress/queued.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await page.getByRole('status').locator('span').evaluate(element => getComputedStyle(element).animationName), 'none');
  // Exercise the actual header/timeline, not just an isolated composer. A cold
  // history response must not make a silently initializing live turn look Ready.
  await page.setViewportSize({width:1280,height:900});
  await page.goto(origin+'/test/fixtures/chat-ux.html');
  await page.clock.install();
  await page.getByRole('button',{name:'cold-start fixture',exact:true}).click();
  const progress=page.getByTestId('turn-progress');
  await progress.getByText('Preparing a response',{exact:true}).waitFor();
  assert.equal(await page.getByText('Ready',{exact:true}).count(),0);
  await page.clock.fastForward(21000);
  await progress.getByText('Preparing a response',{exact:true}).waitFor();
  assert.equal(await page.getByText('Ready',{exact:true}).count(),0);
  await page.screenshot({path:'test-results/send-progress/cold-start.png',fullPage:true});
  await page.getByRole('button',{name:'completed fixture',exact:true}).click();
  await progress.getByText('Completed',{exact:true}).waitFor();
  assert.match(await progress.innerText(), /Response finished/);
  assert.deepEqual(errors, []);
  assert.deepEqual(outside, []);
  console.log(
    'Real composer/workspace browser checks passed: immediate feedback, exact acknowledgments, draft/attachment retention, chat switching and cold-start history hydration through 21 seconds without agent text; no live requests.',
  );
} finally {
  await browser?.close();
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill('SIGTERM');
  }
}
