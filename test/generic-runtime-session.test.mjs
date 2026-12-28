import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { ServerAgentSession } from '../dist-electron/libs/runner/server-agent-session.js';
import {
  ProviderDispatchedSession,
  RuntimeSessionFactories,
} from '../dist-electron/libs/runner/provider-session.js';
import {
  getOwnedRuntimeSessions,
  releaseServerSession,
} from '../dist-electron/libs/runner/runtime-session-ownership.js';

const connection = '11111111-1111-4111-8111-111111111111';
const targetFor = (provider) => ({
  agentId: 'agent-existing',
  executionProvider: provider,
  connectionId: connection,
  requestedConnectionId: 'organization-default',
  configurationRevision: 1,
  model: 'fixture-model',
  runtime: { enabled: true, desktopTransport: 'server' },
});
const gate = () => {
  let resolve;
  const promise = new Promise((yes) => {
    resolve = yes;
  });
  return { resolve, promise };
};
async function fixture(t, provider, { eof = false } = {}) {
  const target = targetFor(provider),
    conversationId = `conv-${provider}`;
  let active = true,
    verified = false,
    modelRequests = 0,
    stopRequests = 0,
    terminalWritten = false,
    turnId;
  const finish = gate();
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    if (req.url === '/agent-registry/conversations/prepare') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ...target, conversationId }));
      return;
    }
    if (req.url === '/agents/respond/stop') {
      stopRequests++;
      assert.equal(body.clientTurnId, turnId);
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          clientTurnId: turnId,
          status: verified ? 'stop_verified' : 'stop_unverified',
          verified,
        }),
      );
      return;
    }
    if (req.url !== '/agents/respond/stream') {
      res.writeHead(404).end();
      return;
    }
    modelRequests++;
    turnId = body.clientTurnId;
    assert.equal(body.agentId, target.agentId);
    assert.equal(body.connectionId, connection);
    assert.equal(body.conversationId, conversationId);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    let sequence = 0;
    const emit = (event, data) =>
      res.write(
        `event: ${event}\ndata: ${JSON.stringify({ ...data, agentId: target.agentId, conversationId, requestId: 'fixture-request', sequence: ++sequence })}\n\n`,
      );
    emit('started', {});
    emit('assistant_delta', { text: 'First' });
    if (eof) {
      res.end();
      return;
    }
    await finish.promise;
    terminalWritten = true;
    emit('assistant_delta', { text: ' second' });
    emit('completed', { result: { assistantText: 'First second', conversationId } });
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    finish.resolve();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const assertCurrent = () => {
    if (!active) throw Error('FIXTURE_ACTOR_CHANGED');
  };
  const api = {
    apiBaseUrl: base,
    assertCurrent,
    open: async (path, options = {}) => {
      assertCurrent();
      const response = await fetch(base + path, {
        method: options.method || 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: options.signal,
      });
      assertCurrent();
      if (!response.ok) throw Error(`HTTP_${response.status}`);
      return response;
    },
    request: async function (path, options) {
      return (await this.open(path, options)).json();
    },
  };
  const session = new ServerAgentSession({
    api,
    target,
    accountScopeKey: 'fixture-actor',
    permissionMode: 'unrestricted',
    assertCurrent,
    readmit: async () => target,
  });
  t.after(() => releaseServerSession(session));
  return {
    target,
    session,
    finish,
    api,
    conversationId,
    get modelRequests() {
      return modelRequests;
    },
    get stopRequests() {
      return stopRequests;
    },
    get terminalWritten() {
      return terminalWritten;
    },
    verify: () => {
      verified = true;
    },
    changeActor: () => {
      active = false;
    },
  };
}

for (const provider of ['vendor-one', 'vendor-two'])
  test(`${provider}: one shared server session streams before completion and preserves canonical identity`, async (t) => {
    const f = await fixture(t, provider);
    const initialized = await f.session.initialize();
    assert.equal(initialized.agentId, 'agent-existing');
    assert.equal(initialized.conversationId, f.conversationId);
    await f.session.send('Synthetic request');
    const iterator = f.session.stream();
    const first = await iterator.next();
    assert.equal(first.value.type, 'assistant');
    assert.equal(first.value.content, 'First');
    assert.equal(f.terminalWritten, false);
    f.finish.resolve();
    const rest = [];
    for await (const value of { [Symbol.asyncIterator]: () => iterator }) rest.push(value);
    assert.equal(rest.at(-1).type, 'result');
    assert.equal(rest.at(-1).success, true);
    assert.equal(rest.at(-1).result, 'First second');
    assert.equal(f.modelRequests, 1);
    f.session.close();
  });
test('truncated SSE never becomes success, is not replayed, and keeps its exact Stop owner until verification', async (t) => {
  const f = await fixture(t, 'vendor-one', { eof: true });
  await f.session.send('Synthetic request');
  const values = [];
  for await (const value of f.session.stream()) values.push(value);
  assert.equal(values.at(-1).success, false);
  assert.equal(f.modelRequests, 1);
  await assert.rejects(f.session.abort(), /UNVERIFIED/);
  assert(getOwnedRuntimeSessions(f.conversationId).includes(f.session));
  f.verify();
  await f.session.abort();
  assert(!getOwnedRuntimeSessions(f.conversationId).includes(f.session));
  assert.equal(f.modelRequests, 1);
});
test('actor changes do not submit Stop under the replacement user', async (t) => {
  const f = await fixture(t, 'vendor-one', { eof: true });
  await f.session.send('Synthetic request');
  for await (const _value of f.session.stream()) {
  }
  f.changeActor();
  await assert.rejects(f.session.abort(), /ACTOR_CHANGED/);
  assert.equal(f.stopRequests, 0);
});
test('verified Stop settles an active stream without reclassifying it as an unknown failure', async (t) => {
  const f = await fixture(t, 'vendor-one');
  await f.session.send('Synthetic request');
  const iterator = f.session.stream();
  assert.equal((await iterator.next()).value.content, 'First');
  f.verify();
  await f.session.abort();
  const rest = [];
  for await (const value of { [Symbol.asyncIterator]: () => iterator }) rest.push(value);
  assert.equal(rest.at(-1).stopReason, 'cancelled');
  assert(!rest.some((v) => v.type === 'error'));
  assert(!getOwnedRuntimeSessions(f.conversationId).includes(f.session));
  assert.equal(f.modelRequests, 1);
});
test('unsupported interactive permission mode fails before any server/model submission', async (t) => {
  const f = await fixture(t, 'vendor-one');
  const session = new ServerAgentSession({
    api: f.api,
    target: f.target,
    accountScopeKey: 'fixture',
    permissionMode: 'strict',
    assertCurrent: () => {},
    readmit: async () => f.target,
  });
  await assert.rejects(session.initialize(), /APPROVAL_TRANSPORT_UNAVAILABLE/);
  assert.equal(f.modelRequests, 0);
});
test('resume routes through metadata owner, not stale agent hint or ID prefixes', async () => {
  const target = {
    ...targetFor('vendor-one'),
    agentId: 'agent-actual-owner',
    conversationId: 'conv-existing',
    runtime: { enabled: true, desktopTransport: 'fixture-transport' },
  };
  const calls = [];
  const api = {
    apiBaseUrl: 'https://fixture.invalid',
    request: async (path, options) => {
      calls.push({ path, body: options.body });
      return target;
    },
  };
  const factories = new RuntimeSessionFactories();
  let created = 0;
  factories.register('fixture-transport', () => {
    created++;
    return {
      agentId: target.agentId,
      conversationId: target.conversationId,
      initialize: async () => ({
        type: 'init',
        agentId: target.agentId,
        conversationId: target.conversationId,
        sessionId: target.conversationId,
        model: 'fixture',
      }),
      send: async () => {},
      stream: async function* () {},
      abort: async () => {},
    };
  });
  const session = new ProviderDispatchedSession(
    {
      conversationId: 'conv-existing',
      agentScopeHint: 'agent-stale-hint',
      scope: {
        key: 'fixture',
        config: { baseURL: 'https://fixture.invalid/letta/runtime' },
        assertCurrent: () => {},
      },
    },
    factories,
    { api, assertCurrent: () => {} },
  );
  assert.equal((await session.initialize()).agentId, 'agent-actual-owner');
  assert.equal(created, 1);
  assert.equal(calls[0].path, '/agent-registry/conversation-target');
  assert.equal(calls[0].body.agentId, 'agent-stale-hint');
});
test('explicit automation agent mismatch fails before creating a runtime session', async () => {
  const target = {
    ...targetFor('vendor-one'),
    agentId: 'agent-actual-owner',
    conversationId: 'conv-existing',
    runtime: { enabled: true, desktopTransport: 'fixture' },
  };
  const api = { apiBaseUrl: 'https://fixture.invalid', request: async () => target };
  const factories = new RuntimeSessionFactories();
  let created = 0;
  factories.register('fixture', () => {
    created++;
    throw Error('must not create');
  });
  const session = new ProviderDispatchedSession(
    {
      agentId: 'agent-expected',
      conversationId: 'conv-existing',
      scope: {
        key: 'fixture',
        config: { baseURL: 'https://fixture.invalid/letta/runtime' },
        assertCurrent: () => {},
      },
    },
    factories,
    { api, assertCurrent: () => {} },
  );
  await assert.rejects(session.initialize(), /OWNER_CHANGED/);
  assert.equal(created, 0);
});

test('an exact, previously admitted native chat needs no registry requests on resume', async () => {
  const conversationId = 'conv-bound-native-fixture';
  const paths = [], submissions = [];
  let rejectBoundRead = false, advertise = true;
  const api = { apiBaseUrl: 'https://fixture.invalid', request: async (path, options) => {
    paths.push(path);
    return {
      ...targetFor('letta'), conversationId, requestedConnectionId: options.body.connectionId,
      connectionId: options.body.connectionId === 'organization-default' ? connection : options.body.connectionId,
      runtime: { enabled: true, desktopTransport: 'letta-native' },
      ...(advertise ? { nativeConversationAdmission: 'v1' } : {}),
    };
  } };
  const factories = new RuntimeSessionFactories();
  factories.register('letta-native', ({ target, settings }) => ({
    initialize: async () => {
      if (rejectBoundRead) {
        assert.equal(settings.requireNativeConversationAdmission, true);
        throw Error('Fixture: connection revoked');
      }
      return { type: 'init', agentId: target.agentId, conversationId, sessionId: conversationId, model: 'fixture' };
    },
    send: async (text) => { submissions.push([target.connectionId, text, settings.requireNativeConversationAdmission]); },
    stream: async function* () {}, abort: async () => {},
  }));
  const open = (key, connectionId) => new ProviderDispatchedSession({ conversationId,
    lettaConnectionId: connectionId, agentScopeHint: 'agent-existing',
    scope: { key, config: { source: 'vera', baseURL: api.apiBaseUrl + '/letta/runtime' }, assertCurrent() {} },
  }, factories, { api, assertCurrent() {} });
  await open('actor-one', connection).send('first');
  await open('actor-one', connection).send('repeat');
  assert.deepEqual(paths, ['/agent-registry/conversation-target']);
  assert.deepEqual(submissions, [[connection, 'first', false], [connection, 'repeat', true]]);
  rejectBoundRead = true;
  await assert.rejects(open('actor-one', connection).send('do not send'), /connection revoked/);
  assert.equal(paths.length, 1, 'no retry through a different route on failure');
  assert.equal(submissions.length, 2);
  rejectBoundRead = false;
  await open('actor-one', connection).send('must resolve after failure');
  await open('actor-two', connection).send('must resolve for a different scope');
  await open('actor-one', '22222222-2222-4222-8222-222222222222').send('must resolve for a different connection');
  await open('actor-one', undefined).send('must resolve the default');
  await open('actor-one', undefined).send('default remains mutable');
  advertise = false;
  await open('older-server-scope', connection).send('older server first turn');
  await open('older-server-scope', connection).send('older server repeat turn');
  assert.deepEqual(paths, Array(8).fill('/agent-registry/conversation-target'));
});
