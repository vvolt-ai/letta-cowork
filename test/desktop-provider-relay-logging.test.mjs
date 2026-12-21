import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { startDesktopAppServer } from '../dist-electron/services/letta-runtime/native-host.js';

test('relay logs distinguish local admission from transport failures without exposing request data', { timeout: 15000 }, async (t) => {
  const root = await fs.mkdtemp(join(tmpdir(), 'cowork-relay-logging-'));
  const cliPath = join(root, 'fixture.cjs');
  // The fixture reports the loopback relay address as its readiness URL so
  // the test can send requests through the real relay without a live provider.
  await fs.writeFile(cliPath, `
    console.log('Listening on ' + process.env.LETTA_BASE_URL.replace(/^http:/, 'ws:'));
    setInterval(() => {}, 1000);
  `);
  const logs = t.mock.method(console, 'warn', () => {});
  let binding;
  let upstreamRequests = 0;
  try {
    binding = await startDesktopAppServer({
      agentId: 'fixture-agent',
      conversationId: 'fixture-parent',
      cwd: root,
      profileRoot: root,
      cliPath,
      signal: new AbortController().signal,
      assertCurrent() {},
      authorizeRelayRequest(_method, path) {
        if (path.endsWith('/released-fixture/messages'))
          throw Error('SDK_POOL_MODEL_LEASE_RELEASED');
        if (path.endsWith('/private-child-id/messages'))
          throw Error('SDK_POOL_MODEL_SCOPE_UNVERIFIED');
      },
      provider: {
        baseURL: 'https://fixture.invalid/v1',
        apiKey: 'fixture-provider-secret',
        async fetch() {
          upstreamRequests++;
          if (upstreamRequests === 1) {
            const cause = Object.assign(Error('private transport error'), { code: 'ECONNRESET' });
            throw new TypeError('private upstream URL', { cause });
          }
          throw Error('SDK_RELAY_FAKE_SECRET private arbitrary exception');
        },
      },
    });
    const relay = binding.url.replace(/^ws:/, 'http:');
    const token = binding.secretValues[0];
    for (const id of ['released-fixture', 'private-child-id', 'fixture-parent', 'fixture-parent']) {
      const response = await fetch(`${relay}/v1/conversations/${id}/messages?private-query=value`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ prompt: 'private request body' }),
      });
      const denied = id === 'released-fixture';
      assert.equal(response.status, denied ? 403 : 502);
      assert.deepEqual(await response.json(), { error: denied ? 'Scoped SDK model input denied.' : 'Scoped SDK provider relay failed.' });
      if (denied) assert.equal(upstreamRequests, 0);
    }
    assert.equal(upstreamRequests, 2);
    const expected = (phase, code) => ['[sdk-provider-relay] ' + JSON.stringify({
      event: 'relay_failure', requestKind: 'model_input', phase, code, responseStarted: false,
    })];
    assert.deepEqual(logs.mock.calls.map((call) => call.arguments), [
      expected('admission', 'SDK_POOL_MODEL_LEASE_RELEASED'),
      expected('admission', 'SDK_POOL_MODEL_SCOPE_UNVERIFIED'),
      expected('upstream_fetch', 'ECONNRESET'),
      expected('upstream_fetch', 'UNCLASSIFIED'),
    ]);
  } finally {
    await binding?.close();
    await fs.rm(root, { recursive: true, force: true });
  }
});
