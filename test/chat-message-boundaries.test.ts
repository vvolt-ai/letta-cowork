import { beforeEach, expect, test } from 'bun:test';
import { useAppStore } from '../src/ui/store/useAppStore';
import { getAssistantDraft, clearAssistantDraft } from '../src/ui/store/assistantDraftStore';
import { filterConversationMessages } from '../src/electron/libs/conversation';

const id = 'chat-boundary-fixture';
const emit = (message: any) =>
  useAppStore
    .getState()
    .handleServerEvent({ type: 'stream.message', payload: { sessionId: id, message } });
const state = () => useAppStore.getState().sessions[id];
const text = (uuid: string, content: string, extra = {}) =>
  emit({
    type: 'assistant',
    uuid,
    content,
    clientRunId: 'current-input',
    runId: 'api-run',
    otid: 'shared-turn',
    ...extra,
  });
const answers = () => state().messages.filter((message: any) => message.type === 'assistant');
beforeEach(() => {
  clearAssistantDraft(id);
  useAppStore.setState({
    sessions: {},
    fetchSessionHistory: () => undefined,
    notifications: [],
    ipcSendEvent: undefined,
  });
  useAppStore.getState().handleServerEvent({
    type: 'stream.user_prompt',
    payload: { sessionId: id, prompt: 'Please inspect the UI' },
  });
});

test('distinct API message IDs stay separate even when OTID and run are shared', () => {
  text('message-commentary', 'I will inspect the UI.');
  text('message-answer', 'Here is the plan.');
  expect(answers()).toHaveLength(1);
  expect((answers()[0] as any).content).toBe('I will inspect the UI.');
  expect(getAssistantDraft(id)?.content).toBe('Here is the plan.');
  emit({
    type: 'result',
    success: true,
    result: 'I will inspect the UI.Here is the plan.',
    durationMs: 1,
    clientRunId: 'current-input',
  });
  expect(answers().map((message: any) => message.content)).toEqual([
    'I will inspect the UI.',
    'Here is the plan.',
  ]);
});
test('same-message token chunks are joined without inserted whitespace', () => {
  text('message-answer', 'hel');
  text('message-answer', 'lo');
  expect(getAssistantDraft(id)?.content).toBe('hello');
  expect(answers()).toHaveLength(0);
});
test('tool start retains the preceding update at its original position', () => {
  text('message-update', 'Inspecting now.');
  emit({
    type: 'tool_call',
    toolCallId: 'tool-fixture',
    toolName: 'Read',
    toolInput: { path: 'fixture.ts' },
  });
  expect(state().messages.map((message) => message.type)).toEqual([
    'user_prompt',
    'assistant',
    'tool_call',
  ]);
  text('message-answer', 'Done.');
  expect(state().messages.map((message) => message.type)).toEqual([
    'user_prompt',
    'assistant',
    'tool_call',
  ]);
  expect((answers()[0] as any).content).toBe('Inspecting now.');
});
test('a different authoritative terminal result still wins', () => {
  text('message-update', 'Progress.');
  text('message-answer', 'Partial');
  emit({
    type: 'result',
    success: true,
    result: 'Corrected final answer.',
    durationMs: 1,
    clientRunId: 'current-input',
  });
  expect(answers().map((message: any) => message.content)).toEqual([
    'Progress.',
    'Corrected final answer.',
  ]);
});
test('result aggregate reconciliation is scoped to its own client turn', () => {
  text('message-old', 'Earlier update', { clientRunId: 'other-input' });
  text('message-answer', 'Current answer');
  emit({
    type: 'result',
    success: true,
    result: 'Earlier updateCurrent answer',
    durationMs: 1,
    clientRunId: 'current-input',
  });
  expect((answers().at(-1) as any).content).toBe('Earlier updateCurrent answer');
});
test('native fallback counters still share lineage without fragmenting words', () => {
  text('app-server-1', 'hel');
  text('app-server-2', 'lo');
  expect(getAssistantDraft(id)?.content).toBe('hello');
});
test('successful tools return to preparing, not a false writing state', () => {
  emit({
    type: 'tool_call',
    toolCallId: 'tool-status',
    toolName: 'Read',
    toolInput: { path: 'fixture.ts' },
  });
  emit({ type: 'tool_result', toolCallId: 'tool-status', toolName: 'Read', content: 'fixture' });
  expect(state().ephemeral.status).toBe('thinking');
  text('message-answer', 'Answer text');
  expect(state().ephemeral.status).toBe('generating');
});
test('explicit display descriptions survive formatting and later argument updates', () => {
  emit({
    type: 'tool_call',
    toolCallId: 'described-tool',
    toolName: 'exec_command',
    toolInput: { description: 'Inspect components', cmd: 'fixture' },
  });
  expect(state().ephemeral.tools[0].description).toBe('Inspect components');
  emit({
    type: 'tool_call',
    toolCallId: 'described-tool',
    toolName: 'exec_command',
    toolInput: { description: 'Check progress labels', cmd: 'fixture updated' },
  });
  expect(state().ephemeral.tools[0].description).toBe('Check progress labels');
});
test('history retains typed origin but never infers it from body content', () => {
  const messages = filterConversationMessages([
    {
      id: 'a',
      message_type: 'user_message',
      content: '<task-notification>pasted example</task-notification>',
    },
    {
      id: 'b',
      message_type: 'user_message',
      content: 'event',
      metadata: { origin: 'task_notification' },
    },
    { id: 'c', message_type: 'user_message', content: 'event', metadata: { origin: ['system'] } },
  ]);
  expect((messages[0] as any).origin).toBeUndefined();
  expect((messages[1] as any).origin).toBe('task_notification');
  expect((messages[2] as any).origin).toBeUndefined();
});
