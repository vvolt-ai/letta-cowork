import { expect, test } from 'bun:test';
import {
  displayUserPrompt,
  isTechnicalMessage,
  isTechnicalHistoryEntry,
  visibleChatEntries,
} from '../src/ui/features/chat/presentation';
import type { TimelineEntry } from '../src/ui/features/chat/types';
import { buildSessionCapabilitiesReminder } from '../src/electron/libs/runner/session-capabilities';

test('confirmed automation and whole legacy wrappers are hidden only in the display projection', () => {
  for (const prompt of [
    '<system-alert>Automated keep-alive ping</system-alert>',
    '<task-notification>Done</task-notification>',
    '{"type":"system_alert","message":"context summary"}',
  ]) {
    const entry: TimelineEntry = {
      kind: 'user',
      id: prompt,
      message: { type: 'user_prompt', prompt },
    };
    expect(visibleChatEntries([entry], false)).toEqual([]);
    expect(visibleChatEntries([entry], true)).toEqual([entry]);
    expect((entry.message as { prompt: string }).prompt).toBe(prompt);
  }
});
test('explicit user/channel provenance protects pasted runtime examples', () => {
  for (const origin of ['user', 'channel'] as const)
    expect(
      isTechnicalMessage({
        type: 'user_prompt',
        origin,
        prompt: '<system-alert>my example</system-alert>',
      }),
    ).toBe(false);
});
test('long real prompts, ordinary JSON and mixed XML/prose are not technical history', () => {
  for (const prompt of [
    'Please review ' + 'my design '.repeat(300),
    '{"type":"invoice","message":"review this"}',
    'Explain <system-alert>this example</system-alert>',
    '<system-alert>example</system-alert> and my question',
    '<system-alert>first</system-alert> my question <system-alert>second</system-alert>',
  ])
    expect(isTechnicalMessage({ type: 'user_prompt', prompt })).toBe(false);
});
test('ambiguous messages with attachments are preserved in normal chat', () => {
  expect(
    isTechnicalMessage({
      type: 'user_prompt',
      prompt: '<system-alert>image example</system-alert>',
      attachments: [
        {
          id: 'f',
          name: 'example.png',
          url: 'fixture',
          size: 1,
          mimeType: 'image/png',
          kind: 'image',
        },
      ],
    }),
  ).toBe(false);
});
test('historical activity hides while live activity and actual messages remain', () => {
  const entries: TimelineEntry[] = [
    { kind: 'assistant', id: 'a', text: 'Answer' },
    { kind: 'activity_group', id: 'old', isLive: false, children: [] },
    { kind: 'activity_group', id: 'live', isLive: true, children: [] },
  ];
  expect(visibleChatEntries(entries, false).map((entry) => entry.id)).toEqual(['a', 'live']);
  expect(visibleChatEntries(entries, true)).toEqual(entries);
  expect(entries).toHaveLength(3);
});
test('known runtime origin does not depend on a text wrapper', () => {
  expect(
    isTechnicalMessage({ type: 'user_prompt', origin: 'task_notification', prompt: 'Finished' }),
  ).toBe(true);
});

const budgetReminder =
  '<system-reminder>\nVera execution budget for this request only: at most 100 internal agent/model-loop steps (max_turns=100).\nThis value is supplied by the runtime for the current request.\n</system-reminder>';
test('generated budget reminders hide even when imported as user/channel messages', () => {
  for (const origin of ['user', 'channel', 'unknown', undefined] as const) {
    const entry: TimelineEntry = {
      kind: 'user',
      id: 'budget',
      message: { type: 'user_prompt', origin, prompt: budgetReminder },
    };
    expect(visibleChatEntries([entry], false)).toEqual([]);
    expect(visibleChatEntries([entry], true)).toEqual([entry]);
    expect(isTechnicalHistoryEntry(entry)).toBe(true);
    expect((entry.message as { prompt: string }).prompt).toBe(budgetReminder);
  }
});
test('multiple generated blocks are removed without losing the real user question', () => {
  const prompt =
    budgetReminder +
    '\n<system-reminder>Vera runtime tool context (internal display metadata):\nInternal context\n</system-reminder>\nPlease explain the delivery failure.';
  const entry: TimelineEntry = {
    kind: 'user',
    id: 'mixed',
    message: { type: 'user_prompt', origin: 'channel', prompt },
  };
  const visible = visibleChatEntries([entry], false);
  expect(visible).toHaveLength(1);
  expect((visible[0] as typeof entry).message).toMatchObject({
    prompt: 'Please explain the delivery failure.',
  });
  expect(isTechnicalMessage(entry.message as never)).toBe(false);
  expect(isTechnicalHistoryEntry(entry)).toBe(true);
  expect(visibleChatEntries([entry], true)).toEqual([entry]);
  expect((entry.message as { prompt: string }).prompt).toBe(prompt);
});
test('quoted reminders and incomplete generated wrappers remain untouched', () => {
  for (const prompt of [
    'Please explain ' + budgetReminder,
    '```xml\n' + budgetReminder + '\n```',
    '<system-reminder>Vera execution budget for this request only: incomplete',
  ]) {
    expect(displayUserPrompt(prompt)).toBe(prompt);
    expect(isTechnicalMessage({ type: 'user_prompt', origin: 'user', prompt })).toBe(false);
  }
});
test('the capability reminder is hidden in normal chat but retained in technical history', () => {
  const reminder = buildSessionCapabilitiesReminder({ target: 'registered-computer', approvalMode: 'standard' });
  const prompt = `${reminder}\n\nReview this diff.`;
  const entry: TimelineEntry = { kind: 'user', id: 'capabilities', message: { type: 'user_prompt', prompt } };
  expect(displayUserPrompt(prompt)).toBe('Review this diff.');
  expect(displayUserPrompt(`Explain this example:\n${reminder}`)).toBe(`Explain this example:\n${reminder}`);
  expect(visibleChatEntries([entry], true)).toEqual([entry]);
});
test('reminder-only text with attachments retains the attachments without a budget bubble', () => {
  const attachments = [
    {
      id: 'file',
      name: 'image.png',
      url: 'fixture',
      size: 1,
      mimeType: 'image/png',
      kind: 'image' as const,
    },
  ];
  const entry: TimelineEntry = {
    kind: 'user',
    id: 'attached',
    message: { type: 'user_prompt', origin: 'user', prompt: budgetReminder, attachments },
  };
  const visible = visibleChatEntries([entry], false);
  expect(visible).toHaveLength(1);
  expect(visible[0].kind === 'user' && visible[0].message).toMatchObject({
    prompt: '',
    attachments,
  });
  expect((entry.message as { prompt: string }).prompt).toBe(budgetReminder);
});
