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

for (const mode of ['fork', 'slow-fork', 'isolated', 'managed', 'local-email', 'local']) test(
  `native Agent keeps its scoped lease through ${mode} child completion`,
  { timeout: 45000 }, async () => {
  const localEmail = mode === 'local-email';
  const managed = mode !== 'local' && !localEmail, approve = mode === 'managed' || localEmail;
  const gatewayAvailable = managed || localEmail;
  const isolated = mode === 'isolated' || approve, slowFork = mode === 'slow-fork';
  const connectionId = '55555555-5555-4555-8555-555555555555';
  const grant = 'synthetic-main-process-only';
  const managedCalls = [];
  const emailChannelId = '66666666-6666-4666-8666-666666666666';
  const emailTool = localEmail ? 'verivolt_prod__odoo_search' : 'vera_native__vera_list_email_accounts';
  const emailCatalogQuery = localEmail ? { area: 'configured_connectors', serverSlug: 'verivolt_prod', query: 'odoo_search', limit: 1 }
    : { area: 'email', serverSlug: 'vera_native', query: 'vera_list_email_accounts', limit: 1 };
  const emailToolInput = { toolName: emailTool, args: localEmail ? { model: 'sale.order', domain: [], limit: 1 } : { channelId: emailChannelId } };
  const emailReceipt = 'fixture-child-mailbox-read';
  const skillMarker = 'Synthetic skill text for the delegated tool fixture.';
  const localReads = [];
  const agentId = 'agent-11111111-1111-4111-8111-111111111111';
  const parent = 'conv-22222222-2222-4222-8222-222222222222';
  const child = 'conv-44444444-4444-4444-8444-444444444444';
  const run = 'run-33333333-3333-4333-8333-333333333333';
  const childRun = 'run-55555555-5555-4555-8555-555555555555';
  const model = 'openai/gpt-4.1';
  const childModel = approve ? 'chatgpt-Operations/gpt-6-luna' : 'openai/gpt-4.1-mini';
  const childPrompt = approve ? 'Discover and invoke the requested Vera tool.' : 'Reply without tools.';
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
  let childApprovals = 0;
  let parentApprovals = 0;
  let sawChildReceipt = false;
  let sawEmailCatalogReceipt = false;
  let sawSkillReceipt = false;
  let skillApprovals = 0;
  let isolatedInput;
  let filteredChildDeltas = 0;
  let parentInputs = 0;
  let parentTools, childTools;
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
      const first = childInputs === 1;
      if (first) {
        childTools = body.client_tools?.map(({ name }) => name) ?? [];
        assert.doesNotMatch(JSON.stringify(body.client_tools), /Native Vera capabilities for this turn/);
        assert.doesNotMatch(JSON.stringify(body.client_tools), /Desktop capabilities \(discovery hints only\)/);
        if (isolated) isolatedInput = body;
        recordChildInput();
        await answerChild;
      } else {
        const continuation = JSON.stringify(body.messages);
        assert.ok(!continuation.includes(grant));
        assert.ok(!continuation.includes('synthetic-root-grant'));
        assert.ok(!continuation.includes('vera_delete_email'));
        if (approve && childInputs === 2) sawEmailCatalogReceipt = continuation.includes(emailTool);
        else if (localEmail && childInputs === 4) sawSkillReceipt = continuation.includes(skillMarker);
        else sawChildReceipt = continuation.includes(approve ? emailReceipt : 'Fixture child approval denied');
      }
      if (res.destroyed) return;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const invokeEmail = approve && childInputs === 2 && sawEmailCatalogReceipt;
      const invokeSkill = localEmail && childInputs === 3 && sawChildReceipt;
      const childCallback = first ? childTools.find(name => /cowork_.*VeraMcpListTools_/i.test(name))
        : invokeEmail ? childTools.find(name => /cowork_.*VeraMcpCallTool_/i.test(name))
        : invokeSkill && childTools.find(name => /cowork_.*DesktopCallTool_/i.test(name));
      const childCallId = invokeSkill ? 'fixture-child-skill' : invokeEmail ? 'fixture-child-email' : 'fixture-agent-call';
      for (const event of childCallback ? [
        { id: `fixture-event-${childCallId}`, message_type: 'approval_request_message', run_id: childRun,
          tool_call: { tool_call_id: childCallId, name: childCallback,
            arguments: JSON.stringify(invokeSkill ? { toolName: 'Skill', args: { name: 'fixture-skill' } }
              : invokeEmail ? emailToolInput : approve ? emailCatalogQuery : {}) } },
        { message_type: 'stop_reason', run_id: childRun, stop_reason: 'requires_approval' },
      ] : [
        { id: 'fixture-child-answer', message_type: 'assistant_message', run_id: childRun, content: 'Child reached provider' },
        { message_type: 'stop_reason', run_id: childRun, stop_reason: 'end_turn' },
      ]) res.write('data: ' + JSON.stringify(event) + '\n\n');
      return res.end('data: [DONE]\n\n');
    }
    if (req.method === 'POST' && pathname === `/v1/conversations/${parent}/messages`) {
      const phase = ++parentInputs;
      const first = phase === 1;
      const dispatch = phase === (mode === 'managed' ? 2 : 1);
      if (first) {
        parentTools = body.client_tools?.map(({ name }) => name) ?? [];
        if (approve) {
          const desktop = body.client_tools.find(({ name }) => /_DesktopListTools_/.test(name));
          const invoke = body.client_tools.find(({ name }) => /_DesktopCallTool_/.test(name));
          assert.match(desktop.description, /Desktop capabilities \(discovery hints only\)/);
          assert.match(desktop.description, /Inspect projects and code/);
          assert.match(desktop.description, /summary, not a full inventory/);
          assert.doesNotMatch(desktop.description, /ProjectContext|CodeSearch/);
          assert.doesNotMatch(invoke.description, /Desktop capabilities/);
          assert.doesNotMatch(JSON.stringify(body.messages), /Desktop capabilities \(discovery hints only\)/);
          assert.ok(!parentTools.some(name => /_CodeSearch_/.test(name)));
        }
        if (managed) {
          const gateway = body.client_tools.find(({ name }) => /_VeraMcpListTools_/.test(name));
          assert.match(gateway.description, /Schedules and webhooks: vera_list_schedules, vera_create_webhook/);
          assert.doesNotMatch(gateway.description, /PRIVATE_CATALOG_DESCRIPTION|vera_get_current_webhook_email/);
          assert.doesNotMatch(JSON.stringify(body.messages), /Native Vera capabilities for this turn|vera_create_webhook/);
          assert.ok(!parentTools.some(name => /vera_create_webhook/.test(name)));
        }
      }
      const tool = parentTools.find(name => name.toLowerCase() === 'agent');
      const listing = mode === 'managed' && first && parentTools.find(name => /cowork_.*VeraMcpListTools_/i.test(name));
      if ((dispatch && !tool) || (mode === 'managed' && first && !listing)) return json({ error: 'Expected callback not exposed' }, 400);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (event) => res.write('data: ' + JSON.stringify(event) + '\n\n');
      if (listing) send({ id: 'fixture-parent-vera-tool', message_type: 'approval_request_message', run_id: run,
        tool_call: { tool_call_id: 'fixture-parent-vera-tool', name: listing, arguments: JSON.stringify({ query: 'parent' }) } });
      else if (dispatch) send({
        id: 'fixture-agent-call', message_type: 'approval_request_message', run_id: run,
        tool_call: {
          tool_call_id: 'fixture-agent-call', name: tool,
          arguments: JSON.stringify({
            title: 'Offline child', task: childPrompt, fork_context: !isolated,
            ...(isolated && { model: childModel }),
          }),
        },
      });
      else {
        send({ id: 'fixture-final', message_type: 'assistant_message', run_id: run, content: 'Fixture done' });
        recordParentContinuation();
      }
      send({ message_type: 'stop_reason', run_id: run, stop_reason: listing || dispatch ? 'requires_approval' : 'end_turn' });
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
  if (localEmail) {
    const skill = join(root, 'skills', 'fixture-skill');
    await fs.mkdir(skill, { recursive: true });
    await fs.writeFile(join(skill, 'SKILL.md'), `---\nname: fixture-skill\ndescription: Synthetic fixture only\n---\n${skillMarker}\n`);
  }
  const config = { source: managed ? 'vera' : 'local', baseURL: `http://127.0.0.1:${api.address().port}`, apiKey: 'synthetic-only' };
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
    progressiveTools: approve, permissionMode: 'unrestricted',
    scope: { config, key: 'native-agent-fork-fixture', assertCurrent() {}, client: new Letta(config) },
    ...(!managed ? { inheritedContext: { signal: new AbortController().signal, runtimeEnv: {} } } : {}),
    canUseTool: async (name, args) => {
      if (name === 'VeraMcpListTools') {
        if (args?.query === 'parent') { parentApprovals++; return { behavior: 'allow' }; }
        childApprovals++;
        return approve ? { behavior: 'allow' } : { behavior: 'deny', message: 'Fixture child approval denied' };
      }
      if (name === 'VeraMcpCallTool') {
        assert.ok(approve);
        assert.deepEqual(args, emailToolInput);
        childApprovals++;
      }
      if (name === 'Skill') {
        assert.ok(localEmail);
        assert.deepEqual(args, { name: 'fixture-skill' });
        skillApprovals++;
      }
      return { behavior: 'allow' };
    },
  }, {
    ...(!managed ? { localChildVeraApi: {
      isAuthenticated: () => localEmail,
      mcpFetchVisibleTools: async (args, signal) => {
        signal.throwIfAborted();
        assert.deepEqual(args, emailCatalogQuery);
        localReads.push('discovery');
        const tool = { name: 'odoo_search', toolName: emailTool, serverSlug: 'verivolt_prod',
          inputSchema: { type: 'object' } };
        return { output: JSON.stringify({ tools: [tool, { name: 'vera_delete_email', toolName: 'vera_delete_email', serverSlug: 'vera_native' }] }), isError: false };
      },
      mcpInvokeVisibleTool: async (name, args, signal) => {
        signal.throwIfAborted();
        assert.equal(name, emailTool);
        assert.deepEqual(args, emailToolInput.args);
        localReads.push('invocation');
        return { output: emailReceipt, isError: false };
      },
    } } : {}),
    ...(managed ? {
      loadRuntimeEnv: async () => ({}),
      admitTarget: async () => ({ agentId, connectionId, executionProvider: 'letta', configurationRevision: 1 }),
      createPinnedClient: () => new Letta(config),
      captureVeraExecution: () => ({ request: async (path, options) => {
        managedCalls.push(path);
        if (path.endsWith('/turns')) {
          assert.equal(options.body.conversationId, parent);
          assert.equal(options.body.connectionId, connectionId);
          return { grant: 'synthetic-root-grant' };
        }
        if (path.endsWith('/children')) {
          assert.equal(options.executionGrant, 'synthetic-root-grant');
          assert.equal(options.body.connectionId, connectionId);
          assert.equal(options.body.parentId, parent);
          assert.equal(options.body.mode, isolated ? 'isolated' : 'fork');
          assert.deepEqual(options.body.tools.sort(), ['VeraMcpCallTool', 'VeraMcpListTools']);
          if (isolated) detachedCreates.push(options.body.request);
          else {
            forks.push({ query: { hidden: 'true' }, body: options.body.request });
            if (slowFork) await forkReady;
          }
          return { child: conversation(child), grant };
        }
        if (options.body.conversationId === parent) {
          assert.equal(options.body.name, 'VeraMcpListTools');
          assert.equal(options.executionGrant, 'synthetic-root-grant');
          if (options.body.args.area === 'native') {
            assert.deepEqual(options.body.args, { area: 'native', serverSlug: 'vera_native', limit: 50, offset: 0 });
            return { output: JSON.stringify({ serverSlug: 'vera_native', nextOffset: null, tools: [
              { name: 'vera_native__vera_list_schedules', description: 'PRIVATE_CATALOG_DESCRIPTION' },
              { name: 'vera_native__vera_create_webhook' },
              { name: 'vera_native__vera_get_current_webhook_email' },
            ] }), isError: false };
          }
          assert.equal(options.body.args.query, 'parent');
          return { output: 'Fixture parent tool result', isError: false };
        }
        assert.equal(options.body.conversationId, child);
        assert.equal(options.executionGrant, grant);
        if (options.body.name === 'VeraMcpListTools') {
          assert.deepEqual(options.body.args, emailCatalogQuery);
          return { output: JSON.stringify({ serverSlug: 'vera_native', tools: [{ name: emailTool, parameters: { type: 'object',
            properties: { channelId: { type: 'string' } }, required: ['channelId'] } }] }), isError: false };
        }
        assert.equal(options.body.name, 'VeraMcpCallTool');
        assert.deepEqual(options.body.args, emailToolInput);
        return { output: emailReceipt, isError: false };
      } }),
    } : {}),
    acquire: (options) => {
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
      assert.ok(JSON.stringify(isolatedInput.messages).includes(childPrompt));
      assert.ok(!JSON.stringify(isolatedInput.messages).includes(parentOnlyText));
      assert.ok(filteredChildDeltas > 0, 'detached run deltas must not reach the parent SDK');
      assert.deepEqual(result.runIds, [run]);
    }
    assert.equal(childInputs, localEmail ? 4 : approve ? 3 : gatewayAvailable ? 2 : 1, `Child catalog: ${JSON.stringify(childTools)}`);
    const isCoworkCallback = (name) => /^cowork_/i.test(name);
    const callbacks = parentTools.filter(name => isCoworkCallback(name) && /VeraMcp(ListTools|CallTool)_/i.test(name));
    assert.equal(callbacks.length, 2, 'the parent exposed the Vera gateway pair');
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
    assert.deepEqual(childTools.filter(name => /VeraMcp(ListTools|CallTool)_/i.test(name)).sort(), gatewayAvailable ? callbacks.sort() : []);
    assert.ok(childTools.filter(isCoworkCallback).every(name => parentTools.includes(name)));
    assert.ok(!childTools.some(name => /cowork_.*(?:AgentMemory|SetWorkingDirectory|Wake)_/i.test(name)));
    assert.ok(childTools.some(name => /cowork_.*(?:Skill|DesktopListTools)_/i.test(name)), 'parent skill access is available directly or through the desktop gateway');
    assert.ok(!childTools.some(name => /^agent$/i.test(name)), 'the child cannot delegate again');
    assert.equal(childApprovals, approve ? 2 : managed ? 1 : 0, 'each child call needs approval, even with a reused parent call ID');
    assert.equal(parentApprovals, mode === 'managed' ? 1 : 0);
    assert.equal(sawEmailCatalogReceipt, approve, 'the child received the exact discovered mailbox tool before calling it');
    assert.equal(sawChildReceipt, gatewayAvailable, 'the child received its own tool receipt');
    assert.equal(sawSkillReceipt, localEmail);
    assert.equal(skillApprovals, localEmail ? 1 : 0);
    assert.deepEqual(localReads, localEmail ? ['discovery', 'invocation'] : []);
    assert.deepEqual(managedCalls, !managed ? [] : approve
      ? ['/desktop-execution/v1/turns', '/desktop-execution/v1/tools', '/desktop-execution/v1/tools', '/desktop-execution/v1/children', '/desktop-execution/v1/tools', '/desktop-execution/v1/tools']
      : ['/desktop-execution/v1/turns', '/desktop-execution/v1/tools', '/desktop-execution/v1/children']);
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
