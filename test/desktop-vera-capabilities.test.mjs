import assert from 'node:assert/strict';
import test from 'node:test';
import {
  readVeraCapabilityHints,
  withoutVeraCapabilityHints,
} from '../dist-electron/libs/runner/sdk/vera-capabilities.js';

const page = (payload) => ({ isError: false, output: JSON.stringify(payload) });
const nativeTool = (name) => ({ name, serverSlug: 'vera_native' });

test('native hints use exact listed names from both Vera discovery formats', async () => {
  const queries = [];
  const hints = await readVeraCapabilityHints(async (query) => {
    queries.push(query);
    return query.offset === 0
      ? page({
          serverSlug: 'vera_native',
          nextOffset: 52,
          tools: [
            { name: 'vera_native__vera_save_processed_email', description: 'PRIVATE_METADATA' },
            { name: 'vera_create_webhook', serverSlug: 'some_connector' },
            { name: 'vera_get_current_webhook_email' },
          ],
        })
      : page({
          nextOffset: null,
          tools: [nativeTool('vera_list_schedules'), nativeTool('vera_get_processed_email')],
        });
  }, new AbortController().signal);
  assert.deepEqual(
    queries.map(({ offset }) => offset),
    [0, 52],
  );
  assert.ok(queries.every((q) => q.area === 'native' && q.serverSlug === 'vera_native'));
  assert.match(
    hints,
    /Processed-email registry and notes: vera_get_processed_email, vera_save_processed_email/,
  );
  assert.match(hints, /Schedules and webhooks: vera_list_schedules/);
  assert.doesNotMatch(
    hints,
    /PRIVATE_METADATA|vera_create_webhook|vera_get_current_webhook_email|vera_native__/,
  );
  assert.ok(hints.length <= 2100);
  assert.equal(withoutVeraCapabilityHints('Base description' + hints), 'Base description');
});

test('unavailable, malformed, or non-advancing catalog pages keep the base description', async () => {
  for (const result of [
    { isError: true, output: 'unavailable' },
    { isError: false, output: 'invalid' },
    page({ nextOffset: 0, tools: [nativeTool('vera_list_schedules')] }),
  ])
    assert.equal(
      await readVeraCapabilityHints(async () => result, new AbortController().signal),
      '',
    );
});

test('deadline bounds optional discovery and parent cancellation still stops setup', async () => {
  const never = () => new Promise(() => {});
  assert.equal(await readVeraCapabilityHints(never, new AbortController().signal, 10), '');
  const controller = new AbortController();
  const pending = readVeraCapabilityHints(never, controller.signal);
  controller.abort(Error('turn stopped'));
  await assert.rejects(pending, /turn stopped/);
});
