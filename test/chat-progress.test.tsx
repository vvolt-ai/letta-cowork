import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TurnProgress } from '../src/ui/features/chat/components/TurnProgress';
import { UserMessage } from '../src/ui/features/chat/components/UserMessage';
import { ActivityStreamBlock } from '../src/ui/features/chat/components/ActivityStreamBlock';
import { actionLabel, formatElapsed } from '../src/ui/features/chat/progress';

const render = (props: any) => renderToStaticMarkup(createElement(TurnProgress, props));
test('only a real terminal state receives completed presentation', () => {
  expect(render({ status: 'generating', verifyingCompletion: true })).toContain(
    'Verifying completion',
  );
  expect(render({ status: 'generating', verifyingCompletion: true })).not.toContain(
    'Response finished',
  );
  expect(render({ status: 'completed' })).toBe(''); // historical status is not a new completion receipt
  expect(render({ status: 'completed', startedAt: 1000, updatedAt: 13000 })).toContain('12s');
  expect(render({ status: 'completed', startedAt: 1000, updatedAt: 13000 })).toContain(
    'Response finished',
  );
});
test('approval and stop uncertainty override normal progress', () => {
  expect(render({ status: 'waiting_approval', verifyingCompletion: true })).toContain(
    'Your approval is needed',
  );
  expect(render({ status: 'generating', stopState: 'stopping' })).toContain(
    'awaiting confirmation',
  );
  expect(render({ status: 'completed', startedAt: 1000, stopState: 'unverified' })).toBe('');
});
test('activity disclosure stays collapsed and failures do not become a success claim', () => {
  const html = renderToStaticMarkup(
    createElement(ActivityStreamBlock, {
      isLive: false,
      entries: [
        { kind: 'tool', id: 't', name: 'Read', status: 'failed', output: 'private-detail-fixture' },
      ],
    }),
  );
  expect(html).toContain('aria-expanded="false"');
  expect(html).toContain('1 failed');
  expect(html).not.toContain('private-detail-fixture');
  expect(html).not.toContain('color-success');
});
test('pasted JSON is not reclassified as a runtime event', () => {
  const html = renderToStaticMarkup(
    createElement(UserMessage, {
      message: { type: 'user_prompt', prompt: '{"type":"invoice","message":"my data"}' },
    }),
  );
  expect(html).toContain('data-message-type="user"');
  expect(html).toContain('invoice');
});
test('genuine user messages have an explicit sender and distinct surface even when long', () => {
  const html = renderToStaticMarkup(
    createElement(UserMessage, {
      message: {
        type: 'user_prompt',
        prompt: 'A real request ' + 'details '.repeat(250),
        origin: 'user',
      },
    }),
  );
  expect(html).toContain('You');
  expect(html).toContain('color-chat-user-bg');
  expect(html).not.toContain('color-accent-light');
  expect(html).toContain('Read full message');
  expect(html).not.toContain('Message content');
});
test('confirmed runtime events and long unknown content are distinct disclosures', () => {
  const runtime = renderToStaticMarkup(
    createElement(UserMessage, {
      message: { type: 'user_prompt', prompt: 'fixture raw output', origin: 'task_notification' },
    }),
  );
  expect(runtime).toContain('data-message-type="runtime-event"');
  expect(runtime).not.toContain('fixture raw output');
  const ambiguous = renderToStaticMarkup(
    createElement(UserMessage, {
      message: {
        type: 'user_prompt',
        prompt: '<task-notification>' + 'raw '.repeat(80) + '</task-notification>',
      },
    }),
  );
  expect(ambiguous).toContain('Message content');
  expect(ambiguous).not.toContain('data-message-type="runtime-event"');
});
test('progress labels do not infer prose from arbitrary command bodies', () => {
  expect(actionLabel('exec_command', '{"cmd":"secret-fixture"}')).toBe('Running a command');
  expect(actionLabel('exec_command', '{"description":"Inspect UI","cmd":"secret-fixture"}')).toBe(
    'Inspect UI',
  );
  expect(formatElapsed(62000)).toBe('1m 2s');
  expect(formatElapsed(-10)).toBe('0s');
});
