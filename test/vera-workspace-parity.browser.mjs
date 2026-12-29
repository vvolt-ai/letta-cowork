import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: {width: 1200, height: 800}, colorScheme: 'light', reducedMotion: 'reduce' });
  const screenshots = await mkdtemp(join(tmpdir(), 'cowork-vera-theme-'));
  page.setDefaultTimeout(6000);
  const errors = [], outside = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    outside.push(new URL(route.request().url()).origin); return route.abort();
  });
  const fixture = origin + '/test/fixtures/vera-workspace.html';
  const button = name => page.getByRole('button', {name, exact:true});
  const assertTheme = async (locator, property, token) => {
    const within = await locator.evaluateHandle(el=>el);
    try {
      await page.waitForFunction(({element, property, token}) => {
        const resolved = document.createElement('span');
        resolved.style.color = `var(${token})`;
        element.appendChild(resolved);
        try { return getComputedStyle(element).getPropertyValue(property) === getComputedStyle(resolved).color; }
        finally { resolved.remove(); }
      }, {element: within, property, token});
    } catch (error) { throw new Error(`Expected ${property} to use ${token}`, {cause:error}); }
    finally { await within.dispose(); }
  };
  await page.goto(fixture+'?channels');
  await page.getByText('Fixture Discord', {exact:false}).first().waitFor();
  const shared = page.getByRole('article').filter({hasText:'Shared Telegram'});
  assert.equal(await shared.getByRole('button').count(), 0);
  assert.match(await shared.innerText(), /Shared read access/);
  const mail = page.getByRole('article').filter({ hasText: 'Fixture mail' });
  const otherMail = page.getByRole('article').filter({ hasText: 'Other connected mailbox' });
  await otherMail.getByText('Connected email: connected@example.invalid', { exact: true }).waitFor();
  assert.equal(await mail.getByText('Connected email: connected@example.invalid', { exact: true }).count(), 0);
  const reconnect = otherMail.getByRole('button', { name: 'Reconnect…', exact: true });
  const connectedInput = otherMail.getByRole('textbox', { name: 'Primary Zoho mailbox address' });
  const sharedZoho = page.getByRole('article').filter({ hasText: 'Shared Zoho mailbox' });
  assert.equal(await sharedZoho.getByRole('button').count(), 0);
  assert.equal(await sharedZoho.getByRole('textbox').count(), 0);
  assert.equal(await connectedInput.count(), 0, 'A connected card does not show the mailbox form by default');
  await reconnect.click();
  assert.equal(await connectedInput.inputValue(), 'connected@example.invalid');
  await connectedInput.fill('replacement@example.invalid');
  await otherMail.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(await connectedInput.count(), 0);
  assert.deepEqual(await page.evaluate(() => window.parityCalls.filter(call => call.method === 'OPEN')), []);
  await reconnect.click();
  assert.equal(await connectedInput.inputValue(), 'connected@example.invalid', 'Reopening uses the verified mailbox, not the canceled draft');
  await otherMail.getByRole('button', { name: 'Reconnect Zoho Mail', exact: true }).click();
  const connect = mail.getByRole('button', { name: 'Connect Zoho Mail', exact: true });
  assert.equal(await connect.isEnabled(), false);
  await mail.getByRole('textbox', { name: 'Primary Zoho mailbox address' }).fill('fixture@example.invalid');
  await connect.click();
  await page.getByText('Complete Zoho sign-in in your browser, then click Refresh here.', {exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(() => window.parityCalls.filter(call => call.method==='OPEN' && call.path==='zoho')), [{
    method: 'OPEN', path: 'zoho', body: { channelId: 'b0000000-0000-4000-8000-000000000008', mailboxEmail: 'connected@example.invalid' },
  }, {
    method: 'OPEN', path: 'zoho', body: { channelId: 'b0000000-0000-4000-8000-000000000007', mailboxEmail: 'fixture@example.invalid' },
  }]);
  await page.getByRole('article').filter({hasText:'Fixture Discord'}).getByRole('button', {name:'Share', exact:true}).click();
  await page.getByRole('heading', {name:'Share Fixture Discord', exact:true}).waitFor();
  await page.reload();
  await button('Add channel').click();
  const setup = page.getByRole('dialog', {name:'Add channel'});
  await setup.getByText('Choose app', {exact:true}).waitFor();
  assert.equal(await setup.evaluate(el => getComputedStyle(el.parentElement).position), 'fixed');
  await assertTheme(setup, 'background-color', '--color-surface');
  await assertTheme(button('Continue'), 'background-color', '--color-accent');
  await page.screenshot({path: join(screenshots,'channel-setup-light.png')});
  await page.emulateMedia({colorScheme:'dark'});
  await assertTheme(setup, 'background-color', '--color-surface');
  await assertTheme(button('Continue'), 'background-color', '--color-accent');
  await assertTheme(button('Cancel'), 'background-color', '--color-surface');
  await page.screenshot({path: join(screenshots,'channel-setup-dark.png')});
  await button('Close channel setup').click();

  await page.emulateMedia({colorScheme:'light'});
  await page.goto(fixture);
  await page.getByText('This computer (Cowork)', {exact:true}).waitFor();
  await assertTheme(button('+ Create'), 'background-color', '--color-accent');
  const tabTops = await Promise.all(['Recurring','One-off','Inbound webhook'].map(name => button(name).evaluate(el=>el.getBoundingClientRect().top)));
  assert.equal(new Set(tabTops).size, 1, 'The three schedule tabs sit in one row at desktop width');
  assert.equal(await page.getByRole('button', {name:'Next run'}).evaluate(el=>getComputedStyle(el).borderTopWidth), '0px', 'Sort control is not a native push button');
  const table = page.getByRole('region', {name:'Schedule table'});
  assert(await table.evaluate(el=>el.scrollWidth <= el.clientWidth + 1), 'Columns fit at the regular desktop width');
  assert.equal(await button('Delete').count(),0,'Destructive actions are grouped under More');
  await page.screenshot({path: join(screenshots,'automations-light.png')});
  await page.setViewportSize({width: 900, height: 600});
  assert(await table.evaluate(el=>el.scrollWidth > el.clientWidth), 'Minimum-width desktop scrolls inside the table');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({width:1200,height:800});
  const more = page.locator('summary[aria-label="More actions for Fixture local"]');
  await more.focus();
  await more.press('Enter');
  assert.equal(await button('Edit').isVisible(), true);
  await more.press('Escape');
  assert.equal(await button('Edit').isVisible(), false);
  await more.click();
  await button('Edit').click();
  await page.getByRole('dialog', {name:'Edit scheduled task'}).waitFor();
  assert.equal(await page.getByLabel('Runs on').inputValue(), 'cowork');
  await button('Cancel').click();
  await button('+ Create').click();
  const editor = page.getByRole('dialog', {name:'New scheduled task'});
  assert.equal(await editor.getByLabel('Runs on').inputValue(), 'server');
  await editor.getByLabel('Runs on').selectOption('cowork');
  await editor.getByLabel('Name', {exact:true}).fill('Synthetic local schedule');
  await editor.getByLabel('Prompt', {exact:true}).fill('Fixture only');
  await editor.getByRole('button').filter({hasText:'Select an agent'}).click();
  await editor.getByRole('option', {name:/Fixture assistant/}).click();
  await editor.getByRole('button', {name:'Save schedule',exact:true}).click();
  await editor.waitFor({state:'hidden'});
  assert.equal(await page.evaluate(() => window.parityCalls.find(call => call.method === 'POST' && call.path === '/schedules')?.body.executionTarget), 'cowork');
  await button('Run now').click();
  await page.getByRole('dialog', {name:'Run history'}).waitFor();
  assert.equal(await page.evaluate(() => window.parityCalls.filter(call => call.method==='POST' && call.path.endsWith('/run-now')).length), 1);
  await button('Close run history').click();
  await button('Inbound webhook').click();
  await page.getByText('Fixture inbound', {exact:true}).waitFor();
  assert.equal(await button('Run now').isDisabled(), true, 'JEV does not start a paid test');
  await button('Runs').click();
  await page.getByRole('heading', {name:'Webhook evaluations (1 loaded)'}).waitFor();
  await page.getByText('Agent run results (1 for loaded evaluations)', {exact:true}).click();
  await page.getByRole('region', {name:'Schedule run results'}).getByText('Synthetic result', {exact:true}).waitFor();
  await button('Close run history').click();
  await button('+ Create').click();
  await page.getByLabel('Webhook processing mode').waitFor();
  assert.equal(await page.getByLabel('Runs on').count(), 0, 'Inbound webhooks are server-only');
  assert.equal(await page.getByLabel('Secret webhook URL').getAttribute('type'), 'password');
  await page.getByLabel('Webhook processing mode').selectOption('jev');
  await page.getByText('Enabled JEV events send mapped data to TypeSafe and may use credits.', {exact:true}).waitFor();
  assert.equal(await page.evaluate(() => window.parityCalls.filter(call=>call.method==='POST' && call.path==='/schedules/webhook-credentials').length), 1);
  await button('Cancel').click();
  assert.deepEqual(errors, []);
  assert.deepEqual(outside, []);
  console.log(`Verified Cowork themes, schedule layout at 1200px and 900px, owned/shared channels, local execution selection and webhook history. Fixture screenshots: ${screenshots}`);
} finally {
  await browser?.close();
  await server.close();
}
