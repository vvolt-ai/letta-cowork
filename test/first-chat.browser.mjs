import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const server = await createServer({
  root, configFile: false, envDir: false,
  cacheDir: await mkdtemp(join(tmpdir(), 'cowork-first-chat-')),
  plugins: [react(), tailwind()],
  resolve: { alias: { '@': join(root, 'src') } },
  server: { host: '127.0.0.1', port: 0 },
});
let browser;
try {
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const html = await server.transformIndexHtml('/', '<!doctype html><html><head></head><body><div id="root"></div><script type="module" src="/src/ui/main.tsx"></script></body></html>');
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const configured of [true, false]) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = route.request().url();
      if (url === `${origin}/`) return route.fulfill({ contentType: 'text/html', body: html });
      return url.startsWith(`${origin}/`) ? route.continue() : route.abort();
    });
    await page.addInitScript(({ configured }) => {
      const agent = { id: 'agent-fixture', name: 'Fixture agent' };
      let receive;
      const events = [];
      const emit = event => receive?.(event);
      window.firstChat = { events, emit };
      window.electron = {
        apiIsAuthenticated: async () => true,
        apiGetCurrentUser: async () => ({ id: 'fixture-user', email: 'fixture@example.invalid', organizationId: 'fixture-org', role: 'member' }),
        isAdmin: async () => false,
        isVeraAuthenticated: async () => configured,
        getLettaEnv: async () => ({ LETTA_BASE_URL: '', LETTA_API_KEY: '', LETTA_AGENT_ID: '' }),
        updateLettaEnv: async () => undefined,
        listLettaAgents: async () => [agent],
        listLettaConversations: async () => [],
        listLettaModels: async () => [],
        getLettaAgent: async () => agent,
        recoverPendingApprovals: async () => [],
        checkAlreadyConnected: async () => false,
        onServerEvent: listener => { receive = listener; return () => { receive = undefined; }; },
        sendClientEvent: event => {
          events.push(event);
          if (event.type === 'session.list') queueMicrotask(() => emit({ type: 'session.list', payload: { sessions: [] } }));
        },
      };
    }, { configured });
    await page.goto(`${origin}/`);
    const dialogs = page.getByRole('dialog');
    if (!configured) {
      await page.getByRole('dialog', { name: 'Vera Environment' }).waitFor();
      assert.equal(await dialogs.count(), 1);
    } else {
      const input = page.getByRole('textbox', { name: 'Message', exact: true });
      const send = page.getByRole('button', { name: 'Send prompt', exact: true });
      await input.waitFor();
      await page.getByText('Start a conversation', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Select agent Fixture agent', exact: true }).click();
      await page.getByText("Hi, I'm Fixture agent", { exact: true }).waitFor();
      const sent = () => page.evaluate(() => window.firstChat.events.filter(event => event.type === 'session.start'));
      assert.equal((await sent()).length, 0);
      assert.equal(await dialogs.count(), 0);
      await input.fill('Keep my first draft');
      await send.click();
      await page.waitForFunction(() => window.firstChat.events.some(event => event.type === 'session.start'));
      const [start] = await sent();
      assert.equal(start.payload.agentId, 'agent-fixture');
      await page.evaluate(({ clientRequestId }) => {
        window.firstChat.emit({ type: 'runner.error', payload: { message: 'HTTP 403 forbidden' } });
        window.firstChat.emit({ type: 'session.sendProgress', payload: { clientRequestId, phase: 'failed' } });
      }, start.payload);
      await page.getByText('Message was not accepted. Your draft was kept.', { exact: true }).first().waitFor();
      assert.equal(await input.inputValue(), 'Keep my first draft');
      assert.equal(await dialogs.count(), 0);
      assert.equal((await sent()).length, 1);

      await page.evaluate(() => window.firstChat.emit({ type: 'session.list', payload: { sessions: [{ id: 'conv-fixture', agentId: 'agent-fixture', status: 'idle', title: 'Fixture conversation' }] } }));
      await page.getByRole('heading', { name: 'Fixture conversation' }).waitFor();
      await page.evaluate(() => window.firstChat.emit({ type: 'session.deleted', payload: { sessionId: 'conv-fixture' } }));
      await page.getByRole('heading', { name: 'New chat' }).waitFor();
      assert.equal(await input.inputValue(), 'Keep my first draft');
      assert.equal(await dialogs.count(), 0);
      assert.equal((await sent()).length, 1);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('First chat, missing setup, failed draft and last-conversation deletion passed (mocked IPC).');
} finally {
  await browser?.close();
  await server.close();
}
