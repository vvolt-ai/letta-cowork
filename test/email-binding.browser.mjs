import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { chromium } from 'playwright';

const artifacts = await mkdtemp(join(tmpdir(), 'cowork-email-binding-'));
let server, browser;
const errors = [],
  unexpected = [];
const found = (id) => ({
  status: 'found',
  binding: { agentId: `agent-${id}`, conversationId: `conv-${id}` },
});
try {
  server = await createServer({
    root: join(dirname(fileURLToPath(import.meta.url)), '..'),
    configFile: false,
    envDir: false,
    cacheDir: join(artifacts, 'cache'),
    plugins: [
      {
        name: 'fake-zoho-navigation',
        enforce: 'pre',
        load(id) {
          if (id.endsWith('/ZohoMailEmbed.tsx'))
            return `import React from 'react';export function ZohoMailEmbed({onMailIdChange}){return <div>{['A','B'].map(id=><button key={id} onClick={()=>onMailIdChange({kind:'message',rawId:id,messageId:id,url:'fixture:'+id})}>Open email {id}</button>)}</div>}`;
        },
      },
      react(),
      tailwind(),
    ],
    server: { host: '127.0.0.1', port: 0 },
  });
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (route) => {
    if (new URL(route.request().url()).origin !== origin) {
      unexpected.push(route.request().url());
      return route.abort();
    }
    return route.continue();
  });
  const reset = () => page.goto(origin + '/test/fixtures/email-binding.html');
  const select = (id) =>
    page.getByRole('button', { name: `Open email ${id}`, exact: true }).click();
  const count = (n) => page.waitForFunction((n) => window.emailTest?.pending.length === n, n);
  const resolve = (index, result) =>
    page.evaluate(({ index, result }) => window.emailTest.resolve(index, result), {
      index,
      result,
    });
  const view = page.getByRole('button', { name: 'View Conversation', exact: true });
  const enabled = () =>
    page.waitForFunction(() =>
      [...document.querySelectorAll('button')].some(
        (b) => b.textContent.trim() === 'View Conversation' && !b.disabled,
      ),
    );
  await reset();
  await select('A');
  await count(1);
  assert.equal(await view.isDisabled(), true);
  await resolve(0, found('original'));
  await enabled();
  await view.click();
  await count(2);
  assert.equal(await page.evaluate(() => window.emailTest.pending[1].verify), true);
  await resolve(1, found('original'));
  await page.waitForFunction(() => window.emailTest.snapshot().active === 'conv-original');
  let snapshot = await page.evaluate(() => window.emailTest.snapshot());
  assert.equal(snapshot.sessions['conv-original'].agentId, 'agent-original');
  assert.ok(
    snapshot.events.length > 0 && snapshot.events.every((e) => e.type === 'session.history'),
  );
  await page.evaluate(() => window.emailTest.injectRuntime());
  await page.getByText('Please explain this email.', { exact: true }).waitFor();
  assert.equal(await page.getByText(/Vera execution budget for this request only/).count(), 0);
  await page.getByRole('button', { name: /Show technical history/ }).click();
  await page
    .getByText(/Vera execution budget for this request only/)
    .first()
    .waitFor();
  await page.getByRole('button', { name: /Hide technical history/ }).click();
  assert.equal(await page.getByText(/Vera execution budget for this request only/).count(), 0);
  await page.screenshot({ path: join(artifacts, 'verified-existing-conversation.png') });

  await reset();
  await select('A');
  await count(1);
  await select('B');
  await count(2);
  await resolve(1, found('B'));
  await enabled();
  await resolve(0, found('A'));
  await view.click();
  await count(3);
  assert.equal(await page.evaluate(() => window.emailTest.pending[2].messageId), 'B');
  await resolve(2, found('B'));
  await page.waitForFunction(() => window.emailTest.snapshot().active === 'conv-B');

  await reset();
  await select('A');
  await count(1);
  await resolve(0, found('A'));
  await enabled();
  await page.getByTitle('Refresh emails').click();
  await count(2);
  assert.equal(await view.isDisabled(), true);
  await resolve(1, { status: 'missing' });
  await page.getByText(/No saved conversation binding/).waitFor();
  assert.equal(await view.isDisabled(), true); // stale bulk row deliberately exists

  await page.getByTitle('Refresh emails').click();
  await count(3);
  await resolve(2, { status: 'error', message: 'Fixture permission failure' });
  await page.getByText('Fixture permission failure', { exact: false }).first().waitFor();
  assert.equal(
    await page.getByRole('button', { name: 'Send to Agent', exact: true }).isDisabled(),
    true,
  );
  assert.equal(await page.getByText(/No saved conversation binding/).count(), 0);

  await reset();
  await select('A');
  await count(1);
  await page.getByRole('button', { name: 'Close inbox' }).click();
  await page.getByRole('button', { name: 'Reopen fixture' }).click();
  await select('A');
  await count(2);
  await resolve(0, found('old'));
  assert.equal(await view.isDisabled(), true);
  await resolve(1, found('new'));
  await enabled();
  await view.click();
  await count(3);
  await resolve(2, found('changed'));
  await page.getByText(/binding changed/).waitFor();
  assert.equal((await page.evaluate(() => window.emailTest.snapshot())).active, null);
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  console.log(
    JSON.stringify({
      verified: [
        'exact lookup',
        'original pair and history only',
        'selection race',
        'refresh invalidation',
        'stale bulk ignored',
        'lookup error not absence',
        'close/reopen race',
        'changed binding blocked',
      ],
      artifacts,
      liveRequests: 0,
    }),
  );
} finally {
  await browser?.close();
  await server?.close();
}
