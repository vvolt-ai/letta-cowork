import test from 'node:test';
import assert from 'node:assert/strict';
import { RuntimeSecretCache, logRuntimeSecretEvent } from '../dist-electron/api/client/runtime-secret-cache.js';
import { VeraCoworkApiClient } from '../dist-electron/api/client/letta-client.js';
import { RuntimeSecretKeychain } from '../dist-electron/api/client/runtime-secret-keychain.js';
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };

async function captureDiagnostics(work) {
  const original = console.log, events = [];
  console.log = (prefix, payload) => {
    if (prefix === '[runtime-secrets]') events.push(JSON.parse(payload));
    else original(prefix, payload);
  };
  try { await work(events); } finally { console.log = original; }
}
test('diagnostics prove miss/fetch then hit without a second request and explain invalidation', async () => {
  await captureDiagnostics(async events => {
    const cache = new RuntimeSecretCache(); let calls = 0;
    const traceId = '11111111-1111-4111-8111-111111111111';
    const load = async () => { calls++; return { PRIVATE_FIXTURE_NAME: 'private-fixture-value' }; };
    await cache.get('private-actor-context', 'private-agent-and-connection', load, { traceId });
    await cache.get('private-actor-context', 'private-agent-and-connection', load, { traceId });
    cache.clear('auth_context_changed');
    assert.equal(calls, 1);
    assert.deepEqual(events.map(x => x.event), ['cache_created', 'cache_miss', 'fetch_started', 'fetch_succeeded', 'cache_hit', 'cache_cleared']);
    const miss = events.find(x => x.event === 'cache_miss'), hit = events.find(x => x.event === 'cache_hit');
    assert.equal(miss.cacheId, hit.cacheId); assert.equal(miss.entryId, hit.entryId);
    assert.equal(hit.traceId, traceId); assert.equal(events.at(-1).reason, 'auth_context_changed');
    assert(events.find(x => x.event === 'fetch_succeeded').durationMs >= 0);
    assert(!/PRIVATE_FIXTURE_NAME|private-fixture-value|private-actor-context|private-agent-and-connection/.test(JSON.stringify(events)));
  });
});
test('joined diagnostics correlate two request traces to one fetch', async () => {
  await captureDiagnostics(async events => {
    const cache = new RuntimeSecretCache(), pending = deferred();
    const first = cache.get('actor', 'agent', async () => pending.promise, { traceId: '11111111-1111-4111-8111-111111111111' });
    const second = cache.get('actor', 'agent', async () => { throw Error('unexpected second fetch'); }, { traceId: '22222222-2222-4222-8222-222222222222' });
    pending.resolve({}); await Promise.all([first, second]);
    assert.equal(events.filter(x => x.event === 'fetch_started').length, 1);
    const miss = events.find(x => x.event === 'cache_miss'), joined = events.find(x => x.event === 'cache_joined');
    assert.equal(miss.entryId, joined.entryId); assert.notEqual(miss.traceId, joined.traceId);
    cache.clear();
  });
});
test('failed-fetch diagnostics omit raw errors and reject unexpected diagnostic fields', async () => {
  await captureDiagnostics(async events => {
    const cache = new RuntimeSecretCache();
    await assert.rejects(cache.get('actor', 'agent', async () => { throw Error('PRIVATE_FIXTURE_ERROR_BODY'); }));
    assert.equal(events.find(x => x.event === 'fetch_failed').reason, 'read_failed');
    logRuntimeSecretEvent('cache_hit', { reason: 'PRIVATE_REASON', cacheId: 'PRIVATE_ACCOUNT', traceId: 'PRIVATE_TRACE', secret: 'PRIVATE_VALUE' });
    assert.deepEqual(events.at(-1), { event: 'cache_hit' });
    const before = events.length; logRuntimeSecretEvent('PRIVATE_EVENT'); assert.equal(events.length, before);
    assert(!JSON.stringify(events).includes('PRIVATE_')); cache.clear();
  });
});
test('a broken diagnostic sink never breaks cache reuse', async () => {
  const original = console.log; let calls = 0;
  console.log = () => { throw Error('synthetic logging failure'); };
  try {
    const cache = new RuntimeSecretCache();
    const load = async () => { calls++; return {}; };
    await cache.get('actor', 'agent', load); await cache.get('actor', 'agent', load);
    assert.equal(calls, 1); cache.clear();
  } finally { console.log = original; }
});
test('successful environments and empty results are fetched once and caller mutations cannot poison RAM', async () => {
  for (const value of [{ FIXTURE: 'synthetic value' }, {}]) {
    const cache = new RuntimeSecretCache(), outcomes = []; let calls = 0;
    const load = async () => { calls++; return value; };
    const first = await cache.get('actor', 'agent', load, { onOutcome: x => outcomes.push(x) });
    first.FIXTURE = 'changed by caller';
    assert.deepEqual(await cache.get('actor', 'agent', load, { onOutcome: x => outcomes.push(x) }), value);
    assert.equal(calls, 1); assert.deepEqual(outcomes, ['miss', 'hit']); cache.clear();
  }
});
test('concurrent callers share a load and cancelling one wait does not cancel another', async () => {
  const cache = new RuntimeSecretCache(), pending = deferred(), controller = new AbortController(); let calls = 0, sharedSignal;
  const load = async signal => { calls++; sharedSignal = signal; return pending.promise; };
  const first = cache.get('actor', 'agent', load, { signal: controller.signal });
  const rejected = assert.rejects(first, /cancel fixture/);
  const second = cache.get('actor', 'agent', load);
  controller.abort(Error('cancel fixture')); await rejected; await tick();
  assert.equal(sharedSignal.aborted, false); pending.resolve({ FIXTURE: 'synthetic value' });
  assert.deepEqual(await second, { FIXTURE: 'synthetic value' }); assert.equal(calls, 1); cache.clear();
});
test('failures and malformed results are not cached', async () => {
  const cache = new RuntimeSecretCache(); let calls = 0;
  await assert.rejects(cache.get('actor', 'agent', async () => { calls++; throw Error('synthetic read failure'); }));
  await assert.rejects(cache.get('actor', 'agent', async () => ({ INVALID: 42 })), /ENV_INVALID/);
  assert.deepEqual(await cache.get('actor', 'agent', async () => { calls++; return {}; }), {});
  assert.equal(calls, 2); cache.clear();
});
test('shared read deadline rejects hung loads and late results cannot refill the cache', async () => {
  const cache = new RuntimeSecretCache(15), pending = deferred(), keepAlive = setTimeout(() => {}, 2000);
  try {
    await assert.rejects(cache.get('actor', 'agent', async () => pending.promise), /timeout/i);
    pending.resolve({ OLD: 'late synthetic fixture' }); await tick();
    assert.deepEqual(await cache.get('actor', 'agent', async () => ({ NEW: 'synthetic fixture' })), { NEW: 'synthetic fixture' });
  } finally { clearTimeout(keepAlive); cache.clear(); }
});
test('invalidation rejects pending readers and an old finalizer cannot delete a replacement entry', async () => {
  const cache = new RuntimeSecretCache(), pending = deferred();
  const first = cache.get('actor', 'agent', async () => pending.promise);
  const rejected = assert.rejects(first, /INVALIDATED/); await tick(); cache.clear();
  const next = await cache.get('actor', 'agent', async () => ({ NEW: 'synthetic fixture' }));
  await rejected; pending.resolve({ OLD: 'synthetic fixture' }); await tick();
  assert.deepEqual(await cache.get('actor', 'agent', async () => { throw Error('unexpected reload'); }), next); cache.clear();
});
test('actor changes and agent keys remain isolated; bounded LRU evicts without stale fallback', async () => {
  const cache = new RuntimeSecretCache(10000, 2); let calls = 0;
  const load = async () => ({ VERSION: String(++calls) });
  await cache.get('actor-a', 'agent-a', load); await cache.get('actor-a', 'agent-b', load);
  assert.deepEqual(await cache.get('actor-a', 'agent-a', load), { VERSION: '1' });
  await cache.get('actor-a', 'agent-c', load); await cache.get('actor-a', 'agent-b', load);
  assert.equal(calls, 4); await cache.get('actor-b', 'agent-a', load); assert.equal(calls, 5); cache.clear();
});
function clientFixture() {
  // No constructor: never touch credential files, shell env or a real endpoint.
  const client = Object.create(VeraCoworkApiClient.prototype), calls = [];
  Object.assign(client, { baseUrl: 'https://fixture.invalid', authGeneration: 0, tokens: {
    accessToken: 'synthetic-access', user: { id: 'fixture-user', email: 'fixture@example.invalid', organizationId: 'fixture-org', role: 'member' },
  } });
  client.lastAuthIdentity = client.authIdentity();
  client.saveTokens = () => client.fenceAuthIdentity();
  client.clearTokens = () => client.resetAuthState();
  client.request = async (path, options) => { calls.push({ path, options }); return path.endsWith('/runtime-env') ? { env: { FIXTURE: 'synthetic value' } } : {}; };
  return { client, calls, count: () => calls.filter(x => x.path.endsWith('/runtime-env')).length };
}
test('API reuses values across logical turns while agent/connection changes fetch separately', async () => {
  const f = clientFixture();
  const first = await f.client.getAgentSecretRuntimeEnv('agent-a');
  await f.client.getAgentSecretRuntimeEnv('agent-a'); assert.equal(f.count(), 1);
  first.FIXTURE = 'caller mutation'; assert.equal((await f.client.getAgentSecretRuntimeEnv('agent-a')).FIXTURE, 'synthetic value');
  await f.client.getAgentSecretRuntimeEnv('agent-b');
  await f.client.getAgentSecretRuntimeEnv('agent-a', { connectionId: 'another-account' }); assert.equal(f.count(), 3);
  assert.deepEqual(f.calls[0].options.body, { agentId: 'agent-a' }); f.client.runtimeSecretEnvCache.clear();
});
test('same-principal token rotation reuses cache; logout, login, retirement and role/org changes do not', async () => {
  const f = clientFixture();
  await f.client.getAgentSecretRuntimeEnv('agent');
  f.client.tokens.accessToken = 'synthetic-refreshed-access';
  await f.client.getAgentSecretRuntimeEnv('agent'); assert.equal(f.count(), 1);
  f.client.tokens.user.organizationId = 'another-org'; f.client.saveTokens();
  await f.client.getAgentSecretRuntimeEnv('agent'); assert.equal(f.count(), 2);
  f.client.tokens.user.role = 'owner'; await f.client.getAgentSecretRuntimeEnv('agent'); assert.equal(f.count(), 3);
  const login = { accessToken: 'synthetic-login', refreshToken: 'synthetic-refresh', expiresIn: 3600, user: { ...f.client.currentUser } };
  f.client.applyAuthResponse(login);
  await f.client.getAgentSecretRuntimeEnv('agent'); assert.equal(f.count(), 4);
  f.client.clearTokens(); assert.equal(f.client.runtimeSecretEnvCache.entries.size, 0);
  f.client.applyAuthResponse(login);
  await f.client.getAgentSecretRuntimeEnv('agent'); assert.equal(f.count(), 5);
  f.client.retireAuthenticationContext(); assert.equal(f.client.runtimeSecretEnvCache.entries.size, 0);
});
test('client replacement never reuses another instance cache', async () => {
  const first = clientFixture(), second = clientFixture();
  await first.client.getAgentSecretRuntimeEnv('agent'); await second.client.getAgentSecretRuntimeEnv('agent');
  assert.equal(first.count(), 1); assert.equal(second.count(), 1);
  first.client.runtimeSecretEnvCache.clear(); second.client.runtimeSecretEnvCache.clear();
});
test('API mirrors a verified fresh read once and removes the old Keychain scope when the user changes', async () => {
  const f = clientFixture(), writes = [];
  f.client.runtimeSecretKeychain = new RuntimeSecretKeychain(async (op, account, bytes) => {
    writes.push({ op, account, value: bytes ? JSON.parse(bytes.toString()) : undefined });
  });
  await f.client.getAgentSecretRuntimeEnv('agent-a');
  await f.client.getAgentSecretRuntimeEnv('agent-a');
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].value, { FIXTURE: 'synthetic value' });
  f.client.tokens.user.id = 'changed-fixture-user';
  f.client.saveTokens();
  await f.client.getAgentSecretRuntimeEnv('agent-a');
  assert.deepEqual(writes.map(entry => entry.op), ['store', 'remove', 'store']);
  assert.equal(writes[0].account, writes[1].account);
  assert.notEqual(writes[0].account, writes[2].account);
});
test('Keychain failure has no bearing on chat credentials and raw errors are not logged', async () => {
  await captureDiagnostics(async events => {
    const f = clientFixture();
    f.client.runtimeSecretKeychain = new RuntimeSecretKeychain(async () => { throw Error('PRIVATE_FIXTURE_ERROR'); });
    assert.deepEqual(await f.client.getAgentSecretRuntimeEnv('agent-a'), { FIXTURE: 'synthetic value' });
    await tick();
    assert(events.some(entry => entry.event === 'keychain_store_failed'));
    assert(!JSON.stringify(events).includes('PRIVATE_FIXTURE_ERROR'));
  });
});
test('secret create/update/delete/list refresh invalidate cache even when a mutation has uncertain failure', async () => {
  for (const operation of [c => c.upsertAgentSecret({ name: 'FIXTURE', value: 'synthetic value' }), c => c.deleteAgentSecret('fixture-id'), c => c.listAgentSecrets()]) {
    const f = clientFixture(); await f.client.getAgentSecretRuntimeEnv('agent'); await operation(f.client);
    await f.client.getAgentSecretRuntimeEnv('agent'); assert.equal(f.count(), 2);
    const original = f.client.request; f.client.request = async (path, options) => { if (!path.endsWith('/runtime-env')) throw Error('synthetic uncertain mutation'); return original(path, options); };
    await assert.rejects(operation(f.client)); await f.client.getAgentSecretRuntimeEnv('agent'); assert.equal(f.count(), 3);
    f.client.runtimeSecretEnvCache.clear();
  }
});
test('late API response after actor changes is rejected and never cached', async () => {
  const f = clientFixture(), pending = deferred(); f.client.request = async () => pending.promise;
  const writes = [];
  f.client.runtimeSecretKeychain = new RuntimeSecretKeychain(async op => { writes.push(op); });
  const first = f.client.getAgentSecretRuntimeEnv('agent'), rejected = assert.rejects(first, /AUTH_STATE_CHANGED|INVALIDATED/);
  await tick(); f.client.tokens.user.id = 'new-fixture-user'; f.client.saveTokens();
  pending.resolve({ env: { OLD: 'synthetic value' } }); await rejected;
  assert.equal(f.client.runtimeSecretEnvCache.entries.size, 0);
  assert(!writes.includes('store'));
});
test('a cache hit cannot return credentials across an actor switch in the same microtask window', async () => {
  const f = clientFixture();
  await f.client.getAgentSecretRuntimeEnv('agent');
  const hit = f.client.getAgentSecretRuntimeEnv('agent');
  f.client.tokens.user.id = 'changed-fixture-user'; f.client.saveTokens();
  await assert.rejects(hit, /API_AUTH_STATE_CHANGED/);
  assert.equal(f.client.runtimeSecretEnvCache.entries.size, 0);
});
test('already-cancelled callers do not start a load or disturb a valid cache', async () => {
  const cache = new RuntimeSecretCache(), controller = new AbortController(); controller.abort(); let calls = 0;
  await assert.rejects(cache.get('actor', 'agent', async () => { calls++; return {}; }, { signal: controller.signal }));
  assert.equal(calls, 0); cache.clear();
});
