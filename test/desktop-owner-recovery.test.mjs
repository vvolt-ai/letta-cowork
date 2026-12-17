import test from 'node:test';
import assert from 'node:assert/strict';
import { DesktopSdkSession } from '../dist-electron/libs/runner/sdk/session.js';
import { shutdownDesktopSdkSessions } from '../dist-electron/libs/runner/sdk/index.js';
import { sessionErrorMessage } from '../dist-electron/libs/runner/session-error-display.js';

function fixture() {
  const calls = [];
  const owner = new DesktopSdkSession({ agentId: 'agent-fixture', conversationId: 'conv-fixture' });
  Object.assign(owner, {
    closeRequested: true,
    pumpFinished: true,
    sent: true,
    scope: { assertCurrent() {}, client: { runs: { retrieve() { assert.fail('must not verify the old run'); } } } },
    binding: { detach() { calls.push('revoke'); } },
    native: { close() { calls.push('close'); }, abort() { assert.fail('must not send Stop'); } },
  });
  return { owner, calls };
}

test('an abandoned native owner detaches without proving that backend work stopped', async () => {
  const { owner, calls } = fixture();
  assert.equal(await owner.releaseForContinuation(new AbortController().signal), true);
  assert.deepEqual(calls, ['revoke', 'close']);
  assert.equal(owner.ctrl.signal.aborted, true);
  assert.equal(owner.isVerified, false);
  await assert.rejects(owner.abort(), /SDK_STOP_UNVERIFIED/);
});

for (const state of ['streaming', 'active', 'local-work', 'aborted', 'changed-scope']) {
  test(`cannot detach a ${state} local owner for continuation`, async () => {
    const { owner, calls } = fixture(), controller = new AbortController();
    try {
      if (state === 'streaming') owner.streaming = true;
      if (state === 'active') Object.assign(owner, { closeRequested: false, pumpFinished: false });
      if (state === 'local-work') owner.work.add(new Promise(() => {}));
      if (state === 'aborted') controller.abort();
      if (state === 'changed-scope') owner.scope.assertCurrent = () => { throw Error('account changed'); };
      if (state === 'aborted' || state === 'changed-scope') await assert.rejects(owner.releaseForContinuation(controller.signal));
      else assert.equal(await owner.releaseForContinuation(controller.signal), false);
      assert.deepEqual(calls, []);
      assert.equal(owner.ctrl.signal.aborted, false);
    } finally { await owner.detachLocal(); }
  });
}

test('quit-style detachment only closes local resources, even without a terminal receipt', async () => {
  const { owner, calls } = fixture();
  owner.streaming = true;
  await Promise.all([owner.detachLocal(), owner.detachLocal()]);
  assert.deepEqual(calls, ['revoke', 'close']);
  assert.equal(owner.isVerified, false);
});

test('ownership error says this attempt was not sent, without a misleading wait-five-minutes instruction', () => {
  for (const code of ['SDK_PREVIOUS_TURN_ACTIVE_OR_UNVERIFIED','SDK_CONVERSATION_ACTIVE']) {
    const message = sessionErrorMessage(Error(code));
    assert.match(message, /did not send a message/);
    assert.match(message, /Other conversations/);
    assert.doesNotMatch(message, /5 minutes|sign in|Authentication failed/);
  }
});

test('desktop SDK shutdown detaches active and abandoned turns without invoking Stop', async () => {
  const active = fixture(), abandoned = fixture();
  active.owner.streaming = true;
  for (const {owner} of [active, abandoned]) owner.abort = () => assert.fail('Quit must not call Stop');
  await shutdownDesktopSdkSessions();
  assert.deepEqual(active.calls, ['revoke', 'close']);
  assert.deepEqual(abandoned.calls, ['revoke', 'close']);
});
