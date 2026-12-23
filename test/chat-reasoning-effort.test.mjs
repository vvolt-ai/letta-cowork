import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { LettaAgentClient } from '@letta-ai/letta-agent-sdk';
import { WebSocket, WebSocketServer } from 'ws';
import { applyConversationEffort, isChatReasoningEffort, readReasoningEffort } from '../dist-electron/libs/runner/sdk/reasoning-effort.js';

const handle = 'fixture-byok/gpt-fixture';
const runtime = {
  agent_id: 'agent-11111111-1111-1111-1111-111111111111',
  conversation_id: 'conv-22222222-2222-2222-2222-222222222222',
};
const continueInitialisation = () => undefined;

test('applies the exact handle and tier and verifies conversation readback', async () => {
  for (const effort of ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']) {
    assert.equal(isChatReasoningEffort(effort), true);
    const events = [];
    await applyConversationEffort({ listModels: async () => ({ entries: [] }), sendCommand: async (command) => {
      events.push(command);
      return { success: true, applied_to: 'conversation', model_handle: handle, runtime };
    }}, runtime, handle, effort, undefined, continueInitialisation, async () => { events.push('readback'); return true; });
    assert.deepEqual(events, [{ type: 'update_model', runtime, payload: { model_handle: handle, reasoning_effort: effort } }, 'readback']);
  }
  assert.equal(isChatReasoningEffort('custom'), false);
  assert.equal(readReasoningEffort({ reasoning: { reasoning_effort: 'high' } }), 'high');
  assert.equal(readReasoningEffort({ effort: 'medium' }), 'medium');
});

test('does not accept an agent-scoped update, a different model, or an unverified receipt', async () => {
  const reply = (result) => ({ listModels: async () => ({ entries: [] }), sendCommand: async () => result });
  for (const result of [{ success: true, applied_to: 'agent' }, { success: true, applied_to: 'conversation', model_handle: 'other/model' }, {}, {success: true, applied_to: 'conversation', runtime: {...runtime, conversation_id: 'other'}}]) {
    await assert.rejects(applyConversationEffort(reply(result), runtime, handle, 'low', undefined, continueInitialisation, async () => {
      assert.fail('do not confirm the wrong scope');
    }), /SCOPE_NOT_CONFIRMED/);
  }
  await assert.rejects(applyConversationEffort(reply({ success: true, applied_to: 'conversation' }), runtime, handle, 'low', undefined, continueInitialisation, async () => false), /EFFORT_NOT_CONFIRMED/);
});

test('the installed SDK resolves the requested tier and keeps the exact BYOK handle and conversation', { timeout: 5000 }, async () => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const updates = [];
  server.on('connection', (socket) => socket.on('message', (raw) => {
    const frame = JSON.parse(String(raw));
    const reply = (fields) => socket.send(JSON.stringify({
      type: `${frame.type}_response`, request_id: frame.request_id, success: true, ...fields,
    }));
    switch (frame.type) {
      case 'app_server_info':
        reply({
          backend: 'api', protocol_version: 1, letta_code_version: '0.34.117',
          capabilities: { agent_management: true, conversation_management: true, memory_management: true, runtime_start: true, split_channels: false },
        });
        break;
      case 'conversation_retrieve':
        reply({ conversation: { id: runtime.conversation_id, agent_id: runtime.agent_id, model: handle } });
        break;
      case 'runtime_start':
        reply({ runtime, agent: { id: runtime.agent_id, model: handle, tools: [] } });
        break;
      case 'list_models':
        reply({
          byok_provider_aliases: { 'fixture-byok': 'base' },
          available_handles: [handle],
          entries: ['low', 'high'].map((effort) => ({
            id: `tier-${effort}`, handle: 'base/gpt-fixture', label: effort, description: '', updateArgs: { reasoning_effort: effort },
          })),
        });
        break;
      case 'update_model':
        updates.push({ runtime: frame.runtime, payload: frame.payload });
        reply({ runtime, applied_to: 'conversation', model_handle: handle });
        break;
      default:
        if (frame.request_id) reply({ success: false, error: 'Unexpected fixture request' });
    }
  }));
  const sdk = new LettaAgentClient({ backend: 'remote', url: `ws://127.0.0.1:${server.address().port}`, authToken: 'local-fixture-only', requestTimeoutMs: 1000, WebSocket });
  try {
    const session = sdk.resumeSession(runtime.conversation_id);
    await session.ready();
    await applyConversationEffort(session, runtime, handle, 'high', undefined, continueInitialisation, async () => true);
    await applyConversationEffort(session, runtime, handle, 'max', undefined, continueInitialisation, async () => true);
    assert.deepEqual(updates, [
      { runtime, payload: { model_id: 'tier-high', model_handle: handle, reasoning_effort: 'high' } },
      { runtime, payload: { model_handle: handle, reasoning_effort: 'max' } },
    ]);
  } finally {
    await sdk.close();
    for (const socket of server.clients) socket.terminate();
    await new Promise((resolve) => server.close(resolve));
  }
});
