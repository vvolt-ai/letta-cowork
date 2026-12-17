import { memo, useState } from 'react';

import { chatAttachmentHttpUrl, chatImageDataUrl } from '../../../../electron/libs/chat-image-source';
import { isTechnicalMessage } from '../presentation';
import { ChatImagePreview } from './ChatImagePreview';

import type { UserPromptMessage } from '../../../types';

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(value >= 10 || unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
};

// Presentation is not authority. Only transport origin identifies runtime
// activity; XML/JSON pasted by a person remains their original message.
interface SystemEnvelope {
  type: string;
  message?: string;
  time?: string;
}

function messageEnvelope(message: UserPromptMessage): SystemEnvelope | null {
  if (
    message.origin &&
    ['task_notification', 'cron', 'subagent', 'system'].includes(message.origin)
  )
    return { type: message.origin };
  if (isTechnicalMessage(message)) return { type: 'message_content' };
  return null;
}

function humanizeType(type: string): string {
  // "system_alert" -> "System alert"
  const spaced = type.replace(/[_-]+/g, ' ').trim();
  if (!spaced) return type;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

export const UserMessage = memo(function UserMessage({ message }: { message: UserPromptMessage }) {
  const [expanded, setExpanded] = useState(false);
  const attachments = message.attachments ?? [];
  const envelope = messageEnvelope(message);
  const longMessage = (message.prompt?.length ?? 0) > 1800;

  return (
    <article
      className={
        envelope ? 'w-full min-w-0 py-1' : 'ml-auto min-w-0 max-w-[90%] py-1 sm:max-w-[80%]'
      }
      data-message-type={
        envelope
          ? envelope.type === 'message_content'
            ? 'message-content'
            : 'runtime-event'
          : 'user'
      }
    >
      {!envelope ? (
        <div className='mb-1.5 flex items-center justify-end gap-1.5 px-1 text-[11px] font-medium text-muted'>
          <svg
            viewBox='0 0 24 24'
            className='h-3 w-3'
            fill='none'
            stroke='currentColor'
            strokeWidth='1.7'
            aria-hidden='true'
          >
            <circle cx='12' cy='8' r='3' />
            <path d='M5 21v-2a7 7 0 0 1 14 0v2' />
          </svg>
          <span>You</span>
        </div>
      ) : null}
      {envelope ? (
        <SystemAlertBlock envelope={envelope} rawPrompt={message.prompt ?? ''} />
      ) : message.prompt ? (
        <div className='rounded-2xl rounded-tr-md bg-[var(--color-chat-user-bg)] px-4 py-3 text-sm text-ink-900'>
          <p
            className={`whitespace-pre-wrap break-words text-sm leading-6 ${longMessage && !expanded ? 'line-clamp-8' : ''}`}
          >
            {message.prompt}
          </p>
          {longMessage ? (
            <button
              type='button'
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
              className='mt-2 rounded px-1 py-0.5 text-xs font-medium text-[var(--color-accent)] underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2'
            >
              {expanded ? 'Show less' : 'Read full message'}
            </button>
          ) : null}
        </div>
      ) : null}
      {attachments.length > 0 ? (
        <div className='mt-3 flex flex-wrap gap-2 justify-end'>
          {attachments.map((attachment) => {
            const size = attachment.size > 0 ? formatBytes(attachment.size) : undefined;
            if (attachment.kind === 'image' || attachment.mimeType?.toLowerCase().startsWith('image/')) {
              const preview = chatImageDataUrl(attachment.previewUrl) ?? chatAttachmentHttpUrl(attachment.previewUrl)
                ?? chatImageDataUrl(attachment.url) ?? chatAttachmentHttpUrl(attachment.url);
              return (
                <div key={attachment.id} className='max-w-full rounded-xl border border-[var(--color-attachment-border)] bg-[var(--color-attachment-bg)] p-2'>
                  <ChatImagePreview src={preview} name={attachment.name} thumbnailClass='h-auto max-h-40 max-w-full [&>img]:max-h-40 [&>img]:w-auto' />
                  <div className='mt-1 truncate text-xs text-muted'>{attachment.name}{size ? ` · ${size}` : ''}</div>
                </div>
              );
            }
            const href = chatAttachmentHttpUrl(attachment.url, true);
            const fileDetails = <>
              <span aria-hidden='true' className='flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--color-border)] bg-white text-ink-500'>📄</span>
              <span className='flex min-w-0 flex-col'>
                <span className='truncate font-medium text-ink-800'>{attachment.name}</span>
                {size ? <span className='text-muted'>{size}</span> : null}
              </span>
            </>;
            return href ? (
              <a
                key={attachment.id}
                href={href}
                target='_blank'
                rel='noreferrer'
                className='group flex min-w-0 max-w-full items-center gap-3 rounded-xl border border-[var(--color-attachment-border)] bg-[var(--color-attachment-bg)] px-3 py-2 text-xs text-ink-700 transition hover:border-[var(--color-accent)]'
              >
                {fileDetails}
                <span className='ml-auto text-[var(--color-accent)] opacity-0 transition group-hover:opacity-100'>
                  ↗
                </span>
              </a>
            ) : <span key={attachment.id} className='flex items-center gap-2 text-xs'>{fileDetails}</span>;
          })}
        </div>
      ) : null}
    </article>
  );
});

/**
 * Collapsed system-alert block — visual parity with ToolExecutionBlock
 * (chevron, label + summary, expandable detail) so the chat reads as
 * "tool track on the left, your messages on the right" without any
 * raw JSON disrupting the flow.
 */
function SystemAlertBlock({
  envelope,
  rawPrompt,
}: {
  envelope: SystemEnvelope;
  rawPrompt: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const label = humanizeType(envelope.type);
  const summary = envelope.message
    ? envelope.message.length > 140
      ? `${envelope.message.slice(0, 137)}…`
      : envelope.message
    : null;

  return (
    <section className='min-w-0'>
      <button
        type='button'
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className='inline-flex min-h-7 max-w-full items-center gap-2 rounded-md px-1 py-1 text-left transition hover:bg-[var(--color-surface-hover)]/55 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]'
      >
        <span className='inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center text-muted'>
          <svg
            viewBox='0 0 24 24'
            className='h-3 w-3'
            fill='none'
            stroke='currentColor'
            strokeWidth='2.5'
          >
            {/* info-circle: matches tool-block icon weight/size */}
            <path d='M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z' />
          </svg>
        </span>
        <div className='flex-1 min-w-0 flex items-center gap-1.5'>
          <span className='text-[12px] font-medium text-ink-700'>{label}</span>
          {summary && !expanded ? (
            <span className='text-[12px] text-muted truncate'>— {summary}</span>
          ) : null}
        </div>
        <span className='text-ink-300 shrink-0'>
          <svg
            viewBox='0 0 24 24'
            className={`h-3 w-3 transition-transform ${expanded ? 'rotate-90' : ''}`}
            fill='none'
            stroke='currentColor'
            strokeWidth='2'
          >
            <path d='m9 6 6 6-6 6' />
          </svg>
        </span>
      </button>

      {expanded ? (
        <div className='mt-1.5 ml-5'>
          <div className='overflow-hidden rounded-md bg-[var(--color-surface)]/50 px-2.5 py-1.5 font-mono text-[11px] text-ink-700'>
            <pre className='max-h-60 overflow-auto whitespace-pre-wrap'>{rawPrompt}</pre>
          </div>
        </div>
      ) : null}
    </section>
  );
}
