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
const artifacts = await mkdtemp(join(tmpdir(), 'cowork-worker-ui-'));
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
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => {
    if (new URL(route.request().url()).origin !== origin) {
      external.push('blocked external request');
      return route.abort();
    }
    return route.continue();
  });
  await page.goto(origin + '/test/fixtures/worker-activity.html');
  await page.getByTestId('parent-state').waitFor();
  const base = {
    version: 1,
    workerId: 'subagent-fixture-1',
    agentId: 'agent-A',
    conversationId: 'conv-A',
    parentToolCallId: 'call-A',
    clientRunId: 'client-A',
    seq: 1,
    at: Date.now() - 30000,
    kind: 'state',
    state: 'running',
  };
  const emit = (value) => page.evaluate((event) => window.workerFixture.emit(event), value);
  await emit(base);
  await page.getByText(/No new Codex tool\/status event/).waitFor();
  await emit({
    ...base,
    seq: 2,
    at: Date.now(),
    kind: 'tool_start',
    action: 'command',
    actionId: 'item-1',
    command: 'PRIVATE_TOKEN',
    reasoning: 'PRIVATE_THOUGHT',
  });
  await page.getByRole('status').filter({ hasText: 'Command in progress' }).waitFor();
  assert(!(await page.locator('body').innerText()).includes('PRIVATE_'));
  await emit({
    ...base,
    workerId: 'subagent-fixture-2',
    parentToolCallId: 'call-B',
    seq: 3,
    at: Date.now(),
    kind: 'tool_start',
    action: 'files',
    actionId: 'item-2',
  });
  assert.equal(await page.getByTestId('worker-activity').count(), 2);
  await page.screenshot({ path: join(artifacts, 'worker-desktop.png'), fullPage: true });
  await page.getByRole('button', { name: 'Chat B', exact: true }).click();
  assert.equal(await page.getByTestId('worker-activity').count(), 0);
  await emit({
    ...base,
    seq: 4,
    at: Date.now(),
    kind: 'tool_result',
    actionId: 'item-1',
    action: 'command',
    isError: false,
    output: 'PRIVATE_TOKEN',
  });
  assert.equal(
    await page.getByTestId('worker-activity').count(),
    0,
    'Background task cannot paint another chat',
  );
  await page.getByRole('button', { name: 'Chat A', exact: true }).click();
  await page.getByText('Command — result received').waitFor();
  assert.equal(
    await page.evaluate(() => window.workerFixture.parent('conv-A')),
    'completed',
    'Worker activity does not reopen the parent turn',
  );
  await emit({ ...base, seq: 5, at: Date.now(), kind: 'channel_closed' });
  await page.getByRole('status').filter({ hasText: 'task status unverified' }).waitFor();
  await emit({ ...base, seq: 6, at: Date.now(), state: 'completed' });
  assert.equal(
    await page.getByRole('status').filter({ hasText: 'Task completed' }).count(),
    0,
    'Closed activity stream cannot invent a final outcome',
  );
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.screenshot({ path: join(artifacts, 'worker-mobile.png'), fullPage: true });
  await emit({
    ...base,
    workerId: 'subagent-fixture-2',
    parentToolCallId: 'call-B',
    seq: 7,
    at: Date.now(),
    state: 'completed',
  });
  assert.equal(
    await page.getByTestId('worker-activity').count(),
    1,
    'Only the successfully finished card disappears',
  );
  await page.getByRole('status').filter({ hasText: 'task status unverified' }).waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log(
    JSON.stringify({
      verified: [
        'live action/result rendering',
        'parallel workers',
        'background completion isolation',
        'chat switching',
        'private-payload exclusion',
        'honest silence',
        'channel-loss uncertainty',
        'desktop/mobile layout',
      ],
      artifacts,
      liveModelCalls: 0,
    }),
  );
} finally {
  await browser?.close();
  await server?.close();
}
