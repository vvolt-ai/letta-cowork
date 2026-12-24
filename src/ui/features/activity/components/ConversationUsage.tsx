import { useEffect, useState } from 'react';
import type { ConversationUsage as Usage } from '../../../../shared/conversation-usage';

export function ConversationUsage({ conversationId, agentId, connectionId }: {
  conversationId: string; agentId: string; connectionId?: string;
}) {
  const [request, setRequest] = useState(0);
  const [result, setResult] = useState<{ request: number; data: Usage | null }>();
  useEffect(() => {
    if (!request || !window.electron.getConversationUsage) return;
    let current = true;
    void window.electron.getConversationUsage(conversationId, agentId, connectionId).then(data => {
      if (current) setResult({ request, data });
    }).catch(() => {
      if (current) setResult({ request, data: null });
    });
    return () => { current = false; };
  }, [request, conversationId, agentId, connectionId]);
  if (!window.electron.getConversationUsage) return null;
  const data = result?.request === request ? result.data : undefined;
  const pending = request > 0 && data === undefined;
  return (
    <section className='space-y-2 text-xs text-ink-700' aria-label='Model usage'>
      <div className='flex items-center justify-between gap-2'>
        <h3 className='font-semibold uppercase tracking-[0.16em] text-muted'>Model usage</h3>
        <button type='button' disabled={pending} onClick={() => setRequest(value => value + 1)}
          className='rounded px-2 py-1 text-ink-800 hover:bg-[var(--color-surface-hover)] disabled:opacity-60'>
          {request ? 'Refresh usage' : 'Load usage'}
        </button>
      </div>
      {pending && <p role='status'>Loading reported usage…</p>}
      {data === null && <p role='alert'>Usage is unavailable for this conversation.</p>}
      {data && <>
        {data.rows.length ? <ul className='space-y-1'>
          {data.rows.map(row => <li key={row.model} className='break-all rounded-lg border border-[var(--color-border)] px-2 py-1.5'>
            <p className='font-medium'>{row.model}</p>
            <p className='text-muted'>Input: {row.inputTokens?.toLocaleString() ?? 'not reported'} · Output: {row.outputTokens?.toLocaleString() ?? 'not reported'}</p>
          </li>)}
        </ul> : <p>No token counts were reported.</p>}
        <p className='text-muted'>Reported tokens only · {data.runsRead} of up to {data.limit} recent runs read.{data.incomplete ? ' Results are incomplete.' : ''}</p>
      </>}
    </section>
  );
}
