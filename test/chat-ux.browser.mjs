import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { chromium } from 'playwright';

const artifacts = await mkdtemp(join(tmpdir(), 'cowork-chat-ux-'));
let server, browser;
const errors = [],
  unexpected = [];
try {
  server = await createServer({
    root: join(dirname(fileURLToPath(import.meta.url)), '..'),
    configFile: false,
    envDir: false,
    cacheDir: join(artifacts, 'cache'),
    plugins: [react(), tailwind()],
    resolve: { alias: { '@': join(dirname(fileURLToPath(import.meta.url)), '../src') } },
    server: { host: '127.0.0.1', port: 0 },
  });
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || url.pathname.startsWith('/api/')) {
      unexpected.push(url.pathname);
      return route.abort();
    }
    return route.continue();
  });
  await page.goto(origin + '/test/fixtures/chat-ux.html');
  const progress = page.getByTestId('turn-progress');
  const stage = async (name) => {
    await page.getByRole('button', { name: name + ' fixture', exact: true }).click();
  };
  await progress.getByText('Waiting for a reply', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: /^View runs$|^Runs$/i }).count(), 0);
  await page.getByRole('button', { name: 'Open in Letta', exact: true }).click();
  assert.deepEqual(await page.evaluate(() => window.chatFixture.externalUrls), [
    'https://chat.letta.com/chat/agent-fixture?conversation=chat-ux-fixture',
  ]);
  await page.getByRole('button', { name: 'Rename conversation', exact: true }).click();
  await page.getByRole('textbox', { name: 'Conversation name', exact: true }).fill('Failed rename attempt');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Rename conversation', exact: true }).click();
  const nameInput = page.getByRole('textbox', { name: 'Conversation name', exact: true });
  await nameInput.fill('Named research conversation');
  await nameInput.press('Enter');
  assert.equal(await page.evaluate(() => window.chatFixture.title()), 'Named research conversation');
  await page.reload();
  await page.getByRole('heading', { name: 'Named research conversation', exact: true }).waitFor();
  assert.match(await progress.innerText(), /Your message was received/);
  assert.equal(await progress.getByTestId('activity-freshness').count(), 0);
  assert.equal(await progress.getByRole('button', { name: 'Activity details' }).count(), 0);
  await page.locator('[data-message-type="user"]').getByText('You', { exact: true }).waitFor();
  const userBackground = await page
    .locator('[data-message-type="user"] p')
    .evaluate((el) => getComputedStyle(el.parentElement).backgroundColor);
  const rgb = (color) =>
    color
      .match(/[\d.]+/g)
      .slice(0, 3)
      .map(Number);
  const [red, green, blue] = rgb(userBackground);
  assert.ok(
    red === 234 && green === 230 && blue === 225,
    'User bubble uses the requested neutral #EAE6E1',
  );
  await page.getByRole('button', { name: 'Unread fixture', exact: true }).click();
  const unread = page.getByRole('button', { name: 'New messages', exact: true });
  await unread.waitFor();
  const unreadRgb = rgb(await unread.evaluate((el) => getComputedStyle(el).backgroundColor));
  assert.ok(
    unreadRgb[0] - unreadRgb[1] > 50,
    'New messages keeps its original saturated brand orange',
  );
  assert.ok(
    red + green + blue > unreadRgb[0] + unreadRgb[1] + unreadRgb[2],
    'User bubble is lighter than New messages',
  );
  await page.screenshot({ path: join(artifacts, 'neutral-user-desktop.png') });
  await unread.click();
  assert.equal(await page.getByText('Current state', { exact: true }).count(), 0);
  assert.equal(
    await page.getByText('Letta Code Bhavesh is thinking...', { exact: true }).count(),
    0,
  );
  const history = page.getByRole('button', { name: 'Load more messages', exact: true });
  assert.equal(
    await history.evaluate((el) => getComputedStyle(el.parentElement).position),
    'static',
  );
  await page.screenshot({ path: join(artifacts, 'thinking-desktop.png') });
  await stage('tools');
  await progress.getByText('Inspecting message and progress components', { exact: true }).waitFor();
  const activity = page.getByRole('button', { name: /Activity details/ });
  assert.equal(await activity.count(), 1, 'Live details are not duplicated outside the card');
  assert.equal(await progress.getByRole('button', { name: 'Activity details' }).count(), 1);
  assert.equal(await activity.getAttribute('aria-expanded'), 'false');
  await activity.click();
  assert.equal(await activity.getAttribute('aria-expanded'), 'true');
  await activity.click();
  await page.evaluate(() =>
    window.chatFixture.emit({
      type: 'tool_call',
      toolCallId: 'tool-fixture',
      toolName: 'exec_command',
      toolInput: { description: 'Checking progress labels', cmd: 'fixture — never executed' },
      clientRunId: 'input-fixture',
    }),
  );
  await progress.getByText('Checking progress labels', { exact: true }).waitFor();
  assert.equal(
    await activity.getAttribute('aria-expanded'),
    'false',
    'Live updates do not reopen details',
  );
  await page.screenshot({ path: join(artifacts, 'tools-desktop.png') });
  await stage('responding');
  await page
    .getByText(
      'Keep the conversation readable, with compact progress and optional activity details.',
      { exact: false },
    )
    .waitFor();
  assert.equal(await page.locator('[data-message-type="assistant"]').count(), 2);
  const font = await page
    .locator('.chat-prose')
    .first()
    .evaluate((el) => getComputedStyle(el).fontFamily);
  assert.match(font, /Jakarta|sans-serif/);
  assert.doesNotMatch(font, /Serif|Georgia/);
  await page.getByRole('button', { name: 'Draft fixture', exact: true }).click();
  await page.getByRole('button', { name: 'Queue message', exact: true }).waitFor();
  const before = await page.evaluate(() => window.chatFixture.calls.length);
  await page.getByText('Interrupt & update', { exact: true }).click();
  assert.equal(await page.evaluate(() => window.chatFixture.calls.length), before);
  await page.getByRole('button', { name: 'Confirm stop & update', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Confirm stop & update', exact: true }).click();
  await page.waitForFunction(() =>
    window.chatFixture.calls.some((event) => event.type === 'session.stopAndContinue'),
  );
  assert.equal(
    await page.evaluate(
      () =>
        window.chatFixture.calls.filter((event) => event.type === 'session.stopAndContinue').length,
    ),
    1,
  );
  await progress.getByText('Stopping — awaiting confirmation', { exact: true }).waitFor();
  await stage('responding');
  await page.screenshot({ path: join(artifacts, 'responding-desktop.png') });
  await stage('verifying');
  await progress.getByText('Verifying completion', { exact: true }).waitFor();
  await stage('approval');
  await progress.getByText('Your approval is needed', { exact: true }).waitFor();
  await stage('stopping');
  await progress.getByText('Stopping — awaiting confirmation', { exact: true }).waitFor();
  await stage('completed');
  await progress.getByText('Completed', { exact: true }).waitFor();
  assert.equal(
    await page.getByRole('button', { name: /Activity details/ }).count(),
    0,
    'Historical activity is hidden by default',
  );
  assert.equal(await page.locator('[data-message-type="assistant"]').count(), 2);
  assert.equal(await page.getByText(/components\.Here is/).count(), 0);
  // Stub the clipboard to verify the exact write without replacing the developer's clipboard.
  await page.evaluate(() => {
    window.copiedLinks = [];
    Object.defineProperty(navigator.clipboard, 'writeText', { value: async (text) => {
      if (window.rejectClipboard) throw Error('Clipboard unavailable');
      window.copiedLinks.push(text);
    } });
  });
  await stage('links');
  const release = page.getByRole('link', { name: 'Release notes', exact: true });
  const releaseUrl = 'https://example.test/releases?q=one&sort=asc#notes';
  assert.equal(await release.getAttribute('href'), releaseUrl);
  assert.equal(await release.getAttribute('target'), '_blank');
  const copyLink = page.getByRole('button', { name: 'Copy link address', exact: true });
  assert.equal(await copyLink.count(), 2);
  const pageCount = page.context().pages().length;
  await release.focus();
  await page.keyboard.press('Tab');
  assert.equal(await copyLink.first().evaluate((button) => document.activeElement === button), true);
  await page.keyboard.press('Enter');
  await copyLink.first().locator('..').getByRole('status').getByText('Copied', { exact: true }).waitFor();
  await copyLink.nth(1).click();
  assert.deepEqual(await page.evaluate(() => window.copiedLinks), [releaseUrl, 'https://example.test/guide']);
  assert.equal(page.context().pages().length, pageCount, 'Copying does not open a link');
  await page.evaluate(() => { window.rejectClipboard = true; });
  await copyLink.first().click();
  await copyLink.first().locator('..').getByRole('status').getByText('Could not copy link', { exact: true }).waitFor();
  await stage('bare-link');
  await page.getByRole('link', { name: 'https://example.test/plain', exact: true }).waitFor();
  assert.equal(await copyLink.count(), 1);
  await page.evaluate(() => window.chatFixture.stage('inline-images'));
  const inlineTool = page.getByRole('button', { name: 'Preview Tool result image 1', exact: true });
  await inlineTool.waitFor();
  await page.getByRole('button', { name: 'Preview Vera image 1', exact: true }).waitFor();
  await inlineTool.click();
  await page.getByRole('dialog', { name: 'Tool result image 1', exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await stage('content');
  const runtime = page.locator('[data-message-type="runtime-event"]');
  assert.equal(await runtime.count(), 0, 'Automated records are hidden by default');
  await page.getByRole('button', { name: /Show technical history/ }).click();
  await runtime.waitFor();
  assert.equal(
    await runtime
      .getByRole('button')
      .evaluate((el) => getComputedStyle(el.closest('section')).borderTopWidth),
    '0px',
    'Message content has no card border',
  );
  assert.ok(
    (await runtime.getByRole('button').boundingBox()).height <= 30,
    'Message disclosure is compact',
  );
  assert.equal(await runtime.locator('pre').count(), 0);
  await runtime.getByRole('button').click();
  assert.match(await runtime.locator('pre').innerText(), /technical fixture output/);
  await runtime.getByRole('button').click();
  await stage('content-json');
  await runtime.getByRole('button').click();
  assert.equal(
    await runtime.locator('pre').innerText(),
    '{"value":9007199254740993,"duplicate":1,"duplicate":2}',
    'Original content is not parsed/reformatted or truncated',
  );
  await stage('error');
  assert.equal(await page.getByTestId('turn-progress').count(), 0);
  assert.equal(await page.getByRole('alert').count(), 1);
  assert.ok((await page.locator('header').innerText()).includes('SDK_NETWORK_ERROR'));
  await stage('timeout');
  await page.getByRole('alert').getByText(/SDK_NATIVE_STARTUP_TIMEOUT/).waitFor();
  assert.ok((await page.locator('header').innerText()).includes('SDK_NATIVE_STARTUP_TIMEOUT'));
  assert.ok(!(await page.locator('body').innerText()).includes('PRIVATE_FIXTURE_KEY'));
  assert.equal(await page.getByText('Needs attention',{exact:true}).count(),0);
  assert.equal(await page.getByRole('alert').count(),1);
  await stage('tools');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Attachment fixture', exact: true }).click();
  await page.getByRole('button', { name: /Remove screenshot-with/ }).waitFor();
  await page.screenshot({ path: join(artifacts, 'tools-mobile.png') });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
    'No document horizontal overflow',
  );
  const headerBounds = await page.locator('header').evaluate((el) => {
    const title = el.querySelector('h2').getBoundingClientRect();
    const actions = el.querySelector('button').getBoundingClientRect();
    return { titleRight: title.right, actionsLeft: actions.left };
  });
  assert.ok(
    headerBounds.titleRight <= headerBounds.actionsLeft,
    'Mobile title does not overlap actions',
  );
  await page.setViewportSize({ width: 320, height: 760 });
  const overflow = await page.evaluate(() =>
    [...document.querySelectorAll('body *')]
      .filter((el) => el.getBoundingClientRect().right > innerWidth + 1)
      .slice(0, 12)
      .map((el) => ({
        tag: el.tagName,
        classes: el.className,
        right: Math.round(el.getBoundingClientRect().right),
      })),
  );
  if (overflow.length) console.log(JSON.stringify({ narrowOverflow: overflow }));
  await page.screenshot({ path: join(artifacts, 'tools-narrow.png') });
  await page.waitForFunction(() => {
    const el = document.querySelector('textarea');
    return el.scrollHeight <= el.clientHeight + 1 || getComputedStyle(el).overflowY === 'auto';
  });
  await page.screenshot({ path: join(artifacts, 'composer-narrow.png') });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
    'Narrow mobile has no horizontal overflow',
  );
  // Actual reducer/tool events, not a progress-only mock or live agent request.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => window.chatFixture.stage('parallel'));
  await progress.getByText('2 actions running', { exact: true }).waitFor();
  await progress.getByRole('list', { name: 'Running actions' }).getByText('Reading regression fixtures').waitFor();
  await page.screenshot({ path: join(artifacts, 'live-parallel-desktop.png') });
  await page.evaluate(() => window.chatFixture.emit({ type: 'tool_result',
    toolCallId: 'tool-fixture', toolName: 'exec_command', content: 'Synthetic return' }));
  await progress.getByRole('status').filter({ hasText: 'Reading regression fixtures' }).waitFor();
  assert.match(await progress.innerText(), /1 running/);
  await page.evaluate(() => window.chatFixture.stage('between-tools'));
  await progress.getByRole('status').getByText('Result received', { exact: true }).waitFor();
  assert.match(await progress.innerText(), /Result received\s+.*Inspecting/s);
  assert.doesNotMatch(await progress.innerText(), /Preparing a response|Response finished|More work may still be in progress/);
  await page.evaluate(() => window.chatFixture.stage('quiet'));
  await progress.getByText('Taking a little longer', { exact: true }).waitFor();
  // Background browser timers can be throttled under concurrent test/build load.
  const quietAge = /Last update (\d+)s ago/.exec(await progress.innerText());
  assert(quietAge && Number(quietAge[1]) >= 20 && Number(quietAge[1]) <= 45,
    'Quiet label must reflect the old receipt, not a newly invented update');
  await page.screenshot({ path: join(artifacts, 'live-quiet-desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.screenshot({ path: join(artifacts, 'live-quiet-mobile.png') });
  await page.evaluate(() => window.chatFixture.stage('headings'));
  const liveActivity = page.getByRole('button', { name: /Activity details/ });
  if (await liveActivity.getAttribute('aria-expanded') !== 'true') await liveActivity.click();
  await page.getByText('Reviewing tracked changes', { exact: true }).waitFor();
  await page.getByText('Running focused tests', { exact: true }).waitFor();
  await page.getByText('Checking asset references', { exact: true }).waitFor();
  assert.doesNotMatch(await progress.innerText(), /\*\*/);
  await page.screenshot({ path: join(artifacts, 'live-headings-mobile.png') });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(
    await progress
      .locator('[aria-hidden="true"]')
      .first()
      .evaluate((el) => getComputedStyle(el).animationName),
    'none',
    'Progress respects reduced motion',
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  console.log(
    JSON.stringify({
      verified: [
        'inline link copying by mouse and keyboard without navigation',
        'message boundaries and result reconciliation',
        'compact truthful progress',
        'approval/verification/stop states',
        'collapsed origin-aware runtime content',
        'non-floating history loader',
        'sans-serif messages',
        'explicit interruption disclosure',
        'desktop/mobile geometry',
      ],
      artifacts,
      liveRequests: unexpected.length,
    }),
  );
} finally {
  await browser?.close();
  await server?.close();
}
