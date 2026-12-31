import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { BrowserWindow, Session, WebContentsView } from 'electron';
import { getVeraCoworkApiClient } from '../api/index.js';
import { chatBrowserTargetKey, chatBrowserUrl, isAllowedChatBrowserRequest, isKnownChatBrowserClick, isKnownChatBrowserRoute } from './chat-browser-policy.js';
import { runEmbeddedBrowserProgram, type EmbeddedBrowserDocument, type EmbeddedBrowserTarget } from './chat-browser-view.js';
import type { ChatBrowserBounds, ChatBrowserState, ChatBrowserTarget } from '../../shared/chat-browser.js';
import type { ChatBrowserExecutor } from './client-tools/runners/chat-browser.js';

type Identity = { actor: string; epoch: number; source?: object };
type BrowserPorts = {
  identity(): Identity;
  approve(owner: BrowserWindow, action: string, detail: string): Promise<boolean>;
  configureFixture?(session: Session): void;
};
type Tab = Identity & {
  id: string; owner: BrowserWindow; key: string; conversationId: string;
  origin: string; ports: BrowserPorts; view: WebContentsView; initialUrl: string; grant?: string;
  allowNavigation: boolean; parked: boolean;
  revision: number; busy: boolean; loading: boolean; error?: string;
  inspector?: BrowserWindow;
  inspectorClosing?: true;
  cleanupOwner: () => void; targets: Map<number, EmbeddedBrowserTarget>;
};
let current: Tab | undefined;

const production: BrowserPorts = {
  identity() {
    const api = getVeraCoworkApiClient();
    const user = api.currentUser;
    if (!api.isAuthenticated() || !user?.id) throw Error('Sign in to use the shared browser.');
    return { actor: `${user.id}:${user.currentOrganization?.organizationId ?? user.organizationId ?? ''}`, epoch: api.authContextRevision, source: api };
  },
  async approve(owner, action, detail) {
    const { dialog } = await import('electron');
    if (owner.isDestroyed()) return false;
    const result = await dialog.showMessageBox(owner, { type: 'question', title: 'Browser action', message: action, detail,
      buttons: ['Deny', 'Allow once'], defaultId: 0, cancelId: 0, noLink: true });
    return result.response === 1;
  },
};

const safeUrl = (value: string) => { const url = new URL(value); return url.origin + url.pathname; };
const contents = (tab: Tab) => tab.view.webContents;
function onOrigin(tab: Tab, value: string) {
  try { return chatBrowserUrl(value).origin === tab.origin; } catch { return false; }
}

function assertTab(tab: Tab, grant?: string) {
  const { actor, epoch, source } = tab.ports.identity();
  if (current !== tab || actor !== tab.actor || epoch !== tab.epoch || source !== tab.source || tab.owner.isDestroyed() || contents(tab).isDestroyed() ||
      (grant !== undefined && grant !== tab.grant)) throw Error('The shared tab or account changed.');
}

function state(tab: Tab, closed = false): ChatBrowserState {
  const url = closed ? '' : contents(tab).getURL();
  const valid = onOrigin(tab, url);
  return { id: tab.id, url: valid ? safeUrl(url) : safeUrl(tab.initialUrl), title: valid ? contents(tab).getTitle().slice(0, 120) : undefined, loading: tab.loading, shared: !!tab.grant, allowNavigation: !!tab.grant && tab.allowNavigation, parked: tab.parked, error: tab.error, closed };
}

function publish(tab: Tab, closed = false) {
  if ((current === tab || closed) && !tab.owner.isDestroyed() && !tab.owner.webContents.isDestroyed())
    tab.owner.webContents.send('chat-browser:state', state(tab, closed));
}

function release(tab: Tab) {
  if (current !== tab) return;
  current = undefined;
  tab.grant = undefined;
  tab.targets.clear();
  closeDevTools(tab);
  if (!tab.owner.isDestroyed()) {
    tab.cleanupOwner();
    tab.owner.contentView.removeChildView(tab.view);
  }
  if (!contents(tab).isDestroyed()) contents(tab).close();
  publish(tab, true);
}

function owned(owner: BrowserWindow, id: string) {
  const tab = current;
  if (!tab || owner !== tab.owner || id !== tab.id) throw Error('This browser tab is closed.');
  try { assertTab(tab); } catch (error) { release(tab); throw error; }
  return tab;
}

export async function openChatBrowser(owner: BrowserWindow, target: ChatBrowserTarget, address: string, ports = production, assertAttached?: () => void) {
  const url = chatBrowserUrl(address);
  const { session, WebContentsView } = await import('electron');
  assertAttached?.();
  if (owner.isDestroyed()) throw Error('The desktop window closed.');
  const scope = ports.identity();
  if (current) release(current);
  const id = randomUUID();
  const isolated = session.fromPartition(`cowork-browser-${id}`, { cache: false });
  const view = new WebContentsView({ webPreferences: { session: isolated, sandbox: true, contextIsolation: true,
    nodeIntegration: false, webviewTag: false, navigateOnDragDrop: false, safeDialogs: true, devTools: true } });
  const tab: Tab = { ...scope, id, owner, key: chatBrowserTargetKey(target), conversationId: target.conversationId, origin: url.origin,
    initialUrl: url.href, ports, view, revision: 0, busy: false, loading: true, allowNavigation: false, parked: false, targets: new Map(), cleanupOwner: () => undefined };
  current = tab;
  const onOwnerDestroyed = () => release(tab);
  owner.webContents.once('destroyed', onOwnerDestroyed);
  const onOwnerNavigation = (event: { isMainFrame: boolean; isSameDocument: boolean }) => {
    if (event.isMainFrame && !event.isSameDocument) release(tab);
  };
  owner.webContents.on('did-start-navigation', onOwnerNavigation);
  tab.cleanupOwner = () => {
    owner.webContents.off('destroyed', onOwnerDestroyed);
    owner.webContents.off('did-start-navigation', onOwnerNavigation);
  };
  view.setVisible(false);
  owner.contentView.addChildView(view);
  const web = contents(tab);
  web.on('devtools-opened', () => {
    // Opening the frontend is asynchronous; the panel could have closed or
    // changed chats while DevTools was starting up.
    try {
      assertTab(tab);
      if (tab.inspector && !tab.parked && tab.view.getVisible() && onOrigin(tab, web.getURL())) {
        tab.inspector.show();
        return;
      }
    } catch { /* A detached or stale tab must not keep a DevTools window. */ }
    closeDevTools(tab);
  });
  web.on('devtools-closed', () => { tab.inspectorClosing = undefined; });
  web.once('destroyed', () => release(tab));
  web.on('render-process-gone', () => { tab.error = 'The page stopped responding. Open the URL again.'; release(tab); });
  web.setWindowOpenHandler(() => ({ action: 'deny' }));
  isolated.setPermissionRequestHandler((_web, _permission, callback) => callback(false));
  isolated.setPermissionCheckHandler(() => false);
  isolated.on('will-download', event => event.preventDefault());
  isolated.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, done) => {
    try {
      assertTab(tab);
      const dest = new URL(details.url);
      done({ cancel: !isAllowedChatBrowserRequest(dest, url, details.resourceType === 'mainFrame') });
    } catch { done({ cancel: true }); }
  });
  const restrict = (event: { url: string; isMainFrame: boolean; preventDefault(): void }) => {
    if (event.isMainFrame && !onOrigin(tab, event.url)) {
      event.preventDefault();
      tab.error = 'This tab stays on the opened site. Enter the other address to open it separately.';
      publish(tab);
    }
  };
  web.on('will-frame-navigate', restrict);
  web.on('will-redirect', restrict);
  web.on('did-start-navigation', event => {
    if (!event.isMainFrame) return;
    tab.revision++;
    tab.targets.clear();
    if (!event.isSameDocument) tab.error = undefined;
    publish(tab);
  });
  web.on('did-navigate', () => publish(tab));
  web.on('page-title-updated', () => publish(tab));
  web.on('did-navigate-in-page', (_event, _url, main) => { if (main) publish(tab); });
  web.on('did-start-loading', () => { tab.loading = true; publish(tab); });
  web.on('did-stop-loading', () => { tab.loading = false; publish(tab); });
  web.on('did-fail-load', (_event, code, _description, _url, main) => {
    if (main && code !== -3) { tab.error ??= 'This page could not load. Check the URL and try again.'; publish(tab); }
  });
  ports.configureFixture?.(isolated);
  void web.loadURL(url.href).catch(() => {
    if (current === tab) { tab.loading = false; tab.error ??= 'This page could not load. Check the URL and try again.'; publish(tab); }
  });
  return state(tab);
}

export function readChatBrowserState(owner: BrowserWindow, target: ChatBrowserTarget): ChatBrowserState | undefined {
  const tab = current;
  if (!tab || tab.owner !== owner) return;
  try { assertTab(tab); } catch { release(tab); return; }
  if (tab.key === chatBrowserTargetKey(target)) return state(tab);
}

function closeDevTools(tab: Tab) {
  const inspector = tab.inspector;
  if (!inspector) return;
  tab.inspector = undefined;
  tab.inspectorClosing = true;
  const web = contents(tab);
  if (!web.isDestroyed()) web.closeDevTools();
  if (!inspector.isDestroyed()) inspector.destroy();
}

function hide(tab: Tab) {
  closeDevTools(tab);
  if (tab.view.getVisible()) {
    // Any pending approval/inspection belongs to the old presentation, even
    // if the same page is reopened before the confirmation returns.
    tab.revision++;
    tab.targets.clear();
    if (tab.grant) tab.grant = randomUUID(); // Retain consent, not old turn authority.
    tab.view.setVisible(false);
  }
}

export function setChatBrowserParked(owner: BrowserWindow, id: string, parked: boolean) {
  const tab = owned(owner, id);
  if (parked) hide(tab);
  tab.parked = parked;
  publish(tab);
}

export function resizeChatBrowser(owner: BrowserWindow, id: string, bounds: ChatBrowserBounds | null) {
  const tab = owned(owner, id);
  if (!bounds || tab.parked) { hide(tab); return; }
  if (![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) throw Error('Invalid browser panel bounds.');
  const [maxW, maxH] = owner.getContentSize();
  const zoom = owner.webContents.getZoomFactor();
  const x = Math.max(0, Math.ceil(bounds.x * zoom));
  const y = Math.max(0, Math.ceil(bounds.y * zoom));
  const width = Math.min(maxW, Math.floor((bounds.x + bounds.width) * zoom)) - x;
  const height = Math.min(maxH, Math.floor((bounds.y + bounds.height) * zoom)) - y;
  if (width < 1 || height < 1) { hide(tab); return; }
  tab.view.setBounds({ x, y, width, height });
  tab.view.setVisible(true);
}

export function closeChatBrowser(owner: BrowserWindow, id: string) {
  if (current?.owner === owner && current.id === id) release(current);
}

export function shareChatBrowser(owner: BrowserWindow, id: string, shared: boolean) {
  const tab = owned(owner, id);
  if (shared && (!onOrigin(tab, contents(tab).getURL()) || tab.loading)) throw Error('Wait for the opened site to finish loading.');
  tab.grant = shared ? randomUUID() : undefined;
  tab.allowNavigation = false;
  tab.targets.clear();
  publish(tab);
}

export function setChatBrowserNavigation(owner: BrowserWindow, id: string, allow: boolean) {
  const tab = owned(owner, id);
  if (!tab.grant) throw Error('Share the tab with this chat first.');
  tab.allowNavigation = allow;
  publish(tab);
}

export function reloadChatBrowser(owner: BrowserWindow, id: string) {
  const tab = owned(owner, id);
  if (tab.loading) return;
  const web = contents(tab);
  if (onOrigin(tab, web.getURL())) web.reload();
  else void web.loadURL(tab.initialUrl).catch(() => undefined);
}

export async function openChatBrowserDevTools(owner: BrowserWindow, id: string, assertAttached?: () => void) {
  const { BrowserWindow, session } = await import('electron');
  assertAttached?.();
  const tab = owned(owner, id);
  const web = contents(tab);
  const assertVisible = () => {
    if (tab.parked || !tab.view.getVisible() || tab.loading || !onOrigin(tab, web.getURL()))
      throw Error('Open a website in the browser panel before inspecting it.');
  };
  assertVisible();
  if (tab.inspectorClosing) {
    // Electron detaches the external frontend when its WebContents finishes
    // destroying, which can be later than the window's close event.
    const revision = tab.revision;
    await once(web, 'devtools-closed', { signal: AbortSignal.timeout(5000) }).catch(() => {
      throw Error('The previous DevTools window has not finished closing.');
    });
    assertAttached?.();
    assertTab(tab);
    if (revision !== tab.revision) throw Error('The browser panel changed while DevTools was opening.');
    assertVisible();
  }
  if (tab.inspector) {
    if (tab.inspector.isVisible()) tab.inspector.focus();
    return;
  }
  // Keep Chromium's built-in frontend separate: the website's session must
  // never admit devtools:// requests, and the inspector gets no Cowork preload.
  const inspectorSession = session.fromPartition(`cowork-inspector-${tab.id}`, { cache: false });
  const isBundled = (address: string) => {
    const url = new URL(address);
    return url.protocol === 'devtools:' && url.host === 'devtools' && url.pathname.startsWith('/bundled/');
  };
  inspectorSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (request, done) => done({ cancel: !isBundled(request.url) }));
  inspectorSession.setPermissionRequestHandler((_web, _permission, callback) => callback(false));
  inspectorSession.setPermissionCheckHandler(() => false);
  const inspector = new BrowserWindow({ parent: owner, show: false, title: 'Page DevTools', width: 1040, height: 720,
    webPreferences: { session: inspectorSession, sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false } });
  tab.inspector = inspector;
  inspector.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  inspector.webContents.on('will-navigate', event => { if (!isBundled(event.url)) event.preventDefault(); });
  inspector.on('close', event => { event.preventDefault(); closeDevTools(tab); });
  try {
    web.setDevToolsWebContents(inspector.webContents);
    web.openDevTools({ mode: 'detach' });
  } catch (error) {
    closeDevTools(tab);
    throw error;
  }
}

export function snapshotChatBrowserGrant(conversationId: string): string | undefined {
  const tab = current;
  if (!tab?.grant || tab.conversationId !== conversationId) return;
  try { assertTab(tab); return !tab.parked && tab.view.getVisible() ? tab.grant : undefined; } catch { release(tab); return; }
}

const sensitive = /pass(?:word|code)|otp|one-time|credit.card|cc-|cardnumber|cv[cv]|security.code|secret|api.?key|token/i;
const blocked = /\b(send\s*(e-?mail|mail|message)|forward\s*(e-?mail|mail)|odoo)\b/i;

export function captureChatBrowser(target: ChatBrowserTarget, expectedGrant: string): ChatBrowserExecutor | undefined {
  const tab = current;
  if (!tab?.grant || tab.grant !== expectedGrant || tab.key !== chatBrowserTargetKey(target)) return;
  try { assertTab(tab); } catch { release(tab); return; }
  const web = contents(tab);
  return async (name, input, signal) => {
    if (tab.busy) return { isError: true, output: 'Wait for the current browser action.' };
    tab.busy = true;
    const check = () => { signal.throwIfAborted(); assertTab(tab, expectedGrant); if (!onOrigin(tab, web.getURL())) throw Error('The page left the shared site.'); };
    try {
      check();
      if (tab.loading || !tab.view.getVisible()) throw Error('Wait for the visible page to finish loading.');
      const url = web.getURL();
      const revision = tab.revision;
      const unchanged = () => { check(); if (tab.revision !== revision || web.getURL() !== url || !tab.view.getVisible()) throw Error('The page changed. Inspect it again.'); };
      const approve = async (action: string, detail: string) => {
        unchanged();
        const allowed = await tab.ports.approve(tab.owner, action, `${safeUrl(url)}\n${detail}\n\nApprove only if you recognize the action and its effect.`);
        unchanged();
        if (!allowed) throw Error('The user denied this browser action.');
      };
      // Check the page in the isolated world again inside each operation.
      await runEmbeddedBrowserProgram(web, 'check', { url });
      unchanged();
      if (name === 'ChatBrowserInspect') {
        const doc = await runEmbeddedBrowserProgram(web, 'inspect', { url }) as EmbeddedBrowserDocument;
        unchanged();
        tab.targets.clear();
        const targets = doc.targets.flatMap((entry, i) => {
          if (sensitive.test(`${entry.type} ${entry.name} ${entry.label}`)) return [];
          tab.targets.set(i + 1, entry);
          return [{ target: i + 1, label: entry.label, type: entry.type || entry.tag }];
        });
        return { isError: false, output: JSON.stringify({ url: safeUrl(url), text: doc.text, targets }) };
      }
      if (name === 'ChatBrowserScroll') {
        if (input.direction !== 'up' && input.direction !== 'down') throw Error('Expected up or down.');
        await runEmbeddedBrowserProgram(web, 'scroll', { url, direction: input.direction });
      } else if (name === 'ChatBrowserNavigate') {
        const dest = chatBrowserUrl(input.url);
        if (dest.origin !== tab.origin || dest.search || dest.hash) throw Error('Navigate only on the shared site without query or fragment.');
        if (!tab.allowNavigation || !isKnownChatBrowserRoute(new URL(url)) || !isKnownChatBrowserRoute(dest)) await approve('Open this page?', safeUrl(dest.href));
        unchanged();
        await web.loadURL(dest.href);
      } else {
        const index = input.target;
        const entry = typeof index === 'number' && Number.isInteger(index) ? tab.targets.get(index) : undefined;
        if (!entry) throw Error('Inspect the current page and use a visible target.');
        if (blocked.test(`${tab.origin} ${url} ${entry.label} ${entry.href}`) || /(?:mail|zoho|outlook|gmail|odoo)\./i.test(new URL(tab.origin).hostname))
          throw Error('Use the authorized connector for email and ERP operations.');
        if (entry.href && !onOrigin(tab, new URL(entry.href, url).href)) throw Error('This link is outside the shared site.');
        const text = name === 'ChatBrowserFill' ? input.text : input.label;
        if (name === 'ChatBrowserFill' && (!['textarea', 'input'].includes(entry.tag) || !['', 'text', 'search', 'number', 'url', 'email', 'tel'].includes(entry.type) || typeof text !== 'string' || text.length > 1000)) throw Error('Choose a non-sensitive text field and valid text.');
        if (name === 'ChatBrowserSelect' && (entry.tag !== 'select' || typeof text !== 'string' || text.length > 120)) throw Error('Choose a select field and an option label.');
        const op = name === 'ChatBrowserClick' ? 'click' : name === 'ChatBrowserFill' ? 'fill' : 'select';
        if (op !== 'click' || !tab.allowNavigation || !isKnownChatBrowserClick(new URL(url), entry))
          await approve(`${op === 'click' ? 'Click' : op === 'fill' ? 'Fill' : 'Select an option in'} “${entry.label}”?`, typeof text === 'string' ? text : '');
        unchanged();
        await runEmbeddedBrowserProgram(web, op, { url, index: index as number, expected: JSON.stringify(entry), text: typeof text === 'string' ? text : undefined });
      }
      check();
      return { isError: false, output: 'Action dispatched. Inspect the page to verify the result before acting again.' };
    } catch (error) {
      return { isError: true, output: error instanceof Error && /^(Wait|Choose|Use the authorized|Inspect|Navigate only|The user denied|The page changed|The shared tab|This link|Expected)/.test(error.message)
        ? error.message : 'Browser outcome unavailable. Finish any sign-in yourself and inspect before acting again; do not retry automatically.' };
    } finally { if (name !== 'ChatBrowserInspect') tab.targets.clear(); tab.busy = false; }
  };
}
