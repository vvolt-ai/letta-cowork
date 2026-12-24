import { conversationQueueVersion, isConversationQueueShuttingDown } from './conversation-turn-queue.js';
import { buildTextWithLinks } from '../../../utils/prompt-attachment-text.js';

import type { SessionContinueOptions } from './types.js';
import type { PromptAttachmentLink, QueuedPromptMutation, QueuedPromptPreview, QueuedPromptResult } from '../../../../shared/chat-message-queue.js';

type WaitingPrompt = {
  options: SessionContinueOptions;
  version: number;
  links: PromptAttachmentLink[];
  preview: QueuedPromptPreview;
};

const waiting = new Map<string, WaitingPrompt>();

export function registerQueuedPrompt(requestId: string, options: SessionContinueOptions): QueuedPromptPreview | undefined {
  if (!options.clientRequestId || typeof options.queuedText !== 'string') return;
  const links = (options.attachments ?? []).filter((value): value is PromptAttachmentLink => {
    if (!value || typeof value !== 'object') return false;
    const item = value as Partial<PromptAttachmentLink>;
    return typeof item.name === 'string' && (item.kind === 'image' || (item.kind === 'file' && typeof item.url === 'string'));
  });
  const preview = { text: options.queuedText, attachmentNames: links.map(({ name }) => name) };
  waiting.set(requestId, { options, preview, links, version: conversationQueueVersion(options.sessionId) });
  return preview;
}

/** The same synchronous take that starts dispatch closes the edit/remove window. */
export function takeQueuedPrompt(requestId: string): SessionContinueOptions | undefined {
  const entry = waiting.get(requestId);
  waiting.delete(requestId);
  return entry && isWaiting(entry) ? entry.options : undefined;
}

function isWaiting(entry: WaitingPrompt): boolean {
  return !isConversationQueueShuttingDown() && conversationQueueVersion(entry.options.sessionId) === entry.version;
}

export function mutateQueuedPrompt(input: QueuedPromptMutation): {
  result: QueuedPromptResult;
  preview?: QueuedPromptPreview;
  clientRequestId?: string;
} {
  if (!input || typeof input.sessionId !== 'string' || typeof input.requestId !== 'string' ||
    (input.action !== 'edit' && input.action !== 'remove')) return { result: 'invalid' };
  const entry = waiting.get(input.requestId);
  if (!entry || entry.options.sessionId !== input.sessionId || !isWaiting(entry)) return { result: 'not-waiting' };
  const { clientRequestId } = entry.options;
  if (input.action === 'remove') {
    waiting.delete(input.requestId);
    return { result: 'ok', clientRequestId };
  }
  if (typeof input.text !== 'string' || (!input.text.trim() && !entry.links.length)) return { result: 'invalid' };
  const prompt = buildTextWithLinks(input.text, entry.links);
  const nonText = Array.isArray(entry.options.content)
    ? entry.options.content.filter(item => item?.type !== 'text') : [];
  entry.options = {
    ...entry.options, prompt,
    content: [...(prompt.trim() ? [{ type: 'text', text: prompt }] : []), ...nonText],
  };
  entry.preview = { ...entry.preview, text: input.text };
  return { result: 'ok', preview: entry.preview, clientRequestId };
}
