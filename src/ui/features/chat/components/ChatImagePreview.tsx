import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';

export function ChatImagePreview({ src, name, thumbnailClass }: {
  src?: string;
  name: string;
  thumbnailClass: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string>();
  if (!src) {
    return <span className='text-xs text-muted'>Preview unavailable</span>;
  }

  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <button
          type='button'
          aria-label={`Preview ${name}`}
          className={`block shrink-0 cursor-zoom-in overflow-hidden rounded-lg border border-[var(--color-attachment-border)] bg-white focus-visible:outline focus-visible:outline-2 ${failedSrc === src ? 'p-2 text-xs text-muted' : thumbnailClass}`}
        >
          {failedSrc === src ? 'Preview unavailable' : (
            <img src={src} alt={name} referrerPolicy='no-referrer' className='h-full w-full object-contain' onError={() => setFailedSrc(src)} />
          )}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className='fixed inset-0 z-50 bg-black/70' />
        <Dialog.Content
          aria-describedby={undefined}
          className='fixed left-1/2 top-1/2 z-60 w-max max-w-[92vw] -translate-x-1/2 -translate-y-1/2 rounded-xl bg-surface p-3 shadow-2xl'
        >
          <div className='mb-2 flex items-center justify-between gap-4'>
            <Dialog.Title className='truncate text-sm font-medium text-ink-800'>{name}</Dialog.Title>
            <Dialog.Close aria-label='Close image preview' className='shrink-0 rounded px-2 py-1 text-ink-800 hover:bg-[var(--color-surface-hover)]'>×</Dialog.Close>
          </div>
          {failedSrc === src ? (
            <p className='text-sm text-muted'>Preview unavailable</p>
          ) : (
            <img src={src} alt={name} referrerPolicy='no-referrer' className='max-h-[78vh] max-w-[calc(92vw-1.5rem)] object-contain' onError={() => setFailedSrc(src)} />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
