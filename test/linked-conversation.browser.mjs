import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const origin = 'http://127.0.0.1:5196';
const server = await createServer({ server: { host: '127.0.0.1', port: 5196, strictPort: true } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
  await page.goto(`${origin}/test/linked-conversation.fixture.html`);
  await page.getByText('Saved response').waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.equal(await page.evaluate(() => window.linkFixture.events.map(event => event.type).join()), 'session.history');
  await page.evaluate(() => window.linkFixture.listRefresh());
  const composer = page.getByRole('textbox', { name: 'Message', exact: true });
  await composer.fill('Follow up in the existing conversation');
  await composer.press('Enter');
  await page.waitForFunction(() => window.linkFixture.events.some(event => event.type === 'session.continue'));
  const event = await page.evaluate(() => window.linkFixture.events.find(event => event.type === 'session.continue'));
  assert.equal(event.payload.sessionId, 'conv-fixture');
  assert.equal(event.payload.agentId, 'agent-fixture');
  assert.equal(event.payload.lettaConnectionId, 'default');
  assert.equal(await page.evaluate(() => window.linkFixture.events.some(event => event.type === 'session.start')), false);
  assert.equal(await page.evaluate(() => window.linkFixture.reads[0].connectionId), undefined);
  await page.evaluate(() => window.linkFixture.deliver(2, 'default'));
  await page.waitForFunction(() => window.linkFixture.reads.length === 2);
  await page.evaluate(() => window.linkFixture.deliver(3, 'wrong'));
  await page.getByRole('alert').getByText(/Could not open this conversation/).waitFor();
  assert.equal(await page.evaluate(() => window.linkFixture.reads.length), 3);
  assert.equal(await page.getByText('Saved response').count(), 1);
  assert.deepEqual(errors, []);
  console.log('Verified direct open with no picker, the standard session.continue, and no alternate lookup on failure (mock IPC).');
} finally {
  await browser?.close();
  await server.close();
}
