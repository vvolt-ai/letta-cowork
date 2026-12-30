// Only the real form + synthetic in-memory callbacks. No connector/API mutation.
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { chromium } from 'playwright';

const artifacts = await mkdtemp(join(tmpdir(), 'cowork-mcp-form-'));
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
  const payloads = () => page.evaluate(() => window.mcpFixture.payloads);
  const save = () => page.getByRole('button', { name: 'Save MCP', exact: true });
  const dialog = () => page.getByRole('dialog');
  const open = async (edit = false) => {
    await page
      .getByRole('button', { name: edit ? 'Edit fixture' : 'New MCP', exact: true })
      .click();
    await dialog().waitFor();
  };
  const fillRequired = async () => {
    await page.getByLabel('Name', { exact: true }).fill('Fixture MCP');
    await page.getByLabel('URL', { exact: true }).fill('https://example.invalid/mcp');
  };
  await page.goto(origin + '/test/fixtures/mcp-settings.html');
  const local = page.getByRole('region', { name: 'Local MCP' });
  await local.getByRole('button', { name: 'Add Local MCP' }).click();
  await local.getByLabel('Paste one stdio MCP configuration').fill(JSON.stringify({ mcpServers: {
    fixture: { command: 'fixture-cli', args: ['original'] },
  } }));
  await local.getByRole('button', { name: 'Review config' }).click();
  const localSaves = () => page.evaluate(() => window.mcpFixture.localSaves);
  assert.deepEqual(await localSaves(), []);
  await local.getByLabel('Arguments (JSON array)').fill('["reviewed"]');
  await local.getByRole('button', { name: 'Save Local MCP' }).click();
  await local.getByText('Disabled', { exact: true }).waitFor();
  assert.deepEqual((await localSaves())[0], { name: 'fixture', command: 'fixture-cli', args: ['reviewed'], enabled: false });
  await local.getByRole('button', { name: 'Enable', exact: true }).click();
  await local.getByText('Enabled', { exact: true }).waitFor();
  assert.equal((await localSaves())[1].enabled, true);
  const removeLocal = local.getByRole('button', { name: 'Remove fixture' });
  await removeLocal.click();
  await page.waitForFunction(() => window.mcpFixture.localRemovals.length === 1);
  assert.equal(await removeLocal.isVisible(), true);
  await page.evaluate(() => { window.mcpFixture.confirmLocalRemoval = true; });
  await removeLocal.click();
  await removeLocal.waitFor({ state: 'detached' });
  assert.deepEqual(await page.evaluate(() => window.mcpFixture.localRemovals), ['fixture', 'fixture']);
  await open();
  assert.equal(await page.getByLabel('Share with workspace').isChecked(), true);
  assert.equal(await page.getByLabel('Enabled', { exact: true }).isChecked(), true);
  await page.screenshot({ path: join(artifacts, 'desktop-create.png') });
  await save().click();
  assert.match(await page.getByRole('alert').innerText(), /name is required/);
  assert.equal((await payloads()).length, 0);
  await page.getByLabel('Paste MCP JSON config').fill(
    JSON.stringify({
      mcpServers: {
        imported: {
          url: 'https://pasted.invalid/mcp',
          headers: { 'X-API-Key': 'fixture-key' },
          env: { FIXTURE: 'value' },
        },
      },
    }),
  );
  await page.getByRole('button', { name: 'Parse pasted config' }).click();
  assert.equal(await page.getByLabel('Authentication', { exact: true }).inputValue(), 'static');
  await page.getByLabel('URL', { exact: true }).fill('https://manual.invalid/mcp');
  await save().click();
  await dialog().waitFor({ state: 'hidden' });
  assert.equal((await payloads())[0].url, 'https://manual.invalid/mcp');
  assert.equal((await payloads())[0].auth.authToken, 'fixture-key');

  await open(true);
  assert.equal(await page.getByLabel('Share with workspace').isChecked(), false);
  assert.equal(await page.getByLabel('Enabled', { exact: true }).isChecked(), false);
  for (const label of ['Auth token', 'Custom headers JSON', 'Env JSON'])
    assert.equal(await page.getByLabel(label, { exact: true }).inputValue(), '');
  await page.getByLabel('Agent description').fill('Updated description');
  await page.getByRole('button', { name: 'Update MCP', exact: true }).click();
  await dialog().waitFor({ state: 'hidden' });
  const edited = (await payloads())[1];
  assert.equal(edited.description, 'Updated description');
  assert.equal(edited.shareOrgWide, false);
  assert.deepEqual(edited.auth, { authHeaderName: 'Authorization' });

  await open();
  await fillRequired();
  await page.getByLabel('Authentication', { exact: true }).selectOption('oauth');
  await page.getByLabel('Transport', { exact: true }).selectOption('sse');
  await save().click();
  assert.match(await page.getByRole('alert').innerText(), /require HTTP/);
  await page.getByLabel('Transport', { exact: true }).selectOption('http');
  await page.getByLabel('Scopes override').fill('openid profile openid');
  await page.getByLabel('Pre-registered client ID').fill('fixture-client');
  await page.getByLabel('Client secret', { exact: true }).fill('fixture-secret');
  await save().click();
  await dialog().waitFor({ state: 'hidden' });
  assert.deepEqual((await payloads())[2].oauthScopes, ['openid', 'profile']);

  await open();
  await fillRequired();
  await page.evaluate(() => {
    window.mcpFixture.mode = 'pending';
  });
  await save().click();
  await page.waitForFunction(() => window.mcpFixture.resolve);
  assert.equal(await page.getByLabel('Name', { exact: true }).isDisabled(), true);
  assert.equal(await page.getByRole('button', { name: 'Close MCP form' }).isDisabled(), true);
  await page.keyboard.press('Escape');
  assert.equal(await dialog().count(), 1);
  await page.evaluate(() => {
    window.mcpFixture.mode = 'ok';
    window.mcpFixture.resolve();
  });
  await dialog().waitFor({ state: 'hidden' });

  await open();
  await fillRequired();
  await page.evaluate(() => {
    window.mcpFixture.mode = 'throw';
  });
  await save().click();
  await page.getByRole('alert').waitFor();
  assert.match(await page.getByRole('alert').innerText(), /Unable to confirm/);
  assert.ok(!(await page.locator('body').innerText()).includes('PRIVATE_TRANSPORT_BODY'));
  assert.equal(await page.getByLabel('Name', { exact: true }).inputValue(), 'Fixture MCP');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();

  // A late result cannot close a newly selected editor.
  await page.evaluate(() => {
    window.mcpFixture.mode = 'pending';
  });
  await open();
  await fillRequired();
  await save().click();
  await page.waitForFunction(() => window.mcpFixture.resolve);
  await page.evaluate(() => {
    window.mcpFixture.open(true);
  });
  await page.getByRole('heading', { name: 'Edit MCP server' }).waitFor();
  await page.evaluate(() => {
    window.mcpFixture.mode = 'ok';
    window.mcpFixture.resolve();
  });
  await page.waitForFunction(() => !document.querySelector('fieldset').disabled);
  assert.equal(await page.getByLabel('Name', { exact: true }).inputValue(), 'Existing MCP');
  await page.keyboard.press('Escape');
  await dialog().waitFor({ state: 'hidden' });

  await page.setViewportSize({ width: 390, height: 844 });
  await open();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const box = await dialog().boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 391);
  await page.screenshot({ path: join(artifacts, 'mobile-create.png') });
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  console.log(
    JSON.stringify({
      verified: [
        'create/edit fields and sharing defaults',
        'local stdio import stays disabled until a separate enable request',
        'local removal preserves a cancelled entry and removes the confirmed entry',
        'explicit parse and manual overrides',
        'blank secret preservation',
        'OAuth HTTP/scopes',
        'pending dismissal guard',
        'uncertain save retains draft without retry',
        'late results cannot close another editor',
        'mobile geometry',
      ],
      artifacts,
      saves: (await payloads()).length,
      liveRequests: 0,
    }),
  );
} finally {
  await browser?.close();
  await server?.close();
}
