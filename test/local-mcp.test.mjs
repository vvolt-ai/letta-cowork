import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { LocalMcpTurn } from '../dist-electron/services/local-mcp/session.js';
import { LOCAL_MCP_CALL, LOCAL_MCP_LIST, editLocalMcpConfig, localMcpConfigView, removeLocalMcpEntry, validateLocalMcpServer } from '../dist-electron/services/local-mcp/config.js';
import { createCanUseToolHandler } from '../dist-electron/libs/runner/permission-handler.js';
import { isDelegableDesktopTool } from '../dist-electron/libs/runner/sdk/child-tool-policy.js';
import { delegatedToolNames } from '../dist-electron/libs/runner/sdk/tool-grants.js';
import { buildSessionCapabilitiesReminder } from '../dist-electron/libs/runner/session-capabilities.js';
import { resolveSessionPermission } from '../dist-electron/libs/runtime-state.js';

function removalFixture() {
  const selected = { name: 'selected', command: 'fixture', args: [], enabled: true };
  const other = { ...selected, name: 'other', enabled: false };
  const state = { scope: 'account', api: {}, revision: 0, config: { revision: 'saved', servers: [selected, other] } };
  const writes = [];
  let authorized = true;
  const ports = {
    current: () => ({ ...state }),
    checkWindow: () => { if (!authorized) throw Error('WINDOW_CHANGED'); },
    persist: (scope, config) => { writes.push({ scope, config }); state.config = config; },
  };
  const revision = localMcpConfigView(state.scope, state.config).revision;
  return {
    other, state, writes,
    closeWindow: () => { authorized = false; },
    remove: (confirm, token = revision, name = 'selected') =>
      editLocalMcpConfig(token, ports, servers => removeLocalMcpEntry(servers, name, confirm)),
  };
}

test('local MCP removal names the exact entry, preserves cancellation, and updates only the current account', async () => {
  const f = removalFixture();
  assert.equal((await f.remove(async name => { assert.equal(name, 'selected'); return false; })).servers.length, 2);
  assert.deepEqual(f.writes, []);
  const result = await f.remove(async name => { assert.equal(name, 'selected'); return true; });
  assert.deepEqual(result.servers, [f.other]);
  assert.deepEqual(f.writes.map(write => write.scope), ['account']);
  await assert.rejects(f.remove(async () => assert.fail('stale revision must not prompt')), /LOCAL_MCP_CONFIGURATION_CHANGED/);
});

test('local MCP removal rejects missing targets and changes while the dialog is open', async () => {
  const missing = removalFixture();
  await assert.rejects(missing.remove(async () => assert.fail('missing entry must not prompt'), undefined, 'missing'), /LOCAL_MCP_SERVER_NOT_FOUND/);
  for (const change of [
    f => { f.state.scope = 'another-account'; },
    f => { f.state.revision++; },
    f => { f.state.config = { ...f.state.config, revision: 'superseded' }; },
    f => { f.closeWindow(); },
  ]) {
    const f = removalFixture();
    await assert.rejects(f.remove(async () => { change(f); return true; }), /LOCAL_MCP_CONFIGURATION_CHANGED|WINDOW_CHANGED/);
    assert.deepEqual(f.writes, []);
  }
});

test('local stdio respects a Standard-mode denial; discovery, call, and revocation are scoped to the turn', async () => {
  const home = await mkdtemp(join(tmpdir(), 'cowork-local-mcp-'));
  const cli = join(home, 'server.cjs');
  const marker = join(home, 'started');
  let turn;
  const oldEnv = process.env.COWORK_LOCAL_MCP_FIXTURE_SECRET;
  try {
    await writeFile(cli, `
      require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'started');
      const rl = require('node:readline').createInterface({ input: process.stdin });
      rl.on('line', line => {
        const msg = JSON.parse(line);
        if (msg.id === undefined) return;
        let result = {};
        if (msg.method === 'initialize') result = { protocolVersion: msg.params.protocolVersion, serverInfo: { name: 'fixture', version: '1' }, capabilities: { tools: {} } };
        if (msg.method === 'tools/list') result = { tools: [{ name: 'echo', inputSchema: { type: 'object' } }] };
        if (msg.method === 'tools/call') result = { content: [{ type: 'text', text: JSON.stringify({ input: msg.params.arguments, leaked: !!process.env.COWORK_LOCAL_MCP_FIXTURE_SECRET }) }] };
        console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
      });
    `);
    process.env.COWORK_LOCAL_MCP_FIXTURE_SECRET = 'must-not-reach-stdio';
    let revoke;
    const server = validateLocalMcpServer({ name: 'fixture', command: process.execPath, args: [cli], enabled: true });
    turn = new LocalMcpTurn({ servers: [server], assertCurrent() {}, onChange(listener) { revoke = listener; return () => {}; } });
    const grant = { pendingPermissions: new Map(), permissionGrants: { allowAll: false, allowedTools: new Set() } };
    let approvalId;
    const permission = createCanUseToolHandler(grant, id => { approvalId = id; }, 'standard');
    const signal = new AbortController().signal;
    const execute = async (name, input) => (await permission(name, input, signal)).behavior === 'allow' ? turn.run(name, input, signal) : null;
    await assert.rejects(readFile(marker), { code: 'ENOENT' });
    const denied = execute(LOCAL_MCP_LIST, { server: 'fixture' });
    grant.pendingPermissions.get(approvalId).resolve({ behavior: 'deny' });
    assert.equal(await denied, null);
    await assert.rejects(readFile(marker), { code: 'ENOENT' });
    const discovery = execute(LOCAL_MCP_LIST, { server: 'fixture' });
    grant.pendingPermissions.get(approvalId).resolve({ behavior: 'allow' });
    assert.equal(JSON.parse((await discovery).output).tools[0].name, 'echo');
    assert.equal(await readFile(marker, 'utf8'), 'started');
    const call = execute(LOCAL_MCP_CALL, { server: 'fixture', toolName: 'echo', args: { value: 7 } });
    grant.pendingPermissions.get(approvalId).resolve({ behavior: 'allow' });
    assert.deepEqual(JSON.parse(JSON.parse((await call).output).content[0].text), { input: { value: 7 }, leaked: false });
    revoke();
    assert.deepEqual(turn.names, []);
    await assert.rejects(turn.run(LOCAL_MCP_CALL, { server: 'fixture', toolName: 'echo', args: {} }, signal));
  } finally {
    if (oldEnv === undefined) delete process.env.COWORK_LOCAL_MCP_FIXTURE_SECRET;
    else process.env.COWORK_LOCAL_MCP_FIXTURE_SECRET = oldEnv;
    await turn?.close();
    await rm(home, { recursive: true, force: true });
  }
});

test('local MCP tools cannot be delegated or advertised by registered computers', () => {
  assert.equal(isDelegableDesktopTool(LOCAL_MCP_LIST), false);
  assert.deepEqual(delegatedToolNames(['Read', LOCAL_MCP_LIST, LOCAL_MCP_CALL]), ['Read']);
  const remote = buildSessionCapabilitiesReminder({ target: 'registered-computer', approvalMode: 'standard' });
  assert.doesNotMatch(remote, /LocalMcpListTools|LocalMcpCallTool/);
});

const localRequests = [
  [LOCAL_MCP_LIST, { server: 'fixture' }],
  [LOCAL_MCP_CALL, { server: 'fixture', toolName: 'echo', args: {} }],
];
const newApprovalSession = () => ({
  pendingPermissions: new Map(),
  permissionGrants: { allowAll: false, allowedTools: new Set() },
});

test('Full Access does not prompt for Local MCP runtime calls', async () => {
  const session = newApprovalSession();
  const permission = createCanUseToolHandler(session, () => assert.fail('unexpected approval prompt'), 'unrestricted');
  for (const [name, input] of localRequests) {
    assert.deepEqual(await permission(name, input), { behavior: 'allow' });
  }
  assert.equal(session.pendingPermissions.size, 0);
});

for (const mode of ['standard', 'acceptEdits', 'strict']) {
  test(`${mode} prompts for Local MCP by default and honors a normal per-tool grant`, async () => {
    const session = newApprovalSession();
    const requested = [];
    const permission = createCanUseToolHandler(session, (id, name) => requested.push({ id, name }), mode);
    for (const [name, input] of localRequests) {
      const waiting = permission(name, input);
      const request = requested.at(-1);
      assert.equal(request.name, name);
      assert.equal(resolveSessionPermission(session, request.id, { behavior: 'allow' }, 'tool'), true);
      assert.deepEqual(await waiting, { behavior: 'allow' });
      assert.deepEqual(await permission(name, input), { behavior: 'allow' });
    }
    assert.deepEqual(requested.map(request => request.name), [LOCAL_MCP_LIST, LOCAL_MCP_CALL]);
  });
}

test('normal session approval covers waiting and future Local MCP calls', async () => {
  const resolved = [];
  const map = new Map(['Read', LOCAL_MCP_CALL, LOCAL_MCP_LIST, 'AskUserQuestion'].map(toolName => [toolName, {
    toolName, resolve: () => resolved.push(toolName),
  }]));
  const session = { ...newApprovalSession(), pendingPermissions: map };
  resolveSessionPermission(session, 'Read', { behavior: 'allow' }, 'session');
  assert.deepEqual(resolved, ['Read', LOCAL_MCP_CALL, LOCAL_MCP_LIST]);
  const permission = createCanUseToolHandler(session, () => assert.fail('session grant must not prompt'), 'strict');
  for (const [name, input] of localRequests) {
    assert.deepEqual(await permission(name, input), { behavior: 'allow' });
  }
});
