import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
const { chromium } = await import(process.argv[2] || 'playwright');
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }),
    outside = [],
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (route) =>
    route.request().url().startsWith(origin)
      ? route.continue()
      : (outside.push(route.request().url()), route.abort()),
  );
  await page.goto(origin + '/test/agent-navigation.fixture.html');
  const choose = (name) => page.getByRole('button', { name: 'Select agent ' + name, exact: true }),
    chat = page.getByLabel('Chat draft', { exact: true });
  await choose('AndrOptimus Prime').waitFor();
  await choose('AndrOptimus Prime').locator('img').waitFor();
  assert.equal(await choose('Shelly').locator('img').count(), 0);
  await page.getByRole('button', { name: /Load more conversations/ }).waitFor();
  await page.waitForFunction(() => document.querySelectorAll('.agentRailItem').length === 10);
  assert.equal(await page.locator('.agentRailItem').count(), 10);
  assert.equal(await page.locator('.agentChatList [role="button"]').count(), 10);
  await mkdir('test-results/agent-navigation', { recursive: true });
  await page.screenshot({ path: 'test-results/agent-navigation/default-ten.png', fullPage: true });
  await page.getByRole('button', { name: 'Load more agents', exact: true }).click();
  assert.equal(await page.locator('.agentRailItem').count(), 20);
  await page.getByRole('button', { name: 'Load more agents', exact: true }).click();
  assert.equal(await page.locator('.agentRailItem').count(), 25);
  assert.equal(await page.locator('.agentChatList [role="button"]').count(), 10);
  await page.getByRole('button', { name: /Load more conversations/ }).click();
  assert.equal(await page.locator('.agentChatList [role="button"]').count(), 20);
  let pages = 0;
  while (await page.getByRole('button', { name: /Load more conversations/ }).count()) {
    assert(++pages <= 12);
    await page.getByRole('button', { name: /Load more conversations/ }).click();
  }
  await page.getByText('Research conversation 119', { exact: true }).waitFor();
  const target = page.getByRole('button', { name: /Research conversation 119/ });
  await target.hover();
  assert.equal(await target.getByRole('button', { name: 'Rename conversation' }).count(), 0, 'Unmanaged chats can be pinned but not renamed');
  await target.getByRole('button', { name: 'Pin conversation', exact: true }).click();
  assert.equal(await page.evaluate(() => window.navigationFixture.snapshot().active), 'chat-running');
  await target.getByRole('img', { name: 'Pinned' }).waitFor();
  await page.reload();
  await target.getByRole('img', { name: 'Pinned' }).waitFor();
  assert.equal(await page.locator('.agentChatList [role="button"]').first().getByText('Research conversation 119').count(), 1);
  await target.getByRole('button', { name: 'Unpin conversation', exact: true }).press('Space');
  assert.equal(await target.count(), 0);
  const chatSearch = page.getByLabel('Search conversations', { exact: true });
  // Search by ID so the row stays visible when its title changes.
  await chatSearch.fill('chat-running');
  const managed = page.getByRole('button', { name: /Active research/ });
  await managed.hover();
  const rename = managed.getByRole('button', { name: 'Rename conversation', exact: true });
  await rename.click();
  const title = page.getByRole('textbox', { name: 'Conversation title' });
  await title.fill('Draft rename');
  await title.press('Escape');
  assert.equal(await managed.getByText('Active research', { exact: true }).count(), 1);
  await rename.press('Enter');
  await title.fill('Renamed research');
  await title.press('Enter');
  const renamed = page.getByRole('button', { name: /Renamed research/ });
  await renamed.getByText('Renamed research', { exact: true }).waitFor();
  await renamed.getByRole('button', { name: 'Conversation menu', exact: true }).press('Enter');
  await page.getByRole('menuitem', { name: 'Resume in Vera' }).waitFor();
  assert.equal(await page.getByRole('menuitem', { name: 'Delete conversation' }).count(), 1);
  assert.equal(await page.getByRole('menuitem', { name: /Rename|Pin conversation/ }).count(), 0);
  await page.keyboard.press('Escape');
  await renamed.getByRole('button', { name: 'Rename conversation', exact: true }).press('Enter');
  await title.fill('Active research');
  await title.press('Enter');
  await managed.getByText('Active research', { exact: true }).waitFor();
  await chatSearch.clear();
  assert.equal(await page.getByRole('combobox', { name: 'Agent list', exact: true }).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Memory', exact: true }).count(), 0);
  assert.equal(await page.locator('.agentListFilter').count(), 0);
  const actions = await page.locator('.agentActions button').allTextContents();
  assert.deepEqual(
    actions.map((s) => s.trim()),
    ['Dashboards', 'Schedules', 'Remote Access', 'New chat'],
  );
  await chat.fill('Draft on active research');
  await choose('Shelly').click();
  assert.equal(
    await page.locator('.agentRailItem').first().getAttribute('aria-label'),
    'Select agent Shelly',
  );
  assert.equal(await chat.inputValue(), '');
  await chat.fill('Shelly new-chat draft');
  await choose('AndrOptimus Prime').click();
  await chat.fill('Andr new-chat draft');
  await page.getByLabel('Search conversations', { exact: true }).fill('Active research');
  await page.getByRole('button', { name: /Active research/ }).click();
  assert.equal(await chat.inputValue(), 'Draft on active research');
  assert.equal(await page.evaluate(() => window.navigationFixture.snapshot().running), 'running');
  await choose('Shelly').click();
  assert.equal(await chat.inputValue(), 'Shelly new-chat draft');
  await page.getByRole('button', { name: 'New chat', exact: true }).click();
  assert.equal(await page.evaluate(() => window.navigationFixture.snapshot().modelCalls), 0);
  assert((await page.evaluate(() => window.navigationFixture.calls)).includes('new-chat:agent-b'));
  for (const view of ['Schedules', 'Remote Access']) {
    await page.getByRole('button', { name: view, exact: true }).click();
    await page.getByRole('heading', { name: view, exact: true }).waitFor();
  }
  await page.evaluate(() => window.navigationFixture.holdNextA());
  await choose('AndrOptimus Prime').click();
  await page.waitForTimeout(50);
  await choose('Shelly').click();
  await page.getByText('Shelly fixture chat', { exact: true }).waitFor();
  await page.evaluate(() => window.navigationFixture.releaseA());
  await page.waitForTimeout(50);
  assert.equal(await page.getByText('Research conversation 119', { exact: true }).count(), 0);
  await mkdir('test-results/agent-navigation', { recursive: true });
  await page.screenshot({ path: 'test-results/agent-navigation/wide.png', fullPage: true });
  await page.setViewportSize({ width: 900, height: 750 });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    false,
  );
  assert.equal(
    await page.locator('.agentRail').evaluate((el) => getComputedStyle(el).overflowX),
    'visible',
  );
  await page.screenshot({ path: 'test-results/agent-navigation/narrow.png', fullPage: true });
  await page.evaluate(() => window.navigationFixture.holdNextA());
  await choose('AndrOptimus Prime').click();
  await page.waitForTimeout(50);
  await page.getByRole('button', { name: 'Switch fixture workspace' }).click();
  await page.getByRole('button', { name: 'Select agent Other workspace agent' }).waitFor();
  await page.evaluate(() => window.navigationFixture.releaseA());
  await page.waitForTimeout(50);
  assert.equal(await choose('AndrOptimus Prime').count(), 0);
  assert.equal(await page.getByText('Research conversation 119', { exact: true }).count(), 0);
  assert.equal(await chat.inputValue(), '');
  const calls = await page.evaluate(() => window.navigationFixture.calls);
  assert.equal(
    calls.some((v) => v.startsWith('FORBIDDEN:')),
    false,
  );
  assert.equal(calls.some((value) => value.startsWith('list-favourites:') || value.startsWith('memory:')), false);
  assert.equal(calls.includes('ipc:session.stop'), false);
  assert.equal(calls.includes('ipc:session.start'), false);
  assert.deepEqual(outside, []);
  assert.deepEqual(errors, []);
  await page.goto(origin + '/test/agent-navigation.fixture.html');
  const favorites = page.getByRole('button', { name: 'Favorite agents', exact: true });
  const star = (name) => page.getByRole('button', { name: 'Favorite ' + name, exact: true });
  const railItems = page.locator('.agentRailItem');
  const firstAgent = () => railItems.first().getAttribute('aria-label');
  const shellyBadge = choose('Shelly').locator('.agentRailFavoriteBadge');
  assert.equal(await favorites.count(), 0);
  await page.getByRole('button', { name: 'Load more agents' }).click();
  assert.equal(await railItems.count(), 20);
  await choose('Shelly').click();
  await chat.fill('Keep my draft while I change favorites');
  await star('Shelly').press('Space');
  assert.equal(await star('Shelly').getAttribute('aria-pressed'), 'true');
  assert.equal(await choose('Shelly').getAttribute('aria-pressed'), 'true');
  await shellyBadge.waitFor();
  assert.equal(await choose('Shelly').getAttribute('aria-description'), 'Favorite agent');
  assert.equal(await railItems.count(), 20, 'Starring preserves the loaded page and other agents');
  assert.equal(await chat.inputValue(), 'Keep my draft while I change favorites');
  await choose('AndrOptimus Prime').click();
  assert.equal(await firstAgent(), 'Select agent Shelly', 'Favorites stay ahead of the more recently selected agent');
  assert.equal(await choose('AndrOptimus Prime').getAttribute('aria-pressed'), 'true');
  await page.screenshot({ path: 'test-results/agent-navigation/favorites.png', fullPage: true });
  await page.getByRole('button', { name: 'Find agents', exact: true }).click();
  await page.getByLabel('Search agents', { exact: true }).fill('Andr');
  await choose('AndrOptimus Prime').waitFor();
  assert.equal(await choose('Shelly').count(), 0, 'Favorites still respect search');
  await page.getByLabel('Search agents', { exact: true }).fill('Shelly');
  await shellyBadge.waitFor();
  await page.reload();
  await shellyBadge.waitFor();
  assert.equal(await firstAgent(), 'Select agent Shelly');
  assert.equal(await railItems.count(), 10);
  await choose('Shelly').click();
  await star('Shelly').click();
  await shellyBadge.waitFor({ state: 'detached' });
  assert.equal(await star('Shelly').getAttribute('aria-pressed'), 'false');
  await choose('AndrOptimus Prime').click();
  assert.equal(await firstAgent(), 'Select agent AndrOptimus Prime', 'Removal restores recency order');
  await choose('Shelly').click();
  await star('Shelly').click();
  await shellyBadge.waitFor();
  await page.getByRole('button', { name: 'Switch fixture workspace' }).click();
  await choose('Other workspace agent').waitFor();
  assert.equal(await page.locator('.agentRailFavoriteBadge').count(), 0);
  assert.equal(await choose('Shelly').count(), 0);
  assert.equal(await page.evaluate(() => window.navigationFixture.calls.some(v => v.startsWith('list-favourites:'))), false);
  await page.goto(origin + '/test/agent-navigation.fixture.html?failure');
  await page.getByRole('alert').filter({ hasText: 'Could not load agents.' }).waitFor();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await choose('Shelly').waitFor();
  await page.goto(origin + '/test/agent-navigation.fixture.html?chat-failure');
  await page.getByRole('alert').filter({ hasText: 'Could not load all conversations.' }).waitFor();
  assert.equal(await page.getByRole('button', { name: /Active research/ }).count(), 1);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await page.getByLabel('Search conversations', { exact: true }).fill('Research conversation 119');
  await page.getByText('Research conversation 119', { exact: true }).waitFor();
  assert.equal(await page.locator('.agentChatList [role="button"]').count(), 1);
  await page.goto(origin + '/test/agent-navigation.fixture.html?empty');
  await page.getByText('No agents available.', { exact: true }).waitFor();
  assert.equal(await page.locator('.agentRailItem').count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Memory', exact: true }).count(), 0);
  assert.equal(
    await page.evaluate(() =>
      window.navigationFixture.calls.some(
        (v) => v.startsWith('FORBIDDEN:') || v === 'ipc:session.start',
      ),
    ),
    false,
  );
  assert.deepEqual(outside, []);
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      fixtureOnly: true,
      verified: [
        'flat action order',
        'agents without sessions',
        'all remote chats past four/100',
        'direct hover and keyboard actions for pinning, unpinning, and renaming conversations',
        'selected-agent new chat without premature creation',
        'conversation/new-agent draft restoration',
        'background work retained',
        'Memory shortcut and agent-list dropdown absent',
        'one list with starred favorites first and remaining agents in recency order, without upstream favorites queries',
        'keyboard starring, search, reload persistence, removal, and workspace isolation',
        'direct feature actions',
        'stale agent response discarded',
        'workspace isolation',
        'narrow layout',
        'no live external/model calls',
      ],
    }),
  );
} finally {
  await browser?.close();
  await server.close();
}
