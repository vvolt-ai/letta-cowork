import { expect, test } from 'bun:test';
import { cancelQueuedConversationTurns, enqueueConversationTurn } from '../src/electron/ipc/handlers/session/conversation-turn-queue';
import { mutateQueuedPrompt, registerQueuedPrompt, takeQueuedPrompt } from '../src/electron/ipc/handlers/session/queued-prompts';

test('edits and removes independent messages without disturbing FIFO dispatch', async () => {
  const sessionId = 'queue-fifo';
  const dispatched: string[] = [];
  let release!: () => void;
  const active = enqueueConversationTurn(sessionId, async () => {
    await new Promise<void>(resolve => { release = resolve; });
    dispatched.push('active');
  });
  const turns = ['first', 'remove me', 'last'].map((text, i) => {
    const requestId = `${sessionId}/${i}`;
    expect(registerQueuedPrompt(requestId, { sessionId, clientRequestId: requestId, queuedText: text, prompt: text })).toEqual({ text, attachmentNames: [] });
    return enqueueConversationTurn(sessionId, async () => {
      const next = takeQueuedPrompt(requestId);
      if (next) dispatched.push(next.prompt!);
    });
  });
  expect(mutateQueuedPrompt({ sessionId, requestId: `${sessionId}/0`, action: 'edit', text: 'edited first' }).result).toBe('ok');
  expect(mutateQueuedPrompt({ sessionId, requestId: `${sessionId}/1`, action: 'remove' }).result).toBe('ok');
  await Promise.resolve();
  await Promise.resolve();
  expect(dispatched).toEqual([]);
  release();
  await Promise.all([active, ...turns]);
  expect(dispatched).toEqual(['active', 'edited first', 'last']);
  expect(mutateQueuedPrompt({ sessionId, requestId: `${sessionId}/2`, action: 'remove' }).result).toBe('not-waiting');
});

test('edits preserve attachments, images, model and approval settings', () => {
  const sessionId = 'queue-attachments', requestId = 'with-files';
  const image = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } } as const;
  const attachments = [{ kind: 'image', name: 'Image', url: '' }, { kind: 'file', name: 'File', url: 'https://example.invalid/file' }];
  registerQueuedPrompt(requestId, { sessionId, clientRequestId: 'client-files', queuedText: 'original', prompt: 'original', content: [{ type: 'text', text: 'original' }, image], attachments, model: 'fixture', permissionMode: 'strict' });
  expect(mutateQueuedPrompt({ sessionId: 'wrong-conversation', requestId, action: 'remove' }).result).toBe('not-waiting');
  expect(mutateQueuedPrompt({ sessionId, requestId, action: 'edit', text: '' }).preview).toEqual({ text: '', attachmentNames: ['Image', 'File'] });
  const ready = takeQueuedPrompt(requestId)!;
  expect(ready.prompt).toBe('Attached files:\n- File: https://example.invalid/file');
  expect(ready.content).toEqual([{ type: 'text', text: ready.prompt }, image]);
  expect(ready).toMatchObject({ attachments, model: 'fixture', permissionMode: 'strict' });
});

test('clearing the caption of a queued image does not turn it into a link or drop it', () => {
  const sessionId = 'queue-image-only', requestId = 'image-only';
  const image = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } } as const;
  registerQueuedPrompt(requestId, { sessionId, clientRequestId: 'client-image', queuedText: 'caption', prompt: 'caption', content: [{ type: 'text', text: 'caption' }, image], attachments: [{ kind: 'image', name: 'Screenshot', url: '' }] });
  expect(mutateQueuedPrompt({ sessionId, requestId, action: 'edit', text: '' }).result).toBe('ok');
  expect(takeQueuedPrompt(requestId)).toMatchObject({ prompt: '', content: [image] });
});

test('Stop invalidates only the affected conversation and precludes late mutations', async () => {
  const sessionId = 'queue-stop';
  registerQueuedPrompt('stopped', { sessionId, clientRequestId: 'one', queuedText: 'waiting' });
  registerQueuedPrompt('unrelated', { sessionId: 'other', clientRequestId: 'two', queuedText: 'waiting' });
  expect(mutateQueuedPrompt({ sessionId, requestId: 'stopped', action: 'edit', text: ' ' }).result).toBe('invalid');
  cancelQueuedConversationTurns(sessionId);
  expect(mutateQueuedPrompt({ sessionId, requestId: 'stopped', action: 'edit', text: 'too late' }).result).toBe('not-waiting');
  expect(takeQueuedPrompt('stopped')).toBeUndefined();
  expect(takeQueuedPrompt('unrelated')?.sessionId).toBe('other');
  await enqueueConversationTurn(sessionId, async () => {});
});
