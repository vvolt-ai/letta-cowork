import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const channelId = 'a0000000-0000-4000-8000-000000000001';
const mailboxEmail = 'fixture@example.invalid';
const accepted = 'https://accounts.zoho.com/oauth/v2/auth?state=fixture';
const handlers = new Map(), opened = [], calls = [];
const sender = {};
const user = { id: 'fixture-user', organizationId: 'fixture-org' };
let response, active;
const api = {
  currentUser: user, authContextRevision: 0, isAuthenticated: () => true,
  async request(...args) { calls.push(args); return response(); },
};
const fixture = {
  ipcMain: { handle: (key, handler) => handlers.set(key, handler) },
  shell: { openExternal: async url => { opened.push(url); } },
  getVeraCoworkApiClient: () => active,
  getMainWindow: () => ({ webContents: sender }),
  validateEventFrame: () => {},
};
globalThis.__veraZohoFixture = fixture;
const stubs = new Map([
  ['electron', 'export const {ipcMain,shell}=globalThis.__veraZohoFixture'],
  ['../../app-mode.js', 'export const REMOTE_APP_ONLY=false'],
  ['../../api/index.js', 'export const {getVeraCoworkApiClient}=globalThis.__veraZohoFixture'],
  ['../../main/window.js', 'export const {getMainWindow}=globalThis.__veraZohoFixture'],
  ['../../utils/index.js', 'export const {validateEventFrame}=globalThis.__veraZohoFixture'],
  ['../../services/scheduler/index.js', 'export const schedulerService={}'],
]);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    const stub = context.parentURL?.endsWith('/vera-workspace-handlers.js') && stubs.get(specifier);
    return stub ? { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true } : next(specifier, context);
  },
});
try {
  const { registerVeraWorkspaceHandlers } = await import('../dist-electron/ipc/handlers/vera-workspace-handlers.js');
  registerVeraWorkspaceHandlers();
} finally { hooks.deregister(); delete globalThis.__veraZohoFixture; }

const invoke = (method, ...args) => handlers.get(`vera-workspace:${method}`)({ sender, senderFrame: {} }, ...args);
function setup() {
  active = api;
  api.authContextRevision++;
  opened.length = calls.length = 0;
  response = () => ({ channelId, auth_url: accepted });
  return invoke('scope', user.id, user.organizationId);
}

test('Zoho consent is requested from Vera with the exact selected mailbox and channel', async () => {
  await invoke('connect-zoho', setup(), channelId, mailboxEmail);
  assert.deepEqual(calls, [['/channels/email/oauth/connect', {
    method: 'POST', body: { channelId, mailboxEmail }, rejectRedirects: true, retryAuthentication: false,
  }]]);
  assert.deepEqual(opened, [accepted]);
});

test('invalid selections and stale workspaces are rejected before the OAuth request', async () => {
  const scope = setup();
  await assert.rejects(invoke('connect-zoho', scope, 'not-an-id', mailboxEmail), /Select a channel/);
  await assert.rejects(invoke('connect-zoho', scope, channelId, 'not-an-email'), /primary Zoho mailbox/);
  await assert.rejects(invoke('connect-zoho', 'stale', channelId, mailboxEmail), /Workspace session changed/);
  assert.deepEqual(calls, []);
  assert.deepEqual(opened, []);
});

test('no browser opens for a different channel, invalid provider URL or changed workspace', async () => {
  const scope = setup();
  response = () => ({ channelId: 'different-channel', auth_url: accepted });
  await assert.rejects(invoke('connect-zoho', scope, channelId, mailboxEmail), /selected Zoho channel/);
  response = () => ({ channelId, auth_url: 'https://example.invalid/oauth/v2/auth' });
  await assert.rejects(invoke('connect-zoho', scope, channelId, mailboxEmail), /supported Zoho OAuth/);
  response = () => { api.authContextRevision++; return { channelId, auth_url: accepted }; };
  await assert.rejects(invoke('connect-zoho', scope, channelId, mailboxEmail), /Workspace session changed/);
  assert.deepEqual(opened, []);
});

test('failed authorization is not retried and does not expose the Vera response body', async () => {
  const scope = setup();
  response = () => { throw Object.assign(Error('synthetic sensitive body'), { httpStatus: 403 }); };
  await assert.rejects(invoke('connect-zoho', scope, channelId, mailboxEmail), { message: 'You do not have permission to connect this channel.' });
  assert.equal(calls.length, 1);
  assert.deepEqual(opened, []);
});
