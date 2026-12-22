import assert from 'node:assert/strict';
import { once } from 'node:events';
import { promises as fs } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Letta from '@letta-ai/letta-client';
import { DesktopSdkSession } from '../dist-electron/libs/runner/sdk/session.js';
import { DesktopAppServerPool } from '../dist-electron/services/letta-runtime/desktop-app-server-pool.js';
import { startDesktopAppServer } from '../dist-electron/services/letta-runtime/native-host.js';

for (const mode of ['fork', 'slow-fork', 'isolated']) test(
  `native Agent keeps its scoped lease through ${mode} child completion`,
  { timeout: 45000 }, async () => {
  const isolated = mode === 'isolated', slowFork = mode === 'slow-fork';
  const agentId = 'agent-11111111-1111-4111-8111-111111111111';
  const parent = 'conv-22222222-2222-4222-8222-222222222222';
  const child = 'conv-44444444-4444-4444-8444-444444444444';
  const run = 'run-33333333-3333-4333-8333-333333333333';
  const childRun = 'run-55555555-5555-4555-8555-555555555555';
  const model = 'openai/gpt-4.1';
  const childModel = 'openai/gpt-4.1-mini';
  const parentOnlyText = 'Fixture parent-only context marker';
  const conversation = (id) => ({
    id, created_at: new Date().toISOString(),
    ...(isolated && id === child
      ? { agent_id: null, parent_agent_id: agentId, is_subagent: true, model: childModel, context_window_limit: 32000 }
      : { agent_id: agentId, model }),
  });
  const agent = {
    id: agentId, name: 'Synthetic fixture', agent_type: 'letta_v1_agent', model,
    system: 'Offline fixture', tags: [], tools: [], tool_rules: [], memory: { blocks: [] },
    llm_config: { model: 'gpt-4.1', model_endpoint_type: 'openai', context_window: 32000 },
    embedding_config: { embedding_model: 'fixture', embedding_endpoint_type: 'openai', embedding_dim: 1536 },
  };
  const forks = [];
  const detachedCreates = [];
  let ownedToolStarted = false;
  let toolOwnedWhenChildReported = false;
  let childReported = false;
  let childInputs = 0;
  let isolatedInput;
  let filteredChildDeltas = 0;
  let parentInputs = 0;
  const { promise: childSubmitted, resolve: recordChildInput } = Promise.withResolvers();
  const { promise: parentContinued, resolve: recordParentContinuation } = Promise.withResolvers();
  const { promise: parentTerminal, resolve: recordParentTerminal } = Promise.withResolvers();
  const { promise: answerChild, resolve: finishChild } = Promise.withResolvers();
  const { promise: forkReady, resolve: finishFork } = Promise.withResolvers();
  const { promise: followupRejected, resolve: recordFollowupRejection } = Promise.withResolvers();
  let deniedFollowups = 0;
  const api = createServer(async (req, res) => {
    const { pathname, searchParams } = new URL(req.url, 'http://fixture.invalid');
    const json = (value, status = 200) =>
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    if (req.method === 'GET' && pathname === '/v1/models') {
      return json([model, childModel].map(handle => ({ handle, name: handle.split('/')[1], provider_type: 'openai', max_context_window: 32000 })));
    }
    if (req.method === 'POST' && pathname === '/v1/conversations/ephemeral') {
      detachedCreates.push(body);
      return json(conversation(child));
    }
    if (req.method === 'POST' && pathname === `/v1/conversations/${parent}/fork`) {
      forks.push({ query: Object.fromEntries(searchParams), body });
      if (slowFork) await forkReady;
      return json(conversation(child));
    }
    if (req.method === 'POST' && pathname === `/v1/conversations/${child}/messages`) {
      childInputs++;
      if (isolated) isolatedInput = body;
      recordChildInput();
      await answerChild;
      if (res.destroyed) return;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const event of [
        { id: 'fixture-child-answer', message_type: 'assistant_message', run_id: childRun, content: 'Child reached provider' },
        { message_type: 'stop_reason', run_id: childRun, stop_reason: 'end_turn' },
      ]) res.write('data: ' + JSON.stringify(event) + '\n\n');
      return res.end('data: [DONE]\n\n');
    }
    if (req.method === 'POST' && pathname === `/v1/conversations/${parent}/messages`) {
      const first = ++parentInputs === 1;
      const tool = body.client_tools?.find(({ name }) => name.toLowerCase() === 'agent');
      if (first && !tool) return json({ error: 'Native Agent not exposed' }, 400);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (event) => res.write('data: ' + JSON.stringify(event) + '\n\n');
      if (first) send({
        id: 'fixture-agent-call', message_type: 'approval_request_message', run_id: run,
        tool_call: {
          tool_call_id: 'fixture-agent-call', name: tool.name,
          arguments: JSON.stringify({
            title: 'Offline child', task: 'Reply without tools.', fork_context: !isolated,
            ...(isolated && { model: childModel }),
          }),
        },
      });
      else {
        send({ id: 'fixture-final', message_type: 'assistant_message', run_id: run, content: 'Fixture done' });
        recordParentContinuation();
      }
      send({ message_type: 'stop_reason', run_id: run, stop_reason: first ? 'requires_approval' : 'end_turn' });
      return res.end('data: [DONE]\n\n');
    }
    if (pathname === `/v1/agents/${agentId}`) return json(agent);
    if (pathname === `/v1/conversations/${parent}`) return json(conversation(parent));
    if (pathname === `/v1/conversations/${child}`) return json(conversation(child));
    if (pathname === `/v1/runs/${run}`) return json({ id: run, agent_id: agentId, conversation_id: parent, status: 'completed' });
    if (pathname === `/v1/runs/${childRun}`) return json({ id: childRun, agent_id: isolated ? null : agentId, conversation_id: child, status: 'completed' });
    if (pathname.endsWith('/fork-context')) return json({ payload: 'Synthetic context', has_summary: false, included_message_count: 1, omitted_message_count: 0 });
    if (pathname.endsWith('/recompile')) return json('Fixture');
    return json([]);
  });
  api.listen(0, '127.0.0.1');
  await once(api, 'listening');
  const root = await fs.mkdtemp(join(tmpdir(), 'cowork-native-agent-fork-'));
  const config = { source: 'local', baseURL: `http://127.0.0.1:${api.address().port}`, apiKey: 'synthetic-only' };
  const pool = new DesktopAppServerPool((options) => startDesktopAppServer({ ...options, profileRoot: root,
    authorizeRelayRequest(method, path, bytes) {
      try { options.authorizeRelayRequest(method, path, bytes); }
      catch (error) {
        if (method === 'POST' && path === `/v1/conversations/${parent}/messages`) {
          const body = JSON.parse(bytes.toString('utf8'));
          const notification = body.messages?.some(({ content }) => JSON.stringify(content)?.includes('<task-notification>')) ?? false;
          deniedFollowups++;
          recordFollowupRejection({ code: error.message, notification });
        }
        throw error;
      }
    },
  }));
  const session = new DesktopSdkSession({
    agentId, conversationId: parent, cwd: root, memoryDisabled: true,
    progressiveTools: false, permissionMode: 'unrestricted',
    scope: { config, key: 'native-agent-fork-fixture', assertCurrent() {}, client: new Letta(config) },
    inheritedContext: { signal: new AbortController().signal, runtimeEnv: {} },
    canUseTool: async () => ({ behavior: 'allow' }),
  }, { acquire: (options) => {
    const original = options.controls.incoming.bind(options.controls);
    options.controls.incoming = (text) => {
      const frame = JSON.parse(text);
      const result = original(text);
      if (result === null && frame.delta?.run_id === childRun) filteredChildDeltas++;
      if (frame.runtime?.conversation_id !== parent || frame.runtime?.agent_id !== agentId) return result;
      if (frame.type === 'turn_finished' && frame.run_id === run && frame.stop_reason === 'end_turn') recordParentTerminal();
      if (frame.type === 'stream_delta' && frame.delta?.message_type === 'client_tool_start' &&
          frame.delta.tool_name === 'Agent' && frame.delta.tool_call_id === 'fixture-agent-call' &&
          frame.delta.run_id === run && options.controls.ownedRuns.has(run)) ownedToolStarted = true;
      if (frame.type === 'update_subagent_state' && frame.subagents?.some((entry) =>
        entry.conversation_id === child && entry.agent_id === (isolated ? null : agentId) &&
        entry.parent_conversation_id === parent && entry.parent_agent_id === agentId &&
        entry.tool_call_id === 'fixture-agent-call',
      )) {
        childReported = true;
        toolOwnedWhenChildReported ||= ownedToolStarted;
      }
      return result;
    };
    return pool.acquire(options);
  } });
  let timer, result, consumer;
  try {
    await session.send(`Run the native Agent fixture. ${parentOnlyText}`);
    consumer = (async () => {
      for await (const event of session.stream()) if (event.type === 'result') result = event;
    })();
    void consumer.catch(() => {});
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('Native child test did not finish')), slowFork ? 28000 : 12000);
    });
    if (slowFork) {
      await Promise.race([parentTerminal, deadline]);
      assert.equal(childReported, false, 'the parent reached terminal before the child identity existed');
      assert.equal(result, undefined);
      finishFork();
    }
    await Promise.race([Promise.all([childSubmitted, parentContinued]), deadline]);
    assert.equal(result, undefined);
    assert.equal(pool.leaseCount, 1);
    finishChild();
    await Promise.race([consumer, deadline]);
    assert.equal(result?.success, true);
    assert.deepEqual(forks, isolated ? [] : [{
      query: { hidden: 'true' },
      body: { is_subagent: true, tags: ['launch_tool:dispatch'] },
    }]);
    assert.equal(detachedCreates.length, isolated ? 1 : 0);
    if (isolated) {
      assert.equal(detachedCreates[0].model, childModel);
      assert.equal(detachedCreates[0].parent_agent_id, agentId);
      assert.equal(detachedCreates[0].is_subagent, true);
      assert.equal(detachedCreates[0].agent_id, undefined);
      assert.match(JSON.stringify(isolatedInput.messages), /Reply without tools\./);
      assert.ok(!JSON.stringify(isolatedInput.messages).includes(parentOnlyText));
      assert.ok(filteredChildDeltas > 0, 'detached run deltas must not reach the parent SDK');
      assert.deepEqual(result.runIds, [run]);
    }
    assert.equal(childInputs, 1);
    assert.ok(childReported, 'App Server did not report the child under the parent scope');
    assert.ok(toolOwnedWhenChildReported, 'Child snapshot must correlate with the native Agent call in the owned run');
    if (slowFork) {
      await session.abort();
      const receipt = await Promise.race([followupRejected, deadline]);
      assert.deepEqual(receipt, { code: 'SDK_POOL_MODEL_LEASE_RELEASED', notification: true });
      // Leave the shared host running to catch any SDK retry of the denial.
      await new Promise(resolve => setTimeout(resolve, 3500));
      assert.equal(deniedFollowups, 1);
      assert.equal(parentInputs, 2, 'only the original parent turn and its approval continuation reached the provider');
    }
  } finally {
    clearTimeout(timer);
    finishFork();
    finishChild();
    try {
      try {
        await session.abort();
      } finally {
        await session.detachLocal();
        await pool.shutdown();
      }
    } finally {
      api.closeAllConnections();
      await new Promise((resolve) => api.close(resolve));
      await fs.rm(root, { recursive: true, force: true });
    }
  }
});
