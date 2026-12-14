import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';

globalThis.fixtureProgressEvents = [];
globalThis.fixtureProgressUnavailable = false;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === './utils.js' && context.parentURL?.endsWith('/session/send-progress.js'))
      return {
        url:
          'data:text/javascript,' +
          encodeURIComponent(
            'export function broadcast(event){if(globalThis.fixtureProgressUnavailable)throw Error("renderer gone");globalThis.fixtureProgressEvents.push(event)}',
          ),
        shortCircuit: true,
      };
    return next(specifier, context);
  },
});
const { emitSendProgress } = await import('../dist-electron/ipc/handlers/session/send-progress.js');
hooks.deregister();
test('legacy sends need no correlation ID and no extra receipt', () => {
  emitSendProgress({}, 'preparing');
  assert.deepEqual(globalThis.fixtureProgressEvents, []);
});
test('progress receipts retain the exact request and conversation identity', () => {
  emitSendProgress({ clientRequestId: 'client-fixture', sessionId: 'conv-fixture' }, 'preparing');
  assert.deepEqual(globalThis.fixtureProgressEvents.at(-1), {
    type: 'session.sendProgress',
    payload: { clientRequestId: 'client-fixture', sessionId: 'conv-fixture', phase: 'preparing' },
  });
  emitSendProgress({ clientRequestId: 'client-new' }, 'failed');
  assert.equal(globalThis.fixtureProgressEvents.at(-1).payload.clientRequestId, 'client-new');
});
test('a disposed renderer cannot turn optional progress into a send execution failure', () => {
  globalThis.fixtureProgressUnavailable = true;
  assert.doesNotThrow(() => emitSendProgress({ clientRequestId: 'client-fixture' }, 'preparing'));
  globalThis.fixtureProgressUnavailable = false;
});
