import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  createWorkerProgressEmitter,
  normalizeWorkerPacket,
} from '../dist-electron/services/letta-runtime/native-worker-progress.cjs';
import {
  WorkerProgressRouter,
  workerProgressDecoder,
} from '../dist-electron/services/letta-runtime/worker-progress-router.js';
import { DesktopAppServerPool } from '../dist-electron/services/letta-runtime/desktop-app-server-pool.js';
import { DesktopNativeControls } from '../dist-electron/libs/runner/sdk/native-controls.js';
const at = Date.now();
const owner = {
  id: 'subagent-fixture-1',
  type: 'Codex',
  parentAgentId: 'agent-A',
  parentConversationId: 'conv-A',
  toolCallId: 'call-A',
  status: 'running',
};
const packet = (extra) => ({
  version: 1,
  workerId: owner.id,
  agentId: 'agent-A',
  conversationId: 'conv-A',
  parentToolCallId: 'call-A',
  seq: 1,
  at,
  kind: 'state',
  state: 'running',
  ...extra,
});
const observer = (emit, extra = {}) => ({
  agentId: 'agent-A',
  conversationId: 'conv-A',
  parentToolCallId: 'call-A',
  clientRunId: 'client-A',
  assertCurrent() {},
  emit,
  ...extra,
});

test('native progress contains only controlled metadata, never commands/output/reasoning or other harnesses', () => {
  const rows = [],
    emit = createWorkerProgressEmitter(
      (p) => rows.push(p),
      () => at,
    );
  for (const type of ['reasoning', 'text'])
    emit(owner, { type, text: 'PRIVATE_TOKEN_AND_THOUGHT' });
  emit({ ...owner, type: 'Claude-code' }, { type: 'task_state' });
  emit(owner, { type: 'task_state' });
  emit(owner, { type: 'task_state' });
  emit(owner, {
    type: 'tool_call',
    id: 'item-1',
    name: 'exec_command',
    input: { command: 'PRIVATE_TOKEN_AND_THOUGHT' },
  });
  emit(owner, {
    type: 'tool_result',
    tool_call_id: 'item-1',
    name: 'exec_command',
    output: 'PRIVATE_TOKEN_AND_THOUGHT',
    is_error: false,
  });
  emit({ ...owner, status: 'completed' }, { type: 'task_state' });
  emit(owner, { type: 'task_state' });
  assert.equal(rows.length, 4);
  assert(!JSON.stringify(rows).includes('PRIVATE_'));
  assert.deepEqual(
    rows.map((x) => x.seq),
    [1, 2, 3, 4],
  );
  assert.deepEqual(
    rows.map((x) => x.kind),
    ['state', 'tool_start', 'tool_result', 'state'],
  );
  assert.equal(rows[1].action, 'command');
  assert.equal(rows[3].state, 'completed');
  assert.doesNotThrow(() =>
    createWorkerProgressEmitter(() => {
      throw Error('sink down');
    })(owner, { type: 'task_state' }),
  );
});
test('actual pinned completeSubagent publishes success/failure without relying on updateSubagent', () => {
  const require = createRequire(import.meta.url);
  const bundle = readFileSync(require.resolve('@letta-ai/letta-code'), 'utf8');
  const start = bundle.indexOf('function completeSubagent(');
  const end = bundle.indexOf('\nfunction getSubagentToolCount', start);
  assert(start >= 0 && end > start);
  const create = new Function(
    'store',
    '__coworkCodexWorker',
    'observeStateChange',
    'scheduleCompletedSubagentCleanup',
    'notifyListeners',
    bundle.slice(start, end) + '\nreturn completeSubagent;',
  );
  for (const success of [true, false]) {
    const rows = [],
      store = {
        agents: new Map([
          [owner.id, { ...owner, startTime: at, toolCalls: [], maxToolCallsSeen: 0 }],
        ]),
      };
    const complete = create(
      store,
      { progress: createWorkerProgressEmitter((p) => rows.push(p)) },
      () => {},
      () => {},
      () => {},
    );
    complete(owner.id, { success });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].state, success ? 'completed' : 'failed');
  }
});

test('native decoder rejects malformed/oversized frames and projects away unexpected fields', () => {
  const rows = [],
    decode = workerProgressDecoder((p) => rows.push(p));
  const text =
    JSON.stringify({ ...packet(), command: 'PRIVATE_TOKEN', reasoning: 'PRIVATE_THOUGHT' }) + '\n';
  decode(text.slice(0, 20));
  decode(text.slice(20));
  decode('x'.repeat(5000));
  decode('more\n');
  decode('{broken}\n');
  decode(
    JSON.stringify(
      packet({ seq: 2, kind: 'tool_start', actionId: 'i', action: 'unsafe-raw-name' }),
    ) + '\n',
  );
  decode(JSON.stringify(packet({ seq: 3 })) + '\n');
  assert.equal(rows.length, 2);
  assert(!JSON.stringify(rows).includes('PRIVATE_'));
  assert.equal(normalizeWorkerPacket(packet({ seq: -1 })), undefined);
});
test('worker packets wait for an observed exact parent tool call and cannot cross conversation or client-run ownership', () => {
  const rows = [],
    router = new WorkerProgressRouter(() => at);
  router.receive(packet());
  router.receive(packet({ conversationId: 'conv-B', seq: 2 }));
  assert.equal(rows.length, 0);
  router.authorize(observer((x) => rows.push(x), { lettaConnectionId: 'connection-A' }));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].clientRunId, 'client-A');
  assert.equal(rows[0].lettaConnectionId, 'connection-A');
  router.authorize(
    observer(
      () => {
        throw Error('must not steal');
      },
      { clientRunId: 'client-B' },
    ),
  );
  router.receive(
    packet({ seq: 3, clientRunId: 'FORGED', kind: 'tool_start', actionId: 'i', action: 'files' }),
  );
  assert.equal(rows[1].clientRunId, 'client-A');
  router.receive(packet({ seq: 2 }));
  assert.equal(rows.length, 2);
});
test('terminal progress is not revived; account changes drop delivery; pipe closure is uncertainty, not completion', () => {
  const rows = [],
    router = new WorkerProgressRouter(() => at);
  let current = true;
  router.authorize(
    observer((x) => rows.push(x), {
      assertCurrent() {
        if (!current) throw Error('changed');
      },
    }),
  );
  router.receive(packet());
  current = false;
  router.receive(packet({ seq: 2 }));
  assert.equal(rows.length, 1);
  router.close();
  assert.equal(rows.length, 1);
  const other = new WorkerProgressRouter(() => at);
  other.authorize(observer((x) => rows.push(x)));
  other.receive(packet());
  other.close();
  other.close();
  assert.equal(rows.at(-1).kind, 'channel_closed');
  assert.notEqual(rows.at(-1).state, 'completed');
  const done = new WorkerProgressRouter(() => at),
    result = [];
  done.authorize(observer((x) => result.push(x)));
  done.receive(packet({ state: 'completed' }));
  done.receive(packet({ seq: 2 }));
  done.close();
  assert.equal(result.length, 1);
});
test('the owned progress pipe is separate from stdout and bootstrap controls disappear before tools run', async () => {
  const module = new URL(
    '../dist-electron/services/letta-runtime/native-codex-worker.cjs',
    import.meta.url,
  ).href;
  const source = `import {bindCodexWorker} from ${JSON.stringify(module)};
    const launch=bindCodexWorker(JSON.stringify({enabled:false,executablePath:'',codexHome:'',voltaHome:'',acknowledgeFullAccess:false}));
    if(process.env.COWORK_RUNTIME_WORKER_PROGRESS_FD)throw Error('control leaked');
    launch.progress(${JSON.stringify(owner)},{type:'reasoning',text:'PRIVATE_THOUGHT'});
    launch.progress(${JSON.stringify(owner)},{type:'tool_call',id:'item-1',name:'exec_command',input:'PRIVATE_TOKEN'});
    console.log('stdout-only');`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', source], {
    env: { ...process.env, COWORK_RUNTIME_WORKER_PROGRESS_FD: '3' },
    stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
  });
  let stdout = '',
    stderr = '';
  const rows = [];
  child.stdout.on('data', (x) => {
    stdout += x;
  });
  child.stderr.on('data', (x) => {
    stderr += x;
  });
  child.stdio[3].on(
    'data',
    workerProgressDecoder((x) => rows.push(x)),
  );
  const [code] = await once(child, 'close');
  assert.equal(code, 0, stderr);
  assert.equal(stdout.trim(), 'stdout-only');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'tool_start');
  assert(!JSON.stringify(rows).includes('PRIVATE_'));
});
test('pool keeps background observation after lease release, without retaining execution ownership or crossing conversations', async () => {
  const received = [];
  let native;
  const pool = new DesktopAppServerPool(async (options) => {
    native = options;
    return {
      url: 'ws://fixture',
      authToken: 'synthetic',
      close: async () => {},
      isAlive: () => true,
    };
  });
  const request = {
    scopeKey: 'scope',
    agentId: 'agent-A',
    conversationId: 'conv-A',
    cwd: '/fixture',
    provider: { source: 'local', baseURL: 'https://fixture.invalid/v1', apiKey: 'synthetic' },
    controls: new DesktopNativeControls('agent-A', 'conv-A'),
    signal: new AbortController().signal,
    assertCurrent() {},
    onWorkerActivity: (x) => received.push(x),
  };
  const lease = await pool.acquire(request);
  lease.observeWorkerCall('call-A', 'client-A');
  native.onWorkerPacket(packet());
  await lease.release(true);
  assert.equal(pool.leaseCount, 0);
  native.onWorkerPacket(packet({ seq: 2, kind: 'tool_start', actionId: 'i', action: 'command' }));
  native.onWorkerPacket(packet({ conversationId: 'conv-B', seq: 3 }));
  assert.equal(received.length, 2);
  native.onWorkerPacket(packet({ seq: 4, state: 'completed' }));
  assert.equal(received.at(-1).state, 'completed');
  assert.equal(pool.leaseCount, 0);
  await pool.shutdown();
});
