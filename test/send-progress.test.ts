import { afterEach, beforeEach, expect, test } from 'bun:test';
import { composerDraftKey, useAppStore } from '../src/ui/store/useAppStore';
import { sendPrompt } from '../src/ui/utils/send-prompt';
import {
  SendProgressTracker,
  sendProgress,
  sendProgressLabel,
} from '../src/ui/utils/send-progress';
import type { ClientEvent, ServerEvent } from '../src/ui/types';

const store = () => useAppStore.getState();
const emit = (event: ServerEvent) => store().handleServerEvent(event);
const select = (id: string) => {
  emit({ type: 'session.status', payload: { sessionId: id, status: 'idle' } });
  store().setActiveSessionId(id, false);
};
const message = (id: string): Extract<ClientEvent, { type: 'session.continue' }> => ({
  type: 'session.continue',
  payload: { sessionId: id, prompt: 'Fixture request' },
});
const queued = (id: string, requestId: string) =>
  emit({
    type: 'session.messageAdmission',
    payload: {
      sessionId: id,
      requestId: `native-${requestId}`,
      clientRequestId: requestId,
      state: 'queued',
    },
  });
beforeEach(() => store().resetOrganizationState());
afterEach(() => sendProgress.reset());

test('synchronous send feedback precedes IPC acknowledgment and duplicate dispatch is refused', async () => {
  select('conv-a');
  store().setPrompt('Draft A');
  const calls: ClientEvent[] = [];
  const pending = sendPrompt((event) => calls.push(event), message('conv-a'));
  const id = sendProgress.get('chat:conv-a')!.id;
  expect(sendProgressLabel(sendProgress.get('chat:conv-a')!)).toBe('Sending your message…');
  expect(store().prompt).toBe('Draft A');
  await expect(sendPrompt((event) => calls.push(event), message('conv-a'))).rejects.toThrow(
    'awaiting acknowledgment',
  );
  expect(calls).toHaveLength(1);
  queued('conv-a', 'wrong-id');
  expect(sendProgress.get('chat:conv-a')!.phase).toBe('sending');
  emit({
    type: 'session.sendProgress',
    payload: { clientRequestId: id, sessionId: 'conv-a', phase: 'preparing' },
  });
  expect(store().prompt).toBe('Draft A');
  queued('conv-a', id);
  await pending;
  expect(store().prompt).toBe('');
  expect(sendProgress.get('chat:conv-a')!.phase).toBe('queued');
  emit({
    type: 'session.messageAdmission',
    payload: {
      sessionId: 'conv-a',
      requestId: `native-${id}`,
      clientRequestId: id,
      state: 'dispatched',
    },
  });
  expect(sendProgress.get('chat:conv-a')!.phase).toBe('preparing');
  emit({
    type: 'stream.user_prompt',
    payload: { sessionId: 'conv-a', clientRequestId: id, prompt: 'Fixture request' },
  });
  expect(sendProgress.get('chat:conv-a')).toBeUndefined();
});

test('synchronous transport failure and explicit rejection retain the draft and allow deliberate retry', async () => {
  select('conv-a');
  store().setPrompt('Keep me');
  await expect(
    sendPrompt(() => {
      throw new Error('No transport');
    }, message('conv-a')),
  ).rejects.toThrow('not accepted');
  expect(store().prompt).toBe('Keep me');
  expect(sendProgress.get('chat:conv-a')!.phase).toBe('failed');
  const pending = sendPrompt(() => {}, message('conv-a'));
  const id = sendProgress.get('chat:conv-a')!.id;
  emit({
    type: 'session.sendProgress',
    payload: { clientRequestId: id, sessionId: 'conv-a', phase: 'failed' },
  });
  await expect(pending).rejects.toThrow('not accepted');
  expect(store().prompt).toBe('Keep me');
});

test('late acceptance never clears newer typing, even a delete-and-retype of the same string', async () => {
  select('conv-a');
  store().setPrompt('Same text');
  const pending = sendPrompt(() => {}, message('conv-a'));
  const id = sendProgress.get('chat:conv-a')!.id;
  store().setPrompt('');
  store().setPrompt('Same text');
  queued('conv-a', id);
  await pending;
  expect(store().prompt).toBe('Same text');
});

test('late receipt clears only the originating stored draft and does not steal another conversation', async () => {
  select('conv-a');
  store().setPrompt('A');
  const pending = sendPrompt(() => {}, message('conv-a'));
  const id = sendProgress.get('chat:conv-a')!.id;
  select('conv-b');
  store().setPrompt('B');
  queued('conv-a', id);
  await pending;
  expect(store().activeSessionId).toBe('conv-b');
  expect(store().prompt).toBe('B');
  expect(store().composerDrafts['chat:conv-a']).toBe('');
});

test('new conversation status cannot consume the draft before exact prompt acceptance', async () => {
  store().setNewConversationAgentId('agent-fixture');
  store().setPrompt('First request');
  store().setPendingStart(true);
  const scope = composerDraftKey(store());
  const pending = sendPrompt(() => {}, {
    type: 'session.start',
    payload: { title: 'Fixture', prompt: 'First request' },
  });
  const id = sendProgress.get(scope)!.id;
  emit({ type: 'session.status', payload: { sessionId: 'conv-new', status: 'running' } });
  expect(store().activeSessionId).toBeNull();
  expect(store().prompt).toBe('First request');
  store().setPrompt('Newer unsent draft');
  emit({
    type: 'stream.user_prompt',
    payload: { sessionId: 'conv-new', prompt: 'First request', clientRequestId: id },
  });
  await pending;
  expect(store().activeSessionId).toBe('conv-new');
  expect(store().prompt).toBe('Newer unsent draft');
  expect(store().pendingStart).toBe(false);
  emit({
    type: 'session.status',
    payload: { sessionId: 'conv-new', status: 'running', agentName: 'Fixture' },
  });
  expect(store().prompt).toBe('Newer unsent draft');
});

test('embedded composer admission does not clear or select the main composer', async () => {
  select('conv-main');
  store().setPrompt('Main draft');
  store().setComposerDraft('chat:conv-embedded', 'Embedded draft');
  const pending = sendPrompt(() => {}, message('conv-embedded'), 'chat:conv-embedded');
  const id = sendProgress.get('chat:conv-embedded')!.id;
  queued('conv-embedded', id);
  await pending;
  expect(store().composerDrafts['chat:conv-embedded']).toBe('');
  expect(store().activeSessionId).toBe('conv-main');
  expect(store().prompt).toBe('Main draft');
});

test('older queued receipts cannot release a newer pending admission', async () => {
  select('conv-a');
  store().setPrompt('One');
  const first = sendPrompt(() => {}, message('conv-a'));
  const old = sendProgress.get('chat:conv-a')!.id;
  queued('conv-a', old);
  await first;
  store().setPrompt('Two');
  const next = sendPrompt(() => {}, message('conv-a'));
  const id = sendProgress.get('chat:conv-a')!.id;
  emit({
    type: 'session.messageAdmission',
    payload: {
      sessionId: 'conv-a',
      requestId: `native-${old}`,
      clientRequestId: old,
      state: 'cancelled',
    },
  });
  expect(sendProgress.get('chat:conv-a')!.id).toBe(id);
  expect(store().prompt).toBe('Two');
  queued('conv-a', id);
  await next;
});

test('account reset rejects local waits and late receipts cannot touch a new account draft', async () => {
  select('conv-a');
  store().setPrompt('Private old draft');
  const pending = sendPrompt(() => {}, message('conv-a'));
  const rejected = pending.catch(error => error as Error);
  const id = sendProgress.get('chat:conv-a')!.id;
  store().resetOrganizationState();
  store().setPrompt('New account draft');
  expect((await rejected)?.message).toContain('scope changed');
  queued('conv-a', id);
  expect(store().prompt).toBe('New account draft');
  expect(store().globalError).toBeNull();
});

test('slow acknowledgment becomes uncertainty, never failed delivery, automatic resend or cleared input', async () => {
  const tracker = new SendProgressTracker(1);
  const request = tracker.begin('chat:slow', 'conv-slow');
  await Bun.sleep(10);
  expect(tracker.get('chat:slow')!.phase).toBe('unconfirmed');
  expect(tracker.locked('chat:slow')).toBe(true);
  expect(sendProgressLabel(tracker.get('chat:slow')!)).toContain('do not resend');
  tracker.observe({
    type: 'stream.user_prompt',
    payload: { sessionId: 'conv-slow', clientRequestId: request.id, prompt: 'Fixture' },
  });
  await request.accepted;
  tracker.reset();
});

test.each(['idle', 'running', 'completed'] as const)('cold-start history (%s) cannot reset an accepted live turn to Ready', status => {
  select('conv-cold');
  emit({type:'stream.user_prompt',payload:{sessionId:'conv-cold',prompt:'Synthetic first message'}});
  const before=store().sessions['conv-cold'].ephemeral;
  expect(before.status).toBe('thinking');
  emit({type:'session.history',payload:{sessionId:'conv-cold',status,messages:[],hasMore:false}});
  const after=store().sessions['conv-cold'];
  expect(after.ephemeral.status).toBe('thinking');
  expect(after.ephemeral.turnStartedAt).toBe(before.turnStartedAt);
  expect(after.status).toBe('running');
  expect(after.hydrated).toBe(true);
});

test('late startup session metadata cannot demote a live turn before history hydration', () => {
  select('conv-cold');
  emit({type:'stream.user_prompt',payload:{sessionId:'conv-cold',prompt:'Synthetic first message'}});
  emit({type:'session.list',payload:{sessions:[{id:'conv-cold',title:'Fixture',status:'idle',createdAt:1,updatedAt:1}]}});
  expect(store().sessions['conv-cold'].status).toBe('running');
  expect(store().sessions['conv-cold'].ephemeral.status).toBe('thinking');
});

test('historical backend running status alone never invents live progress', () => {
  select('conv-historical');
  emit({type:'session.history',payload:{sessionId:'conv-historical',status:'running',messages:[],hasMore:false}});
  expect(store().sessions['conv-historical'].ephemeral.status).toBe('idle');
});

test('an actual terminal event still ends live progress after cold history hydration', () => {
  select('conv-cold');
  emit({type:'stream.user_prompt',payload:{sessionId:'conv-cold',prompt:'Synthetic first message'}});
  emit({type:'session.history',payload:{sessionId:'conv-cold',status:'idle',messages:[],hasMore:false}});
  emit({type:'session.status',payload:{sessionId:'conv-cold',status:'completed'}});
  expect(store().sessions['conv-cold'].ephemeral.status).toBe('completed');
  emit({type:'session.history',payload:{sessionId:'conv-cold',status:'running',messages:[],hasMore:false}});
  expect(store().sessions['conv-cold'].ephemeral.status).not.toBe('thinking');
});
