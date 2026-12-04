/**
 * AttachmentPreview component - displays attached files with status and remove button.
 */

import { memo } from 'react';

import { formatBytes } from './utils/formatPrompt';

import type { AttachmentDraft } from './hooks/useAttachments';

export interface AttachmentPreviewProps {
  attachments: AttachmentDraft[];
  onRemove: (id: string) => void;
}

export const AttachmentPreview = memo(function AttachmentPreview({
  attachments,
  onRemove,
}: AttachmentPreviewProps) {
  if (attachments.length === 0) return null;

  return (
    <div
      className='mb-1 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto'
      aria-label='Attached files'
    >
      {attachments.map((attachment) => (
        <div
          key={attachment.id}
          className={`group flex min-w-0 max-w-full items-center gap-2 rounded-xl border px-2 py-1 text-xs ${
            attachment.status === 'error'
              ? 'border-[var(--color-status-error)]/30 bg-[var(--color-status-error)]/5 text-[var(--color-status-error)]'
              : attachment.status === 'uploaded'
                ? 'border-[var(--color-status-completed)]/30 bg-[var(--color-status-completed)]/5 text-ink-700'
                : 'border-[var(--color-attachment-border)] bg-[var(--color-attachment-bg)] text-ink-700'
          }`}
        >
          {attachment.previewUrl ? (
            <span className='flex h-7 w-7 shrink-0 overflow-hidden rounded-md border border-[var(--color-attachment-border)] bg-white'>
              <img
                src={attachment.previewUrl}
                alt={attachment.file.name}
                className='h-full w-full object-cover'
              />
            </span>
          ) : null}
          <span className='sr-only'>{attachment.kind === 'image' ? 'Image' : 'File'}</span>
          <span title={attachment.file.name} className='max-w-40 truncate font-medium text-ink-800'>
            {attachment.file.name}
          </span>
          <span className='hidden shrink-0 text-muted sm:inline'>
            {formatBytes(attachment.file.size)}
          </span>
          {attachment.status === 'uploading' ? (
            <span className='text-[var(--color-accent)]'>
              {attachment.progress > 0
                ? `Uploading ${Math.round(attachment.progress)}%`
                : 'Uploading…'}
            </span>
          ) : null}
          {attachment.status === 'error' ? (
            <span className='text-[var(--color-status-error)]'>Failed</span>
          ) : null}
          {attachment.status === 'uploaded' ? (
            <span className='text-[var(--color-status-completed)]'>Ready</span>
          ) : null}
          <button
            type='button'
            className='ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted transition hover:bg-[var(--color-surface-hover)] hover:text-ink-900'
            onClick={() => onRemove(attachment.id)}
            aria-label={`Remove ${attachment.file.name}`}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
});
