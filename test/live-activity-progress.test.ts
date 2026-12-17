import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TurnProgress } from '../src/ui/features/chat/components/TurnProgress';
import { ToolExecutionBlock } from '../src/ui/features/chat/components/ToolBlocks';
import { ActivityStreamBlock } from '../src/ui/features/chat/components/ActivityStreamBlock';
import { progressSnapshot, type ProgressTool } from '../src/ui/features/chat/progress';
import { normalizeReasoning } from '../src/ui/features/chat/components/ChatTimeline/utils/groupMessages';
import { useAppStore } from '../src/ui/store/useAppStore';
import {
  getAssistantDraftUpdatedAt,
  clearAssistantDraft,
  setAssistantDraft,
} from '../src/ui/store/assistantDraftStore';

const tool = (extra: Partial<ProgressTool> = {}): ProgressTool => ({
  name: 'exec_command',
  description: 'Run scoped tests',
  input: 'PRIVATE_COMMAND_FIXTURE',
  status: 'running',
  startedAt: 1000,
  ...extra,
});
const view = (extra: Partial<Parameters<typeof progressSnapshot>[0]> = {}) =>
  progressSnapshot({ status: 'thinking', tools: [], startedAt: 1000, now: 5000, ...extra });

test('activity distinguishes agent notes from confirmed actions rather than counting fake progress updates', () => {
  const html = renderToStaticMarkup(createElement(ActivityStreamBlock, {
    isLive: true, entries: [{ kind: 'reasoning', id: 'note', steps: ['First note', 'Second note'] },
      { kind: 'tool', id: 'action', name: 'Read', status: 'running' }],
  }));
  expect(html).toContain('1 action');
  expect(html).toContain('1 running');
  expect(html).toContain('2 agent notes');
  expect(html).not.toContain('2 updates');
});

test('startup is an accepted request, not an invented model or preparation stage', () => {
  expect(view().title).toBe('Waiting for a reply');
  expect(view().lastAt).toBeUndefined();
  expect(view().detail).toContain('Your message was received');
  const slow = view({ now: 25000 });
  expect(slow.title).toBe('Taking a little longer');
  expect(slow.detail).toContain('still waiting for the first reply');
  expect(slow.lastAt).toBeUndefined();
});
test('initial progress has no empty activity section or fake freshness', () => {
  const html = renderToStaticMarkup(createElement(TurnProgress, { status: 'thinking', agentName: 'Fixture assistant' }));
  expect(html).toContain('Waiting for a reply');
  expect(html).toContain('Fixture assistant');
  expect(html).not.toContain('Activity details');
  expect(html).not.toContain('activity-freshness');
});
test('actual running tools outrank generic thinking and include real duration', () => {
  const progress = view({ tools: [tool()] });
  expect(progress.title).toBe('Run scoped tests');
  expect(progress.detail).toContain('4s');
  expect(JSON.stringify(progress)).not.toContain('Preparing a response');
});
test('parallel execution remains explicit without inventing percentages', () => {
  const progress = view({ tools: [tool(), tool({ name: 'Read', description: 'Read fixtures' })] });
  expect(progress.title).toBe('2 actions running');
  expect(progress.running).toHaveLength(2);
});
test('a tool return does not prove a background process or entire task completed', () => {
  const progress = view({ tools: [tool({ status: 'completed', finishedAt: 4000 })] });
  expect(progress.title).toBe('Result received');
  expect(progress.returned).toBe(1);
  expect(progress.lastAt).toBe(4000);
  expect(progress.detail).toBe('Run scoped tests');
});
test('an update without a displayable action keeps a single clear waiting label', () => {
  const progress = view({ activityAt: 4000 });
  expect(progress.title).toBe('Waiting for a reply');
  expect(progress.detail).toBeUndefined();
});
test('a failed action is not a failed request', () => {
  const progress = view({ tools: [tool({ status: 'failed', finishedAt: 4000 })] });
  expect(progress.title).toBe('An action failed');
  expect(progress.detail).toBe('Run scoped tests');
  expect(progress.returned).toBe(0);
});
test('quiet intervals retain running evidence and do not become invented failures', () => {
  expect(view({ now: 40000, activityAt: 2000 }).title).toBe('Taking a little longer');
  const progress = view({ now: 40000, tools: [tool()] });
  expect(progress.title).toBe('Run scoped tests');
  expect(progress.quiet).toBe(true);
  expect(progress.failed).toBe(0);
});
test('old and future timestamps cannot make a new turn falsely fresh', () => {
  expect(view({ activityAt: 999 }).lastAt).toBeUndefined();
  expect(view({ activityAt: 999999 }).lastAt).toBeUndefined();
});
test('approval, explicit stop and completion verification retain authority over tools', () => {
  expect(view({ status: 'waiting_approval', tools: [tool()] }).title).toBe(
    'Your approval is needed',
  );
  expect(view({ stopState: 'stopping', tools: [tool()] }).title).toContain('awaiting confirmation');
  expect(view({ verifyingCompletion: true, tools: [tool()] }).title).toBe('Verifying completion');
});
test('recent results are ordered by receipt time and failed attempts stay distinct', () => {
  const progress = view({
    tools: [
      tool({ status: 'failed', finishedAt: 4000 }),
      tool({ name: 'Read', status: 'completed', finishedAt: 2000 }),
    ],
  });
  expect(progress.recent[0].status).toBe('failed');
  expect(progress.failed).toBe(1);
  expect(progress.returned).toBe(1);
});
test('streamed adjacent Markdown headings are separate presentation rows', () => {
  expect(normalizeReasoning('**Review files****Run tests****Check assets**')).toEqual([
    '**Review files**',
    '**Run tests**',
    '**Check assets**',
  ]);
  expect(normalizeReasoning('**Review files****Run')).toEqual(['**Review files**', '**Run']);
  expect(normalizeReasoning('Ordinary summary\nSecond line')).toEqual([
    'Ordinary summary',
    'Second line',
  ]);
});
test('only content/tool/init receipt advances freshness; queue/history do not reset it', () => {
  const id = 'freshness-fixture';
  useAppStore.setState({ fetchSessionHistory: () => undefined });
  const send = (type: string, extra = {}) =>
    useAppStore.getState().handleServerEvent({
      type: 'stream.message',
      payload: { sessionId: id, message: { type, ...extra } as any },
    });
  useAppStore
    .getState()
    .handleServerEvent({
      type: 'stream.user_prompt',
      payload: { sessionId: id, prompt: 'Fixture' },
    });
  expect(useAppStore.getState().sessions[id].ephemeral.activityAt).toBeUndefined();
  send('tool_call', { toolCallId: 'call-fixture', toolName: 'Read', toolInput: {} });
  const session = useAppStore.getState().sessions[id];
  expect(session.ephemeral.activityAt).toBeGreaterThan(0);
  const before = Date.now() - 5000;
  useAppStore.setState((state) => ({
    sessions: {
      ...state.sessions,
      [id]: {
        ...session,
        ephemeral: { ...session.ephemeral, activityAt: before },
      },
    },
  }));
  send('loop_status');
  send('queue_update');
  useAppStore.getState().handleServerEvent({
    type: 'session.history',
    payload: {
      sessionId: id,
      status: 'idle',
      messages: [],
      hasMore: false,
    },
  });
  expect(useAppStore.getState().sessions[id].ephemeral.activityAt).toBe(before);
  send('reasoning', { id: 'summary-fixture', content: 'Public summary fixture' });
  expect(useAppStore.getState().sessions[id].ephemeral.status).toBe('running_tool');
  expect(useAppStore.getState().sessions[id].ephemeral.activityAt).toBeGreaterThan(before);
  send('tool_result', { toolCallId: 'call-fixture', toolName: 'Read', content: 'Fixture return' });
  send('tool_call', {
    toolCallId: 'call-fixture',
    toolName: 'Read',
    toolInput: { description: 'Late metadata' },
  });
  expect(useAppStore.getState().sessions[id].ephemeral.tools[0].status).toBe('completed');
  expect(useAppStore.getState().sessions[id].ephemeral.status).not.toBe('running_tool');
  useAppStore
    .getState()
    .handleServerEvent({
      type: 'stream.user_prompt',
      payload: { sessionId: id, prompt: 'New fixture' },
    });
  expect(useAppStore.getState().sessions[id].ephemeral.activityAt).toBeUndefined();
});

test('default progress and description headers never expose arbitrary command/output text', () => {
  const input = JSON.stringify({
    cmd: 'PRIVATE_COMMAND_FIXTURE',
    description: 'Review project files',
  });
  const html = renderToStaticMarkup(
    createElement(TurnProgress, {
      status: 'thinking',
      tools: [tool({ input, description: 'Review project files' })],
    }),
  );
  expect(html).toContain('Review project files');
  expect(html).not.toContain('PRIVATE_COMMAND_FIXTURE');
  const header = renderToStaticMarkup(
    createElement(ToolExecutionBlock, {
      name: 'exec_command',
      description: 'Review project files',
      status: 'running',
      input,
      output: 'PRIVATE_OUTPUT_FIXTURE',
    }),
  );
  expect(header).toContain('Review project files');
  expect(header).not.toContain('PRIVATE_COMMAND_FIXTURE');
  expect(header).not.toContain('PRIVATE_OUTPUT_FIXTURE');
});
test('draft freshness is conversation scoped and cleared without changing model content', () => {
  const id = 'draft-freshness-fixture';
  setAssistantDraft(id, { type: 'assistant', uuid: 'draft-fixture', content: 'Fixture' } as any);
  expect(getAssistantDraftUpdatedAt(id)).toBeGreaterThan(0);
  expect(getAssistantDraftUpdatedAt('other-fixture')).toBeUndefined();
  clearAssistantDraft(id);
  expect(getAssistantDraftUpdatedAt(id)).toBeUndefined();
});
