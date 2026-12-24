import type { PromptAttachmentLink } from '../../shared/chat-message-queue.js';

/** Platform-neutral formatting, shared by the composer and the native queue. */
export function buildTextWithLinks(text: string, attachments: readonly PromptAttachmentLink[]): string {
  const files = attachments.filter(({ kind }) => kind === 'file');
  if (files.length) {
    const appendix = `Attached files:\n${files.map(({ name, url }) => `- ${name}: ${url}`).join('\n')}`;
    return text ? `${text}\n\n${appendix}` : appendix;
  }
  if (!text.trim() && attachments.length) {
    return attachments.map(({ kind, url }) => `${kind === 'image' ? 'Image' : 'File'}: ${url}`).join('\n');
  }
  return text;
}
