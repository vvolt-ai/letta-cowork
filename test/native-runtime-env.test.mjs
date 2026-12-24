import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import {
  snapshotNativeRuntimeEnv,
  nativeRuntimeEnvBoundary,
} from '../dist-electron/services/letta-runtime/native-runtime-env.js';
import { desktopNativeEnvironment } from '../dist-electron/services/letta-runtime/native-host.js';
import { redactSecretText } from '../dist-electron/services/client-tools/runners/_shared/secret-redaction.js';

test('application secret snapshot is immutable and does not change ambient env', () => {
  const before = process.env.SHIPMENT_TRACKER_TOKEN,
    input = { SHIPMENT_TRACKER_TOKEN: 'synthetic-tracker-fixture' };
  const snapshot = snapshotNativeRuntimeEnv(input);
  input.SHIPMENT_TRACKER_TOKEN = 'changed-fixture';
  assert.equal(snapshot.SHIPMENT_TRACKER_TOKEN, 'synthetic-tracker-fixture');
  assert(Object.isFrozen(snapshot));
  assert.equal(process.env.SHIPMENT_TRACKER_TOKEN, before);
});
test('native child receives only explicit application credentials and keeps host/relay ownership', () => {
  const input = {
    SHIPMENT_TRACKER_TOKEN: 'synthetic-tracker-fixture',
    LETTA_API_KEY: 'wrong-relay',
    LETTA_BASE_URL: 'https://wrong.invalid',
    HOME: '/wrong',
    XDG_CONFIG_HOME: '/wrong',
    APPDATA: '/wrong',
    PATH: '/wrong',
    AGENT_ID: 'wrong-agent',
    MEMORY_DIR: '/wrong',
    NODE_OPTIONS: '--inspect',
    LD_PRELOAD: '/wrong',
    HTTP_PROXY: 'https://wrong.invalid',
    LETTA_MEMFS_BASE_URL: 'https://wrong.invalid',
    LETTA_MEMFS_GIT_PROXY_BASE_URL: 'https://wrong.invalid',
  };
  const env = desktopNativeEnvironment(
    '/owned-home',
    'http://127.0.0.1:1234',
    'synthetic-relay',
    true,
    input,
  );
  assert.equal(env.SHIPMENT_TRACKER_TOKEN, input.SHIPMENT_TRACKER_TOKEN);
  assert.equal(env.HOME, '/owned-home');
  assert.equal(env.LETTA_API_KEY, 'synthetic-relay');
  assert.equal(env.LETTA_BASE_URL, 'http://127.0.0.1:1234');
  assert.equal(env.LETTA_MEMFS_BASE_URL, 'https://api.letta.com');
  assert.equal(env.LETTA_MEMFS_GIT_PROXY_BASE_URL, 'http://127.0.0.1:1234');
  for (const key of [
    'AGENT_ID',
    'MEMORY_DIR',
    'NODE_OPTIONS',
    'LD_PRELOAD',
    'HTTP_PROXY',
    'XDG_CONFIG_HOME',
    'APPDATA',
  ])
    assert.equal(env[key], undefined);
  assert.notEqual(env.PATH, '/wrong');
  assert.equal(
    redactSecretText(JSON.stringify(env), [input.SHIPMENT_TRACKER_TOKEN]).includes(
      input.SHIPMENT_TRACKER_TOKEN,
    ),
    false,
  );
});
test('worker boundary changes on rotation or removal, is order independent and never contains a value', () => {
  const first = { SHIPMENT_TRACKER_TOKEN: 'synthetic-one', SECOND_KEY: 'synthetic-two' };
  const boundary = nativeRuntimeEnvBoundary(first);
  assert.equal(
    boundary,
    nativeRuntimeEnvBoundary({
      SECOND_KEY: first.SECOND_KEY,
      SHIPMENT_TRACKER_TOKEN: first.SHIPMENT_TRACKER_TOKEN,
    }),
  );
  assert.notEqual(
    boundary,
    nativeRuntimeEnvBoundary({ ...first, SHIPMENT_TRACKER_TOKEN: 'synthetic-rotated' }),
  );
  assert.notEqual(boundary, nativeRuntimeEnvBoundary({ SECOND_KEY: first.SECOND_KEY }));
  assert.equal(nativeRuntimeEnvBoundary(), nativeRuntimeEnvBoundary({}));
  assert(!boundary.includes('synthetic'));
});
test('the login home can be shared without sharing Letta state or changing relay ownership', () => {
  const profile = '/fixture/private-worker';
  const login = '/fixture/login-home';
  const env = desktopNativeEnvironment(profile, 'http://127.0.0.1:1234', 'synthetic-relay', true, {
    HOME: '/not-the-login-home', LETTA_CONFIG_DIR: '/not-the-profile', GIT_CONFIG_GLOBAL: '/not-the-git-config',
    SHIPMENT_TRACKER_TOKEN: 'synthetic-tracker-fixture',
  }, login);
  assert.equal(env.HOME, login);
  assert.equal(env.USERPROFILE, login);
  assert.equal(env.LETTA_CONFIG_DIR, join(profile, '.letta'));
  assert.equal(env.GIT_CONFIG_GLOBAL, join(profile, '.gitconfig'));
  assert.equal(env.LETTA_API_KEY, 'synthetic-relay');
  assert.equal(env.SHIPMENT_TRACKER_TOKEN, 'synthetic-tracker-fixture');
});
test('invalid names, NUL, oversized values and ambiguous case fail without disclosing input', () => {
  for (const input of [
    { 'BAD-NAME': 'synthetic-private' },
    { KEY: 'synthetic-private\0' },
    { KEY: 'x'.repeat(65536) },
    { key: 'a', KEY: 'b' },
  ]) {
    assert.throws(
      () => snapshotNativeRuntimeEnv(input),
      (error) => error.message === 'SDK_NATIVE_RUNTIME_ENV_INVALID',
    );
  }
});
test('a real spawned command sees the scoped token without printing it or adding it to argv', () => {
  const env = desktopNativeEnvironment(
    '/owned-home',
    'http://127.0.0.1:1234',
    'synthetic-relay',
    false,
    { SHIPMENT_TRACKER_TOKEN: 'synthetic-command-fixture' },
  );
  const child = spawnSync(
    process.execPath,
    ['-e', 'console.log(JSON.stringify({present: Boolean(process.env.SHIPMENT_TRACKER_TOKEN)}))'],
    { env, encoding: 'utf8', timeout: 10000 },
  );
  assert.equal(child.status, 0);
  assert.deepEqual(JSON.parse(child.stdout), { present: true });
  assert(!child.stdout.includes('synthetic-command-fixture'));
  assert(!child.stderr.includes('synthetic-command-fixture'));
});
