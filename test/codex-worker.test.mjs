import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  snapshotCodexWorker,
  bindCodexWorker,
  codexWorkerEnvironment,
} from '../dist-electron/services/letta-runtime/native-codex-worker.cjs';
import { diagnoseCodex } from '../dist-electron/services/letta-runtime/codex-diagnostics.js';
import { snapshotNativeRuntimeEnv } from '../dist-electron/services/letta-runtime/native-runtime-env.js';
import { desktopPoolBoundary } from '../dist-electron/services/letta-runtime/desktop-app-server-pool.js';
import { CodexConfigurationPolicy } from '../dist-electron/services/letta-runtime/codex-configuration-policy.js';
import { cliVariants } from './native-memfs-bundles.fixture.mjs';

const require = createRequire(import.meta.url);
const {
  applyCodexPatch,
  restoreCodexPatch,
  SITES,
  HEADER_START,
} = require('../scripts/native-codex-patch.cjs');
const safety = require('../scripts/patch-native-memfs-safety.cjs');
const settings = (extra) => ({
  enabled: true,
  executablePath: '/owned/volta/bin/codex',
  codexHome: '/owned/codex-profile',
  voltaHome: '/owned/volta',
  acknowledgeFullAccess: true,
  ...extra,
});

test(
  'diagnostics distinguish an explicit signed-out result from an indeterminate credential-store failure',
  { skip: process.platform === 'win32' },
  async () => {
    const root = await fs.mkdtemp(join(tmpdir(), 'codex-status-fixture-'));
    const profile = join(root, 'profile'),
      executable = join(root, 'codex');
    await fs.mkdir(profile);
    try {
      for (const [message, expected] of [
        ['Not logged in', 'CODEX_NOT_AUTHENTICATED'],
        ['Credential store unavailable PRIVATE_FAILURE_FIXTURE', 'CODEX_CHECK_FAILED'],
      ]) {
        await fs.writeFile(
          executable,
          `#!${process.execPath}\nif(process.argv[2]==='--version')console.log('codex-cli 0.178.0');else{console.error(${JSON.stringify(message)});process.exit(1);}\n`,
          { mode: 0o700 },
        );
        const result = await diagnoseCodex(
          settings({ executablePath: executable, codexHome: profile, voltaHome: '' }),
        );
        assert.equal(result.available, true);
        assert.equal(result.authenticated, false);
        assert.equal(result.code, expected);
        assert(!JSON.stringify(result).includes('PRIVATE_'));
      }
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  },
);

test('account, backend principal and auth-revision changes cannot publish stale settings or diagnostic success', async () => {
  let owner = { scope: 'actor-A', revision: 1, principal: {} };
  const stored = new Map();
  let release;
  const wait = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const policy = new CodexConfigurationPolicy({
    owner: () => ({ ...owner }),
    read: (key) => stored.get(key),
    write: (key, value) => stored.set(key, value),
    defaults: () => settings({ enabled: false }),
    authorize: async () => true,
    validate: wait,
    diagnose: async () => {
      await wait();
      return { available: true, authenticated: true };
    },
  });
  assert.equal(policy.get().settings.enabled, false);
  const save = policy.save('actor-A', settings());
  await Promise.resolve();
  owner = { ...owner, scope: 'actor-B' };
  release();
  await assert.rejects(save, /ACCOUNT_CHANGED/);
  assert.equal(stored.size, 0);
  const check = policy.probe('actor-B', settings({ enabled: false }));
  await Promise.resolve();
  owner = { ...owner, revision: 2 };
  release();
  await assert.rejects(check, /ACCOUNT_CHANGED/);
  const another = policy.probe('actor-B', settings({ enabled: false }));
  await Promise.resolve();
  owner = { ...owner, principal: {} };
  release();
  await assert.rejects(another, /ACCOUNT_CHANGED/);
  await assert.rejects(policy.save('actor-A', settings({ enabled: false })), /ACCOUNT_CHANGED/);
});

test('Codex is disabled without explicit operator acknowledgment; untrusted shapes fail closed', () => {
  const disabled = bindCodexWorker(JSON.stringify(settings({ enabled: false })));
  assert.throws(() => disabled({}), /CODEX_WORKER_DISABLED/);
  assert.throws(
    () => snapshotCodexWorker(settings({ acknowledgeFullAccess: false })),
    /ACKNOWLEDGMENT/,
  );
  for (const value of [
    settings({ executablePath: 'codex' }),
    settings({ codexHome: '/bad\0path' }),
    settings({ token: 'PRIVATE_FIXTURE' }),
    settings({ executablePath: '/path/codex.cmd' }),
  ])
    assert.throws(() => snapshotCodexWorker(value), /CODEX_/);
});
test('only the Codex child receives selected profile/Volta homes; parent identity and secrets stay isolated', () => {
  const parent = {
    HOME: '/isolated',
    USERPROFILE: '/isolated',
    PATH: '/safe/bin',
    LETTA_API_KEY: 'PRIVATE_PARENT',
    COWORK_TOKEN: 'PRIVATE_PARENT',
    OPENAI_API_KEY: 'PRIVATE_PARENT',
    SHIPMENT_TRACKER_TOKEN: 'PRIVATE_PARENT',
    NODE_OPTIONS: '--inspect',
    GIT_CONFIG_COUNT: '2',
    CODEX_HOME: '/wrong',
    VOLTA_HOME: '/wrong',
  };
  const before = { ...parent };
  const value = settings();
  const spawn = bindCodexWorker(JSON.stringify(value), {
    HOME: '/isolated',
    USERPROFILE: '/isolated',
  });
  value.codexHome = '/changed-after-binding';
  const selected = spawn(parent);
  assert.equal(selected.command, '/owned/volta/bin/codex');
  assert.equal(selected.env.HOME, '/isolated');
  assert.equal(selected.env.USERPROFILE, '/isolated');
  assert.equal(selected.env.CODEX_HOME, '/owned/codex-profile');
  assert.equal(selected.env.VOLTA_HOME, '/owned/volta');
  assert(!JSON.stringify(selected.env).includes('PRIVATE_PARENT'));
  assert.equal(selected.env.NODE_OPTIONS, undefined);
  assert.deepEqual(parent, before);
  assert.equal(spawn({ HOME: '/attempted-replacement' }).env.HOME, '/isolated');
  assert(Object.isFrozen(snapshotCodexWorker(settings())));
});
test('agent-managed secrets cannot configure Codex/Volta or replace bootstrap controls', () => {
  const filtered = snapshotNativeRuntimeEnv({
    CODEX_HOME: '/wrong',
    CODEX_TOKEN: 'wrong',
    VOLTA_HOME: '/wrong',
    COWORK_RUNTIME_CODEX_MODULE: '/wrong',
    APPLICATION_TOKEN: 'fixture',
  });
  assert.deepEqual(Object.keys(filtered), ['APPLICATION_TOKEN']);
});
test('worker options preserve async managed child lifecycle, cwd, signals and parent immutability', async () => {
  let captured;
  const managed = async (...args) => {
    captured = args;
    return { process: {fixture:true}, completion: Promise.resolve() };
  };
  const controller = new AbortController();
  const options = {
    cwd: '/workspace',
    configArgs: ['-c', 'fixture=true'],
    env: { HOME: '/isolated', LETTA_API_KEY: 'PRIVATE' },
  };
  const run = new Function(
    'options',
    'controller',
    '__coworkCodexWorker',
    'spawnManagedWorkloadProcess',
    `return (async()=>{${SITES[0][2]};return child;})();`,
  );
  const child=await run(options, controller, bindCodexWorker(JSON.stringify(settings())), managed);
  assert.equal(child.fixture,true);
  assert.equal(captured[0], settings().executablePath);
  assert.deepEqual(captured[1], ['-c', 'fixture=true', 'app-server']);
  assert.equal(captured[2].cwd, '/workspace');
  assert.equal(captured[2].signal, controller.signal);
  assert.equal(captured[2].env.LETTA_API_KEY, undefined);
  assert.equal(options.env.LETTA_API_KEY, 'PRIVATE');
});
test('Cowork Codex does not auto-import parent cloud or browser MCP grants', async () => {
  const calls = [];
  const site = SITES.find(([name]) => name === 'COWORK_CODEX_MCP');
  const run = new Function(
    'deps',
    'env4',
    'cwd',
    '__coworkCodexWorker',
    'discoverServers',
    `${site[2]}; return discovery2;`,
  );
  const deps = {}, env = {}, cwd = '/fixture';
  const discover = async (...args) => {
    calls.push(args);
    return 'fixture';
  };
  assert.equal(run(deps, env, cwd, () => {}, discover), undefined);
  assert.deepEqual(calls, []);
  assert.equal(await run(deps, env, cwd, null, discover), 'fixture');
  assert.deepEqual(calls, [[deps, env, cwd]]);
});

test('Handoff readiness uses the configured executable and worker-only environment before transport startup', () => {
  let captured;
  const controller = new AbortController();
  const parent = {
    HOME: '/isolated',
    CODEX_HOME: '/wrong',
    VOLTA_HOME: '/wrong',
    LETTA_API_KEY: 'PRIVATE_PARENT',
  };
  const hook = bindCodexWorker(JSON.stringify(settings()), { HOME: '/isolated' });
  const site = SITES.find(([name]) => name === 'COWORK_CODEX_PREFLIGHT');
  const run = new Function(
    'executable',
    'args',
    'env4',
    'signal',
    '__coworkCodexWorker',
    'getCurrentWorkingDirectory',
    'spawnSubagentProcess',
    site[2],
  );
  const spawn = (...args) => {
    captured = args;
    return {};
  };
  run('codex', ['--version'], parent, controller.signal, hook, () => '/workspace', spawn);
  assert.equal(captured[0], settings().executablePath);
  assert.deepEqual(captured[1], ['--version']);
  assert.equal(captured[2].signal, controller.signal);
  assert.equal(captured[2].env.CODEX_HOME, settings().codexHome);
  assert.equal(captured[2].env.VOLTA_HOME, settings().voltaHome);
  assert.equal(captured[2].env.LETTA_API_KEY, undefined);
  assert.equal(parent.CODEX_HOME, '/wrong');
  run('claude', ['auth', 'status'], parent, controller.signal, hook, () => '/workspace', spawn);
  assert.equal(captured[0], 'claude');
  assert.equal(captured[2].env, parent);
});

test('Codex capture resolves the selected profile without leaking orchestration credentials to children or changing globals', async () => {
  const parent = { HOME: '/isolated', CODEX_HOME: '/wrong', LETTA_API_KEY: 'PRIVATE_PARENT' };
  const hook = bindCodexWorker(JSON.stringify(settings()), { HOME: '/isolated' });
  const site = SITES.find(([name]) => name === 'COWORK_CODEX_CAPTURE_ENV');
  const run = new Function(
    'options',
    'deps',
    '__coworkCodexWorker',
    'buildExternalWorkerLaunchEnv',
    `return (async()=>{${site[2]};return env4;})();`,
  );
  const build = async () => ({ env: parent, secretEnv: {}, mcpReminder: '' });
  const env = await run({ type: 'codex' }, {}, hook, build);
  assert.equal(env.CODEX_HOME, settings().codexHome);
  assert.equal(
    env.LETTA_API_KEY,
    'PRIVATE_PARENT',
    'Parent capture retains its authorized API scope',
  );
  assert.equal(
    hook(env).env.LETTA_API_KEY,
    undefined,
    'The Codex process never receives that parent credential',
  );
  assert.equal(parent.CODEX_HOME, '/wrong');
  assert.equal(await run({ type: 'claude-code' }, {}, hook, build), parent);
});
test('Codex activation and profile changes partition native host reuse', () => {
  const request = {
    scopeKey: 'actor-fixture',
    agentId: 'agent-fixture',
    conversationId: 'conv-fixture',
    provider: { apiKey: 'synthetic', baseURL: 'https://fixture.invalid/v1', source: 'vera' },
    codexWorker: settings(),
  };
  const before = desktopPoolBoundary(request);
  assert.notEqual(
    desktopPoolBoundary({ ...request, codexWorker: settings({ codexHome: '/another/profile' }) }),
    before,
  );
  assert.notEqual(
    desktopPoolBoundary({ ...request, codexWorker: settings({ enabled: false }) }),
    before,
  );
  assert.notEqual(desktopPoolBoundary({ ...request, scopeKey: 'another-actor' }), before);
});
test('combined native patch is fingerprint-checked, idempotent and rejects worker-hook tampering', () => {
  const stock = cliVariants().node;
  const prepared = safety.prepareSource(stock, safety.VERSION);
  assert.equal(safety.prepareSource(prepared, safety.VERSION), prepared);
  assert(prepared.includes(HEADER_START));
  assert.equal(applyCodexPatch(restoreCodexPatch(prepared)), prepared);
  assert.throws(
    () =>
      safety.prepareSource(
        prepared.replace('bindCodexWorker(process.env.', 'bindCodexWorker(BAD.'),
        safety.VERSION,
      ),
    /PATCH_CONTENT_MISMATCH/,
  );
  assert.throws(() => safety.prepareSource(stock + 'unexpected', safety.VERSION), /FINGERPRINT/);
});
test(
  'diagnostics use the worker environment, consume stderr privately and never launch a model',
  { skip: process.platform === 'win32' },
  async () => {
    const root = await fs.mkdtemp(join(tmpdir(), 'codex-fixture-'));
    const profile = join(root, 'profile'),
      volta = join(root, 'volta'),
      executable = join(root, 'codex');
    await fs.mkdir(profile);
    await fs.mkdir(volta);
    await fs.writeFile(
      executable,
      `#!${process.execPath}\nconst fs=require('fs'),path=require('path');
    if(process.argv[2]==='--version')console.log('codex-cli 0.178.0');
    else if(process.argv.slice(2).join(' ')==='login status') {
      fs.writeFileSync(path.join(process.env.CODEX_HOME,'received.json'),JSON.stringify(process.env));
      console.error('Logged in using an API key PRIVATE_TOKEN_FIXTURE');
    } else process.exit(99);\n`,
      { mode: 0o700 },
    );
    try {
      const result = await diagnoseCodex(
        settings({ executablePath: executable, codexHome: profile, voltaHome: volta }),
        { ...process.env, HOME: '/parent-home', LETTA_API_KEY: 'PRIVATE_PARENT_FIXTURE' },
      );
      assert.deepEqual(result, {
        available: true,
        version: '0.178.0',
        authenticated: true,
        method: 'api-key',
      });
      assert(!JSON.stringify(result).includes('PRIVATE_'));
      const env = JSON.parse(await fs.readFile(join(profile, 'received.json'), 'utf8'));
      assert.notEqual(env.HOME, '/parent-home');
      assert.equal(env.CODEX_HOME, profile);
      assert.equal(env.VOLTA_HOME, volta);
      assert.equal(env.LETTA_API_KEY, undefined);
      await assert.rejects(fs.stat(env.HOME), { code: 'ENOENT' });
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  },
);
test('native consent is required before executing a probe or persisting an enabled profile', async () => {
  let owner = { scope: 'operator', revision: 1, principal: {} },
    writes = 0,
    probes = 0;
  let authorize = async () => false;
  const policy = new CodexConfigurationPolicy({
    owner: () => ({ ...owner }),
    read: () => undefined,
    write: () => {
      writes++;
    },
    defaults: () => settings({ enabled: false }),
    validate: async () => {},
    diagnose: async () => {
      probes++;
      return { available: true, authenticated: true };
    },
    authorize: (...args) => authorize(...args),
  });
  await assert.rejects(policy.save('operator', settings()), /AUTHORIZATION_CANCELLED/);
  await assert.rejects(
    policy.probe('operator', settings({ enabled: false })),
    /AUTHORIZATION_CANCELLED/,
  );
  assert.equal(writes, 0);
  assert.equal(probes, 0);
  let grant;
  authorize = () =>
    new Promise((resolve) => {
      grant = resolve;
    });
  const pending = policy.probe('operator', settings({ enabled: false }));
  owner = { ...owner, revision: 2 };
  grant(true);
  await assert.rejects(pending, /ACCOUNT_CHANGED/);
  assert.equal(probes, 0);
});
