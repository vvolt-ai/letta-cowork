// Run with Electron after compiling desktop sources: this exercises a real WebContentsView.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { app, BrowserWindow } from 'electron';
import { WebSocketServer } from 'ws';
import { chatBrowserTargetKey, chatBrowserUrl, isAllowedChatBrowserRequest, isKnownChatBrowserClick, isKnownChatBrowserRoute } from '../dist-electron/services/chat-browser-policy.js';
import { captureChatBrowser, closeChatBrowser, openChatBrowser, openChatBrowserDevTools, readChatBrowserState, resizeChatBrowser, setChatBrowserNavigation, setChatBrowserParked, shareChatBrowser, snapshotChatBrowserGrant } from '../dist-electron/services/chat-browser.js';
import { getClientToolsForWire } from '../dist-electron/services/client-tools/index.js';
import { isDelegableDesktopTool } from '../dist-electron/libs/runner/sdk/child-tool-policy.js';

const target = { agentId: 'agent-fixture', conversationId: 'conv-fixture' };
const sign = new AbortController().signal;
const schedules = 'https://app-vera.ngrok.app/workspace/schedules';
// Electron waits for its ESM entry to finish evaluating before emitting ready.
void main();
async function main() {
let window;
const localServers = [];
let stage = 'Electron startup';
const watchdog = setTimeout(() => { console.error(`Embedded browser fixture timed out during ${stage}`); app.exit(1); }, 25000);
try {
  assert.equal(chatBrowserUrl('example.com').href, 'https://example.com/');
  assert.throws(() => chatBrowserUrl('file:///tmp/example'));
  assert.equal(chatBrowserUrl('localhost:5173/app').href, 'http://localhost:5173/app');
  assert.equal(chatBrowserUrl('https://127.0.0.1:8443/').origin, 'https://127.0.0.1:8443');
  assert.equal(chatBrowserUrl('[::1]:5173').origin, 'http://[::1]:5173');
  for (const address of ['https://127.1:5173', 'http://2130706433', 'http://192.168.1.10:5173', 'http://example.com', 'https://example.com:5173', 'http://user:pass@localhost:5173', 'http://localhost:65536']) {
    assert.throws(() => chatBrowserUrl(address), address);
  }
  const dev = chatBrowserUrl('localhost:5173');
  const allows = (url, mainFrame = false) => isAllowedChatBrowserRequest(new URL(url), dev, mainFrame);
  assert.equal(allows('ws://localhost:5173/hmr'), true);
  assert.equal(allows('ws://localhost:5173/hmr', true), false);
  assert.equal(allows('http://localhost:5174/'), false);
  assert.equal(allows('http://127.0.0.1:5173/'), false);
  assert.equal(allows('https://localhost:5173/'), false);
  assert.equal(allows('blob:http://localhost:5173/synthetic', true), false);
  assert.equal(chatBrowserTargetKey(target), chatBrowserTargetKey({ ...target, connectionId: 'organization-default' }));
  const known = { tag: 'button', type: '', href: '', placement: 'vera-schedule-tab', label: 'Inbound webhook' };
  assert.equal(isKnownChatBrowserClick(new URL(schedules), known), true);
  assert.equal(isKnownChatBrowserClick(new URL(schedules), { ...known, placement: '' }), false);
  assert.equal(isKnownChatBrowserClick(new URL(schedules), { ...known, type: 'submit' }), false);
  assert.equal(isKnownChatBrowserClick(new URL('https://example.com/workspace/schedules'), known), false);
  const closeHistory = { ...known, placement: 'vera-run-history-close', label: 'Close run history' };
  assert.equal(isKnownChatBrowserClick(new URL(schedules), closeHistory), true);
  assert.equal(isKnownChatBrowserClick(new URL('/workspace/channels', schedules), closeHistory), false);
  assert.equal(isKnownChatBrowserClick(new URL(schedules), { ...closeHistory, label: 'Refresh' }), false);
  assert.equal(isKnownChatBrowserRoute(new URL(schedules + '?action=delete')), false);
  assert.equal(isKnownChatBrowserRoute(new URL('/access-sharing', schedules)), true);
  assert.equal(getClientToolsForWire().some(tool => tool.name.startsWith('ChatBrowser')), false);
  const exposed = getClientToolsForWire({ chatBrowser: true }).filter(tool => tool.name.startsWith('ChatBrowser'));
  assert.equal(exposed.length, 6);
  assert.ok(exposed.every(tool => !isDelegableDesktopTool(tool.name)));
  await app.whenReady();
  stage = 'window load';
  window = new BrowserWindow({ show: false, width: 1000, height: 700 });
  await window.loadURL('about:blank');
  let loads = 0, approvals = 0, approve = false, pending, epoch = 1;
  const initial = await openChatBrowser(window, target, schedules, {
    identity: () => ({ actor: 'fixture', epoch }),
    approve: () => { approvals++; return pending ? pending() : Promise.resolve(approve); },
    configureFixture(session) {
      session.protocol.handle('https', request => {
        if (![schedules, 'https://app-vera.ngrok.app/overview'].includes(request.url)) return new Response('', { status: 404 });
        loads++;
        return new Response(`<!doctype html><input aria-label="Delivery note"><button onclick="document.querySelector('output').textContent='Clicked'">Apply</button><select aria-label="Status"><option>Pending</option><option>Ready</option></select><output>Fixture</output>
          <div class="schedulesPanel"><div class="pageTabs compactTabs" aria-label="Schedule type"><button onclick="document.querySelector('output').textContent='Webhook tab'">Inbound webhook</button></div></div>
          <div class="drawerBackdrop" role="dialog" aria-modal="true" aria-label="Run history"><aside class="runsDrawer"><div class="modalHeader"><div class="buttonRow"><button>Refresh history</button><button class="iconButton" aria-label="Close run history" onclick="this.closest('[role=dialog]').remove()">×</button></div></div></aside></div>
          <button type="button" aria-label="Close run history" onclick="document.querySelector('output').textContent='Unexpected close'">Other close control</button>
          <form><button type="submit" aria-label="Save webhook" onclick="event.preventDefault(); document.querySelector('output').textContent='Unexpected save'">Save</button></form>`, { headers: { 'content-type': 'text/html' } });
      });
    },
  });
  const view = window.contentView.children.at(-1);
  stage = 'embedded navigation';
  assert.equal(BrowserWindow.getAllWindows().length, 1, 'No separate browser window is created');
  await once(view.webContents, 'did-stop-loading', { signal: AbortSignal.timeout(8000) });
  assert.equal(view.webContents.getURL(), schedules);
  assert.equal(snapshotChatBrowserGrant(target.conversationId), undefined);
  assert.throws(() => setChatBrowserNavigation(window, initial.id, true), /Share the tab/);
  stage = 'page DevTools';
  await assert.rejects(openChatBrowserDevTools(window, initial.id), /Open a website/);
  resizeChatBrowser(window, initial.id, { x: 500, y: 100, width: 390, height: 500 });
  assert.equal(view.getVisible(), true);
  await assert.rejects(openChatBrowserDevTools(window, 'stale-tab'), /tab is closed/);
  const opened = once(view.webContents, 'devtools-opened', { signal: AbortSignal.timeout(5000) });
  await openChatBrowserDevTools(window, initial.id);
  await opened;
  const inspector = BrowserWindow.getAllWindows().find(candidate => candidate !== window);
  assert.ok(inspector?.isVisible(), 'The DevTools window is visible');
  assert.equal(view.webContents.devToolsWebContents?.id, inspector.webContents.id);
  assert.match(inspector.webContents.getURL(), /^devtools:\/\/devtools\/bundled\//);
  assert.equal(window.webContents.isDevToolsOpened(), false, 'Only the website is inspected');
  assert.equal(snapshotChatBrowserGrant(target.conversationId), undefined, 'Inspection does not share the page');
  const devToolsClosed = once(inspector, 'closed', { signal: AbortSignal.timeout(5000) });
  setChatBrowserParked(window, initial.id, true);
  await devToolsClosed;
  assert.equal(inspector.isDestroyed(), true);
  await assert.rejects(openChatBrowserDevTools(window, initial.id), /Open a website/);
  setChatBrowserParked(window, initial.id, false);
  resizeChatBrowser(window, initial.id, { x: 500, y: 100, width: 390, height: 500 });
  assert.equal(BrowserWindow.getAllWindows().length, 1, 'Reopening the site does not reopen DevTools');
  stage = 'reopening page DevTools';
  const reopened = once(view.webContents, 'devtools-opened', { signal: AbortSignal.timeout(5000) });
  await openChatBrowserDevTools(window, initial.id);
  await reopened;
  const reopenedInspector = BrowserWindow.getAllWindows().find(candidate => candidate !== window);
  assert.ok(reopenedInspector?.isVisible());
  resizeChatBrowser(window, initial.id, null);
  assert.equal(reopenedInspector.isDestroyed(), true, 'Closing the right panel also closes DevTools');
  resizeChatBrowser(window, initial.id, { x: 500, y: 100, width: 390, height: 500 });
  shareChatBrowser(window, initial.id, true);
  const grant = snapshotChatBrowserGrant(target.conversationId);
  assert.equal(captureChatBrowser({ ...target, conversationId: 'other' }, grant), undefined);
  let run = captureChatBrowser(target, grant);
  const get = async label => {
    const reply = await run('ChatBrowserInspect', {}, sign);
    assert.equal(reply.isError, false, reply.output);
    return JSON.parse(reply.output).targets.find(row => row.label === label).target;
  };
  const fill = async text => run('ChatBrowserFill', { target: await get('Delivery note'), text }, sign);
  stage = 'agent actions';
  assert.equal((await fill('Denied')).isError, true);
  const clickTarget = async label => run('ChatBrowserClick', { target: await get(label) }, sign);
  assert.equal((await clickTarget('Inbound webhook')).isError, true, 'Defaults to asking for navigation');
  setChatBrowserNavigation(window, initial.id, true);
  const before = approvals;
  assert.equal((await clickTarget('Inbound webhook')).isError, false);
  assert.equal(await view.webContents.executeJavaScript('document.querySelector("output").innerText'), 'Webhook tab');
  assert.equal((await clickTarget('Close run history')).isError, false);
  assert.equal(await view.webContents.executeJavaScript('!!document.querySelector(".runsDrawer")'), false);
  assert.equal(approvals, before, 'Known tab navigation and dismissing run history do not prompt');
  assert.equal((await clickTarget('Close run history')).isError, true, 'The same label outside the drawer still asks');
  assert.equal((await clickTarget('Save webhook')).isError, true, 'Form submission still asks');
  assert.equal((await fill('Still denied')).isError, true, 'Filling still asks');
  assert.equal(approvals, before + 3);
  setChatBrowserNavigation(window, initial.id, false);
  assert.equal((await clickTarget('Inbound webhook')).isError, true);
  approve = true;
  assert.equal((await fill('Kept while resizing')).isError, false);
  const click = await run('ChatBrowserClick', { target: await get('Apply') }, sign);
  assert.equal(click.isError, false, click.output);
  const clicked = await view.webContents.executeJavaScript(`new Promise(resolve => {
    const output = document.querySelector('output');
    if (output.innerText === 'Clicked') return resolve(true);
    const observer = new MutationObserver(() => { if (output.innerText === 'Clicked') { observer.disconnect(); resolve(true); } });
    observer.observe(output, { childList: true });
    setTimeout(() => { observer.disconnect(); resolve(false); }, 2000);
  })`);
  assert.ok(clicked, 'the approved click reaches the embedded page');
  const status = await get('Status');
  assert.equal((await run('ChatBrowserSelect', { target: status, label: 'Ready' }, sign)).isError, false);
  await view.webContents.session.cookies.set({ url: schedules, name: 'signed_in_fixture', value: 'kept', secure: true, httpOnly: true });
  const webId = view.webContents.id;
  resizeChatBrowser(window, initial.id, null);
  assert.equal(snapshotChatBrowserGrant(target.conversationId), undefined);
  assert.equal((await run('ChatBrowserInspect', {}, sign)).isError, true);
  assert.equal(readChatBrowserState(window, { ...target, conversationId: 'other' }), undefined);
  assert.equal(readChatBrowserState(window, { ...target, connectionId: 'other' }), undefined);
  assert.equal(readChatBrowserState(window, target).shared, true);
  resizeChatBrowser(window, initial.id, { x: 390, y: 100, width: 500, height: 500 });
  assert.equal(view.webContents.id, webId);
  assert.equal(captureChatBrowser(target, grant), undefined, 'A turn from before hiding cannot use the reopened page');
  assert.equal((await view.webContents.session.cookies.get({ name: 'signed_in_fixture' }))[0].value, 'kept');
  run = captureChatBrowser(target, snapshotChatBrowserGrant(target.conversationId));
  assert.equal(view.getBounds().width, 500);
  assert.equal(await view.webContents.executeJavaScript('document.querySelector("input").value'), 'Kept while resizing');
  assert.equal(await view.webContents.executeJavaScript('document.querySelector("select").value'), 'Ready');
  assert.equal(loads, 1, 'resizing and hiding must not navigate');
  setChatBrowserNavigation(window, initial.id, true);
  const held = await get('Delivery note');
  stage = 'grant revocation';
  let allow;
  const reached = new Promise(resolve => { pending = () => { resolve(); return new Promise(done => { allow = done; }); }; });
  const action = run('ChatBrowserFill', { target: held, text: 'Must not execute' }, sign);
  await reached;
  setChatBrowserParked(window, initial.id, true);
  assert.equal(readChatBrowserState(window, target).parked, true);
  resizeChatBrowser(window, initial.id, { x: 390, y: 100, width: 500, height: 500 });
  assert.equal(view.getVisible(), false, 'A late bounds update cannot wake a closed tab');
  setChatBrowserParked(window, initial.id, false);
  resizeChatBrowser(window, initial.id, { x: 390, y: 100, width: 500, height: 500 });
  allow(true);
  assert.equal((await action).isError, true);
  assert.equal(await view.webContents.executeJavaScript('document.querySelector("input").value'), 'Kept while resizing');
  assert.equal(readChatBrowserState(window, target).allowNavigation, true);
  shareChatBrowser(window, initial.id, false);
  assert.equal(snapshotChatBrowserGrant(target.conversationId), undefined);
  pending = undefined;
  approve = false;
  shareChatBrowser(window, initial.id, true);
  const fresh = captureChatBrowser(target, snapshotChatBrowserGrant(target.conversationId));
  const overview = { url: 'https://app-vera.ngrok.app/overview' };
  assert.equal((await fresh('ChatBrowserNavigate', overview, sign)).isError, true, 'Reconnect resets navigation approval');
  setChatBrowserNavigation(window, initial.id, true);
  const beforeNavigate = approvals;
  assert.equal((await fresh('ChatBrowserNavigate', overview, sign)).isError, false);
  assert.equal(approvals, beforeNavigate);
  assert.equal(view.webContents.getURL(), overview.url);
  epoch++;
  assert.equal(readChatBrowserState(window, target), undefined, 'An old account epoch cannot restore its page');
  closeChatBrowser(window, initial.id);
  assert.equal(window.contentView.children.includes(view), false);
  stage = 'loopback preview';
  const listen = async handler => {
    const server = createServer(handler);
    localServers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return server;
  };
  let outsideHits = 0;
  const outsidePort = (await listen((_req, res) => { outsideHits++; res.end('Unexpected'); })).address().port;
  const outside = `http://localhost:${outsidePort}`;
  const localServer = await listen((request, response) => {
    if (request.url === '/asset.js') {
      response.writeHead(200, { 'content-type': 'application/javascript' });
      response.end("document.querySelector('output').textContent = 'Local asset loaded';");
    } else if (request.url === '/redirect') {
      response.writeHead(302, { location: outside });
      response.end();
    } else {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end('<!doctype html><output>Local preview</output><script src="/asset.js"></script>');
    }
  });
  const sockets = new WebSocketServer({ server: localServer });
  sockets.on('connection', socket => { socket.send('fixture hmr'); socket.close(); });
  const localOrigin = `http://localhost:${localServer.address().port}`;
  const local = await openChatBrowser(window, target, localOrigin, {
    identity: () => ({ actor: 'fixture', epoch }),
    approve: async () => { approvals++; return approve; },
  });
  const localView = window.contentView.children.at(-1);
  await once(localView.webContents, 'did-stop-loading', { signal: AbortSignal.timeout(8000) });
  resizeChatBrowser(window, local.id, { x: 500, y: 100, width: 390, height: 500 });
  assert.equal(await localView.webContents.executeJavaScript('document.querySelector("output").innerText'), 'Local asset loaded');
  assert.equal(snapshotChatBrowserGrant(target.conversationId), undefined);
  const hmr = await localView.webContents.executeJavaScript(`new Promise(resolve => {
    const sock = new WebSocket('ws://' + location.host + '/hmr');
    sock.onmessage = event => resolve(event.data);
    sock.onerror = () => resolve('blocked');
  })`);
  assert.equal(hmr, 'fixture hmr');
  assert.equal(await localView.webContents.executeJavaScript(`fetch(${JSON.stringify(outside)}, {mode:'no-cors'}).then(() => 'loaded', () => 'blocked')`), 'blocked');
  shareChatBrowser(window, local.id, true);
  const localRun = captureChatBrowser(target, snapshotChatBrowserGrant(target.conversationId));
  assert.match((await localRun('ChatBrowserInspect', {}, sign)).output, /Local asset loaded/);
  setChatBrowserNavigation(window, local.id, true);
  const beforeLocal = approvals;
  assert.equal((await localRun('ChatBrowserNavigate', { url: localOrigin + '/other' }, sign)).isError, true);
  assert.equal(approvals, beforeLocal + 1, 'Local navigation does not inherit Vera’s approval shortcut');
  assert.equal((await localRun('ChatBrowserNavigate', { url: outside }, sign)).isError, true);
  assert.equal(approvals, beforeLocal + 1, 'Cross-port actions are blocked before prompting');
  approve = true;
  assert.equal((await localRun('ChatBrowserNavigate', { url: localOrigin + '/other' }, sign)).isError, false);
  assert.equal(localView.webContents.getURL(), localOrigin + '/other');
  assert.equal((await localRun('ChatBrowserNavigate', { url: localOrigin + '/redirect' }, sign)).isError, true);
  assert.equal(outsideHits, 0, 'No cross-port request or redirect reaches the other server');
  shareChatBrowser(window, local.id, false);
  assert.equal((await localRun('ChatBrowserInspect', {}, sign)).isError, true);
  closeChatBrowser(window, local.id);
  console.log('Embedded Electron browser: page DevTools, public-site and local-preview navigation, assets, hot reload, approvals, and revocation verified.');
  clearTimeout(watchdog);
  window.destroy();
  app.exit(0);
} catch (error) {
  clearTimeout(watchdog);
  console.error(`Embedded browser fixture failed during ${stage}`, error);
  window?.destroy();
  app.exit(1);
} finally {
  for (const server of localServers) server.close();
}
}
