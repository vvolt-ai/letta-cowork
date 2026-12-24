import { forwardRef, useImperativeHandle, useRef, useState } from 'react';

import { useAppStore } from '../../../../store/useAppStore';

import type { QueuedPromptMutation, QueuedPromptPreview } from '../../../../../shared/chat-message-queue';

export interface QueuedMessageListHandle {
  editLast: () => boolean;
}

export const QueuedMessageList = forwardRef<QueuedMessageListHandle, { sessionId: string }>(
  function QueuedMessageList({ sessionId }, ref) {
    const requests = useAppStore(state => state.sessions[sessionId]?.ephemeral.queuedMessageRequests);
    const previews = useAppStore(state => state.sessions[sessionId]?.ephemeral.queuedPrompts);
    const [editing, setEditing] = useState<{ id: string; text: string }>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const mutationInFlight = useRef(false);
    const beginEdit = (id: string, preview: QueuedPromptPreview) => {
      if (mutationInFlight.current) return false;
      setError('');
      setEditing({ id, text: preview.text });
      return true;
    };

    useImperativeHandle(ref, () => ({ editLast() {
      const id = requests?.slice().reverse().find(id => previews?.[id]);
      return id && previews ? beginEdit(id, previews[id]) : false;
    } }));

    async function update(input: QueuedPromptMutation) {
      if (mutationInFlight.current) return;
      mutationInFlight.current = true;
      setBusy(true);
      setError('');
      try {
        const result = await window.electron.mutateQueuedPrompt(input);
        if (result === 'invalid') {
          setError('A queued message needs text or an attachment.');
          return;
        }
        if (result === 'not-waiting') setError('This message is no longer waiting. The change was not applied.');
        setEditing(current => current?.id === input.requestId ? undefined : current);
      } catch {
        setError('Could not confirm the queue change. Check the list before trying again.');
      } finally {
        mutationInFlight.current = false;
        setBusy(false);
      }
    }

    const count = requests?.length ?? 0;
    if (!count && !error) return null;
    return (
      <div className="mb-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm">
        {count > 0 && <>
          <p role="status" className="mb-1 text-xs font-medium text-muted">
            {count} queued {count === 1 ? 'message' : 'messages'} · sent in order
          </p>
          <ol aria-label="Queued messages" className="max-h-56 divide-y divide-[var(--color-border)] overflow-y-auto">
            {requests?.map((id, index) => {
              const preview = previews?.[id];
              const label = `queued message ${index + 1}`;
              return <li key={id} className="py-1.5">
                {editing?.id === id && preview ? (
                  <form onSubmit={event => { event.preventDefault(); void update({ sessionId, requestId: id, action: 'edit', text: editing.text }); }}>
                    <textarea autoFocus rows={2} aria-label={`Edit ${label}`} value={editing.text}
                      className="w-full resize-y rounded-md border border-[var(--color-border)] bg-transparent px-2 py-1"
                      onChange={event => setEditing({ id, text: event.target.value })}
                      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setEditing(undefined); } }} />
                    <div className="flex justify-end gap-3 text-xs">
                      <button type="button" disabled={busy} onClick={() => setEditing(undefined)}>Cancel</button>
                      <button type="submit" disabled={busy || (!editing.text.trim() && !preview.attachmentNames.length)}
                        className="font-medium text-[var(--color-accent)] disabled:opacity-50">Save</button>
                    </div>
                  </form>
                ) : (
                  <div className="flex items-center gap-2">
                    <span aria-hidden="true" className="shrink-0 text-muted">↳</span>
                    <span className="min-w-0 flex-1 truncate" title={preview?.text || undefined}>
                      {preview?.text.trim() || (preview?.attachmentNames.length ? 'Attachments' : 'Message waiting to send')}
                      {!!preview?.attachmentNames.length && <span className="ml-2 text-xs text-muted">{preview.attachmentNames.join(', ')}</span>}
                    </span>
                    {preview && <>
                      <button type="button" disabled={busy} aria-label={`Edit ${label}`} className="shrink-0 rounded px-2 py-1 text-xs hover:bg-[var(--color-surface-hover)]" onClick={() => beginEdit(id, preview)}>Edit</button>
                      <button type="button" disabled={busy} aria-label={`Remove ${label}`} title="Remove from queue" className="shrink-0 rounded px-2 py-1 hover:bg-[var(--color-surface-hover)]" onClick={() => void update({ sessionId, requestId: id, action: 'remove' })}>×</button>
                    </>}
                  </div>
                )}
              </li>;
            })}
          </ol>
        </>}
        {error && <p role="status" className="mt-1 text-xs text-muted">{error}</p>}
      </div>
    );
  },
);
