import assert from 'node:assert/strict';
import test from 'node:test';
import { ComputerSession } from '../dist-electron/libs/runner/computer-session.js';
import { listChatComputers, requireChatDeviceId, supportsChatComputers } from '../dist-electron/services/letta-runtime/chat-computers.js';
import { getOwnedRuntimeSessions } from '../dist-electron/libs/runner/runtime-session-ownership.js';

const config = { source: 'local', baseURL: 'https://api.letta.com' };
const idle = { isOnline: true, isProcessing: false, pendingControlRequests: [], raw: { current_connection_id: 'lease-test' } };

function fixture({ device = {}, ready = {}, owned = {}, status = idle } = {}) {
  const calls = [];
  let current = true;
  let receipt = status;
  const scope = {
    config, key: 'test-account',
    assertCurrent() { if (!current) throw Error('Account scope changed'); },
    client: { conversations: { retrieve: async id => ({ id, agent_id: 'agent-test', ...owned }) } },
  };
  const session = {
    agentId: 'agent-test', conversationId: 'conv-test',
    ready: async () => ({ agentId: 'agent-test', conversationId: 'conv-test', model: 'fixture/model', ...ready }),
    getDeviceStatus: async () => receipt,
    async send(message, options) { calls.push(['send', message, options]); },
    async *stream() {
      yield { type: 'result', origin: 'background' };
      yield { type: 'result', success: true };
    },
    async abort() { calls.push(['abort']); },
    close() { calls.push(['sessionClose']); },
  };
  const client = {
    computers: { async get(id) { calls.push(['GET device', id]); return { deviceId: id, status: 'online', connectionId: 'lease-test', ...device }; } },
    resumeSession(id, options) { calls.push(['resume', id, options]); return session; },
    createSession(id, options) { calls.push(['create', id, options]); return session; },
    async close() { calls.push(['clientClose']); },
  };
  return {
    calls,
    revoke: () => { current = false; },
    status: value => { receipt = value; },
    open: overrides => new ComputerSession({ scope, deviceId: 'selected-device', agentId: 'agent-test', conversationId: 'conv-test',
      cwd: '/local/files/not-a-remote-path', canUseTool: async () => ({ behavior: 'deny' }), ...overrides }, () => client),
  };
}

test('only an explicit direct Letta Cloud account can discover and route computers', async () => {
  assert.equal(supportsChatComputers(config), true);
  assert.equal(supportsChatComputers({ ...config, baseURL: 'https://api.letta.com/v1/' }), true);
  assert.equal(supportsChatComputers({ ...config, baseURL: 'https://api.letta.com.invalid' }), false);
  assert.equal(supportsChatComputers({ ...config, source: 'vera' }), false);
  assert.equal((await listChatComputers({ ...config, source: 'vera' }, () => { throw Error('unexpected connection'); })).supported, false);
  assert.throws(() => requireChatDeviceId('name/other'), /Invalid/);
});

test('resumes the same chat on the exact lease, using remote cwd and existing approvals', async () => {
  const f = fixture();
  const adapter = f.open({ permissionMode: 'strict' });
  try {
    assert.equal((await adapter.initialize()).conversationId, 'conv-test');
    assert.deepEqual(getOwnedRuntimeSessions('conv-test'), [adapter]);
    assert.deepEqual(f.calls[0], ['GET device', 'selected-device']);
    const [, id, options] = f.calls[1];
    assert.equal(id, 'conv-test');
    assert.deepEqual(options.computer, { connectionId: 'lease-test' });
    assert.equal(options.permissionMode, 'strict');
    assert.equal(options.cwd, undefined);
    assert.equal(options.tools, undefined);
    assert.deepEqual(await options.canUseTool('fixture', {}), { behavior: 'deny' });
    await adapter.send('test prompt');
    const [, prompt, sendOptions] = f.calls.find(([op]) => op === 'send');
    assert.match(prompt, /Execution target: The selected registered Letta computer/);
    assert.match(prompt, /Approval mode: Strict approvals \(SDK; Cowork approval checks still apply\)/);
    assert.match(prompt, /Do not assume local Cowork tools/);
    assert.doesNotMatch(prompt, /DesktopListTools|VeraMcpListTools|selected-device|lease-test/);
    assert.ok(prompt.endsWith('\n\ntest prompt'));
    const events = [];
    for await (const event of adapter.stream()) events.push(event);
    assert.equal(events.length, 1);
    assert.equal(events[0].clientRunId, sendOptions.otid);
  } finally { adapter.close(); }
  assert.equal(getOwnedRuntimeSessions('conv-test').length, 0);
});

test('creates a new conversation with the same explicit computer lease', async () => {
  const f = fixture();
  const adapter = f.open({ conversationId: undefined });
  try {
    assert.equal((await adapter.initialize()).conversationId, 'conv-test');
    assert.equal(f.calls[1][0], 'create');
    assert.equal(f.calls[1][1], 'agent-test');
    assert.deepEqual(f.calls[1][2].computer, { connectionId: 'lease-test' });
  } finally { adapter.close(); }
});

test('does not send or choose a fallback for an offline computer, mismatched chat, or stale account', async () => {
  for (const [f, error] of [
    [fixture({ device: { status: 'offline' } }), /unavailable/],
    [fixture({ device: { deviceId: 'wrong-device' } }), /unavailable/],
    [fixture({ owned: { agent_id: 'agent-different' } }), /ownership/],
    [fixture({ ready: { conversationId: 'conv-other' } }), /different conversation/],
    [fixture({ status: { ...idle, isProcessing: true } }), /busy/],
    [fixture({ status: { ...idle, raw: { current_connection_id: 'lease-different' } } }), /busy/],
  ]) {
    await assert.rejects(f.open().send('do not send'), error);
    assert.equal(f.calls.some(([op]) => op === 'send' || op === 'create'), false);
  }
  const f = fixture();
  const adapter = f.open();
  try {
    await adapter.initialize();
    f.revoke();
    await assert.rejects(adapter.send('do not send'), /scope changed/);
    assert.equal(f.calls.some(([op]) => op === 'send'), false);
  } finally { adapter.close(); }
});

test('retains the exact controller on unverified stop and blocks a replacement turn', async () => {
  const f = fixture();
  const adapter = f.open();
  await adapter.send('test prompt');
  f.status({ ...idle, isProcessing: true });
  try {
    await assert.rejects(adapter.abort(), /not confirmed/);
    adapter.close();
    assert.deepEqual(getOwnedRuntimeSessions('conv-test'), [adapter]);
    await assert.rejects(f.open().initialize(), /previous turn must settle/);
  } finally {
    f.status(idle);
    await adapter.abort();
  }
  assert.equal(getOwnedRuntimeSessions('conv-test').length, 0);
});
