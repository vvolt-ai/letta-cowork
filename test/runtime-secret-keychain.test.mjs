import assert from 'node:assert/strict';
import test from 'node:test';
import { RuntimeSecretKeychain } from '../dist-electron/api/client/runtime-secret-keychain.js';

const scope = { server: 'https://vera.fixture.invalid', userId: 'fixture-user', organizationId: 'fixture-tenant' };
const tick = () => new Promise(resolve => setImmediate(resolve));

test('writes only eligible application secrets to an opaque server/user/org account', async () => {
  const writes = [];
  const store = new RuntimeSecretKeychain(async (op, account, bytes) => {
    writes.push({ op, account, value: bytes ? JSON.parse(bytes.toString()) : undefined });
  });
  store.store(scope, { EXAMPLE_KEY: 'synthetic credential', HOME: 'blocked', LETTA_CONTROL: 'blocked' }, () => true);
  store.store({ ...scope, server: scope.server + '/' }, {}, () => true);
  store.store({ ...scope, userId: 'another-user' }, { EXAMPLE_KEY: 'synthetic second' }, () => true);
  store.store({ ...scope, organizationId: 'another-org' }, { EXAMPLE_KEY: 'synthetic third' }, () => true);
  await tick();
  const first = writes.find(entry => entry.value?.EXAMPLE_KEY === 'synthetic credential');
  assert.match(first.account, /^[a-f0-9]{64}$/);
  assert.deepEqual(first.value, { EXAMPLE_KEY: 'synthetic credential' });
  assert.deepEqual(writes.find(entry => entry.op === 'remove'), { op: 'remove', account: first.account, value: undefined });
  assert.equal(new Set(writes.map(entry => entry.account)).size, 3);
});

test('logout removes an in-flight snapshot after the write and discards queued old values', async () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const writes = [];
  let current = true;
  const store = new RuntimeSecretKeychain(async (op, account, bytes) => {
    writes.push({ op, account, bytes });
    if (op === 'store') await pending;
  });
  store.store(scope, { EXAMPLE_KEY: 'synthetic first' }, () => current);
  store.store(scope, { EXAMPLE_KEY: 'synthetic queued' }, () => current);
  current = false;
  store.invalidate(scope);
  store.store(scope, { EXAMPLE_KEY: 'synthetic late' }, () => current);
  assert.deepEqual(writes.map(entry => entry.op), ['store']);
  release();
  await tick();
  assert.deepEqual(writes.map(entry => entry.op), ['store', 'remove']);
  assert.equal(writes[0].account, writes[1].account);
  assert(writes[0].bytes.every(byte => byte === 0));
});

test('malformed, non-HTTPS, and stale snapshots cannot call the Keychain helper', async () => {
  let count = 0;
  const store = new RuntimeSecretKeychain(async () => { count++; });
  store.store(scope, { EXAMPLE_KEY: 'synthetic\0invalid' }, () => true);
  store.store({ ...scope, server: 'http://vera.fixture.invalid' }, { EXAMPLE_KEY: 'synthetic insecure' }, () => true);
  store.store(scope, { EXAMPLE_KEY: 'synthetic stale' }, () => false);
  await tick();
  assert.equal(count, 0);
});
