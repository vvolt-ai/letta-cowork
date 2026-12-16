import { useEffect, useState } from 'react';

import { formatElapsed } from '../progress';

import type { WorkerAction, WorkerActivityView } from '../../../../shared/worker-activity';

const names: Record<WorkerAction, string> = {
  command: 'Command',
  files: 'File changes',
  search: 'Search',
  web: 'Web search',
  mcp: 'MCP tool',
  tool: 'Tool',
};
export function WorkerActivityPanel({ workers = [] }: { workers?: WorkerActivityView[] }) {
  const [clock, setClock] = useState(() => Date.now());
  const live = workers.some(
    (w) => !w.updatesUnavailable && ['queued', 'running'].includes(w.status),
  );
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [live]);
  const visible = workers.filter((worker) => worker.status !== 'completed');
  if (!visible.length) return null;
  return (
    <section aria-label='Codex worker activity' className='my-3 space-y-2'>
      {visible.slice(-8).map((worker) => {
        const active = !worker.updatesUnavailable && ['queued', 'running'].includes(worker.status);
        const now = Math.max(clock, worker.updatedAt);
        const last = worker.actions[worker.actions.length - 1];
        const headline = worker.updatesUnavailable
          ? 'Updates unavailable — task status unverified'
          : worker.status === 'completed'
            ? 'Task completed'
            : worker.status === 'failed'
              ? 'Task failed'
              : worker.status === 'queued'
                ? 'Queued'
                : last?.status === 'running'
                  ? `${names[last.action]} in progress`
                  : last
                    ? 'Result received — waiting for the next action'
                    : 'Working';
        const quiet = active && now - worker.updatedAt >= 20000;
        return (
          <article
            key={worker.workerId}
            data-testid='worker-activity'
            className='rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]/50 px-4 py-3 text-sm'
          >
            <div className='flex items-start justify-between gap-3'>
              <div className='min-w-0'>
                <div className='text-xs font-medium text-muted'>
                  Codex · {worker.workerId.slice(-8)}
                </div>
                <div role='status' className='mt-1 break-words font-medium'>
                  {headline}
                </div>
              </div>
              <span className='shrink-0 text-xs tabular-nums text-muted'>
                {formatElapsed((active ? now : worker.updatedAt) - worker.startedAt)} observed
              </span>
            </div>
            {worker.actions.length ? (
              <ol className='mt-2 space-y-1 text-xs text-muted'>
                {worker.actions.slice(-4).map((item) => (
                  <li key={item.id} className='flex gap-2'>
                    <span aria-hidden='true'>
                      {item.status === 'running' ? '•' : item.status === 'failed' ? '×' : '✓'}
                    </span>
                    <span>
                      {names[item.action]} —{' '}
                      {item.status === 'running'
                        ? 'in progress'
                        : item.status === 'failed'
                          ? 'reported an error'
                          : 'result received'}
                    </span>
                  </li>
                ))}
              </ol>
            ) : null}
            {quiet ? (
              <p className='mt-2 text-xs text-muted'>
                No new Codex tool/status event for {formatElapsed(now - worker.updatedAt)}.
                Completion is not confirmed.
              </p>
            ) : null}
            <p className='mt-2 text-[11px] text-muted'>
              Observed worker events only. Commands, raw output and private reasoning are not shown.
              Worker activity does not complete the parent chat turn.
            </p>
          </article>
        );
      })}
    </section>
  );
}
