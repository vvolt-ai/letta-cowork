import test from 'node:test';
import assert from 'node:assert/strict';
import { DesktopSdkSession } from '../dist-electron/libs/runner/sdk/session.js';
import { sessionErrorMessage } from '../dist-electron/libs/runner/session-error-display.js';
function fixture(record = {}) {
  let closes = 0, reads = 0;
  const owner = Object.create(DesktopSdkSession.prototype);
  Object.assign(owner, {
    ctrl: new AbortController(), closeRequested: true, handoffVerified: false, pumpFinished: true, streaming: false, sent: true, sdkTerminalSeen: false,
    _agentId: 'agent-fixture', _conversationId: 'conv-fixture', work: new Set(), children: new Set(),
    init: Promise.resolve(), sendSettled: Promise.resolve(),
    scope: { assertCurrent() {}, client: { runs: { retrieve: async id => { reads++; return { id, agent_id: 'agent-fixture', conversation_id: 'conv-fixture', status: 'completed', ...record }; } } } },
    controls: { hasSubmitted: true, ownedRuns: new Set(['run-fixture']), assertExclusive() {}, snapshot: () => ({ rejected: false }) },
    dispose: async () => { closes++; },
  });
  return { owner, get closes() { return closes; }, get reads() { return reads; } };
}
for (const status of ['completed', 'failed', 'cancelled', 'expired']) test('terminal '+status+' readback permits stale-owner cleanup, not a fabricated successful result', async () => {
  const f=fixture({status}); assert.equal(await f.owner.releaseForContinuation(new AbortController().signal),true);
  assert.equal(f.closes,1); assert.equal(f.reads,1); assert.equal(f.owner.handoffVerified,true); assert.equal(f.owner.isVerified,false); assert.equal(f.owner.ctrl.signal.aborted,true);
});
for (const record of [{status:'running'},{status:'completed',agent_id:'other'},{status:'completed',conversation_id:'other'},{id:'different-run'},{status:'completed',stop_reason:'requires_approval'},{conversation_id:undefined}]) test('active, approval-dependent or mismatched evidence does not release ownership: '+JSON.stringify(record), async () => {
  const f=fixture(record); assert.equal(await f.owner.releaseForContinuation(new AbortController().signal),false); assert.equal(f.closes,0); assert.equal(f.owner.handoffVerified,false); assert.equal(f.owner.ctrl.signal.aborted,false);
});
test('a live consumer fails fast without polling, queueing or cancelling it', async()=>{
  const f=fixture(); f.owner.closeRequested=false; f.owner.pumpFinished=false;
  assert.equal(await f.owner.releaseForContinuation(new AbortController().signal),false); assert.equal(f.reads,0); assert.equal(f.closes,0); assert.equal(f.owner.ctrl.signal.aborted,false);
});
test('unknown submitted input without scoped run IDs cannot be mistaken for an idle turn', async()=>{
  const f=fixture(); f.owner.controls.ownedRuns.clear(); assert.equal(await f.owner.releaseForContinuation(new AbortController().signal),false); assert.equal(f.reads,0); assert.equal(f.closes,0);
});
test('recovery cancellation cannot clear pending local tool effects', {timeout:1000}, async()=>{
  const f=fixture(), controller=new AbortController(); f.owner.work.add(new Promise(()=>{}));
  const pending=f.owner.releaseForContinuation(controller.signal); const cancelled=assert.rejects(pending); setImmediate(()=>controller.abort()); await cancelled;
  assert.equal(f.closes,0); assert.equal(f.owner.handoffVerified,false); assert.equal(f.owner.ctrl.signal.aborted,false);
});
test('ownership failure is explained without a misleading wait-five-minutes instruction',()=>{
  for(const code of ['SDK_PREVIOUS_TURN_ACTIVE_OR_UNVERIFIED','SDK_CONVERSATION_ACTIVE']) { const message=sessionErrorMessage(Error(code)); assert.match(message,/did not send a message/); assert.match(message,/Other conversations/); assert.doesNotMatch(message,/5 minutes|sign in|Authentication failed/); }
});
test('refusal diagnostics name the local reason without prompts, run IDs or raw errors',async()=>{
 const old=console.info,events=[];console.info=(...args)=>events.push(args.join(' '));
 try{
  const f=fixture();f.owner.controls.ownedRuns.clear();f.owner._conversationId='private-conversation-must-not-log';
  assert.equal(await f.owner.releaseForContinuation(new AbortController().signal),false);
  assert(events.some(e=>e.includes('owned_run_ids_unavailable')));
  const broken=fixture();broken.owner.scope.client.runs.retrieve=async()=>{throw Error('synthetic-private-error-payload');};
  assert.equal(await broken.owner.releaseForContinuation(new AbortController().signal),false);
  assert(events.some(e=>e.includes('read_or_cleanup_failed')));
  const text=events.join('\n');for(const secret of ['private-conversation-must-not-log','synthetic-private-error-payload','run-fixture'])assert(!text.includes(secret));
  assert.equal(f.closes,0);assert.equal(broken.closes,0);
 }finally{console.info=old;}
});
