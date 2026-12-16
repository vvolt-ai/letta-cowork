import test from 'node:test';
import assert from 'node:assert/strict';
import { requireLettaRegistryTarget, discoverRegisteredLettaAgents } from '../dist-electron/services/agents/provider-registry.js';
const connection = '11111111-1111-4111-8111-111111111111';
const target = { agentId: 'agent-existing', executionProvider: 'letta', connectionId: connection, requestedConnectionId: 'organization-default', configurationRevision: 1 };
function fixture(reply = target) {
  const calls = []; let active = true;
  const api = { apiBaseUrl: 'https://fixture.invalid', request: async (path, options) => { calls.push({ path, options }); return reply; } };
  const input = { agentId: target.agentId, expectedRuntimeBaseUrl: api.apiBaseUrl + '/letta/runtime', assertCurrent: () => { if (!active) throw Error('ACTOR_CHANGED'); } };
  return { api, input, calls, revoke: () => { active = false; } };
}
test('registry target retains the exact existing ID and selected account without passing credentials', async () => {
  const f = fixture(); const result = await requireLettaRegistryTarget(f.api, f.input);
  assert.equal(result.agentId, target.agentId); assert.equal(result.connectionId, connection); assert(Object.isFrozen(result));
  assert.deepEqual(f.calls[0].options.body, { agentId: target.agentId, connectionId: 'organization-default' });
  assert.equal(f.calls[0].path, '/agent-registry/execution-target');
});
test('OpenAI/unknown providers with agent- IDs never become Letta targets', async () => {
  for (const executionProvider of ['openai', 'unknown', undefined]) {
    const f = fixture({ ...target, executionProvider });
    await assert.rejects(requireLettaRegistryTarget(f.api, f.input), /NO_LETTA_FALLBACK/);
    assert.equal(f.calls.length, 1);
  }
});
test('origin, account, agent, revision and actor mismatches fail closed', async () => {
  const f = fixture(); await assert.rejects(requireLettaRegistryTarget(f.api, { ...f.input, expectedRuntimeBaseUrl: 'https://other.invalid/letta/runtime' }), /ORIGIN/); assert.equal(f.calls.length, 0);
  for (const patch of [{ agentId: 'agent-other' }, { requestedConnectionId: 'other' }, { connectionId: 'not-uuid' }, { configurationRevision: 0 }]) {
    const g = fixture({ ...target, ...patch }); await assert.rejects(requireLettaRegistryTarget(g.api, g.input), /TARGET_MISMATCH/);
  }
  const g = fixture(); g.api.request = async () => { g.revoke(); return target; }; await assert.rejects(requireLettaRegistryTarget(g.api, g.input), /ACTOR_CHANGED/);
});
test('cancellation and server errors do not invoke alternate accounts or legacy listing', async () => {
  const f = fixture(), controller = new AbortController(); controller.abort();
  await assert.rejects(requireLettaRegistryTarget(f.api, { ...f.input, signal: controller.signal })); assert.equal(f.calls.length, 0);
  const g = fixture(); g.api.request = async () => { throw Error('MEMBERSHIP_REVOKED'); };
  await assert.rejects(requireLettaRegistryTarget(g.api, g.input), /MEMBERSHIP_REVOKED/);
});
test('discovery uses explicit registration/catalog API and preserves favorites/account scope', async () => {
  const f = fixture({ items: [{ id: 'agent-existing', executionProvider: 'letta' }], next_cursor: null });
  const rows = await discoverRegisteredLettaAgents(f.api, { query: 'Search', favoritesOnly: true, assertCurrent: f.input.assertCurrent });
  assert.equal(rows[0].id, 'agent-existing'); assert.deepEqual(f.calls[0].options.body, { query: 'Search', favoritesOnly: true, connectionId: 'organization-default' });
});
