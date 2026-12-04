import { useEffect, useState } from 'react';

import { actionLabel, formatElapsed, isActiveStatus, STATUS_LABELS } from '../progress';

import type { AgentDisplayStatus, ToolExecution } from '../../../store/useAppStore';

export interface TurnProgressProps {
  status: AgentDisplayStatus;
  tools?: Pick<ToolExecution, 'name' | 'description' | 'input' | 'status'>[];
  startedAt?: number;
  updatedAt?: number;
  verifyingCompletion?: boolean;
  stopState?: 'stopping' | 'unverified';
}

export function TurnProgress({
  status,
  tools = [],
  startedAt,
  updatedAt,
  verifyingCompletion,
  stopState,
}: TurnProgressProps) {
  const active = isActiveStatus(status) || stopState === 'stopping';
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active || !startedAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active, startedAt]);
  if (
    status === 'idle' ||
    (!active && (status !== 'completed' || !startedAt)) ||
    stopState === 'unverified'
  )
    return null;

  const running = tools.filter((tool) => tool.status === 'running');
  const failed = tools.filter((tool) => tool.status === 'failed').length;
  const completed = tools.filter((tool) => tool.status === 'completed').length;
  const milestones = tools.filter((tool) => tool.status === 'completed').slice(-2);
  const quietSeconds = updatedAt ? Math.max(0, Math.floor((now - updatedAt) / 1000)) : 0;
  const title =
    stopState === 'stopping'
      ? 'Stopping — awaiting confirmation'
      : status === 'waiting_approval'
        ? 'Your approval is needed'
        : verifyingCompletion
          ? 'Verifying completion'
          : status === 'thinking'
            ? 'Preparing a response'
            : status === 'running_tool'
              ? (running[0]?.description ??
                actionLabel(running[0]?.name ?? 'Running tools', running[0]?.input))
              : STATUS_LABELS[status];
  const elapsed = startedAt
    ? formatElapsed((active ? now : (updatedAt ?? startedAt)) - startedAt)
    : null;
  const detail =
    status === 'waiting_approval'
      ? 'Review the request below to continue.'
      : verifyingCompletion
        ? 'Checking that the run has actually finished.'
        : stopState === 'stopping'
          ? 'The request is not confirmed stopped yet.'
          : running.length
            ? `${running.length} ${running.length === 1 ? 'action' : 'actions'} running`
            : status === 'completed'
              ? 'Response finished'
              : status === 'generating'
                ? 'Writing the response below'
                : 'Waiting for the next update';

  return (
    <section
      data-testid='turn-progress'
      className='my-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]/50 px-3.5 py-3'
    >
      <div className='flex items-center gap-2.5'>
        <span
          aria-hidden='true'
          className={`h-2 w-2 shrink-0 rounded-full ${active ? 'motion-safe:animate-pulse bg-[var(--color-accent)]' : 'bg-[var(--color-status-completed)]'}`}
        />
        <span
          role='status'
          className='min-w-0 flex-1 break-words text-[13px] font-medium text-ink-800'
        >
          {title}
        </span>
        {elapsed ? (
          <span
            aria-label='Elapsed time'
            className='shrink-0 font-mono text-[11px] tabular-nums text-muted'
          >
            {elapsed}
          </span>
        ) : null}
      </div>
      <p className='ml-[18px] mt-1 text-xs leading-5 text-muted'>
        {detail}
        {completed ? ` · ${completed} done` : ''}
        {failed ? ` · ${failed} failed attempts` : ''}
      </p>
      {active && !stopState && status !== 'waiting_approval' && milestones.length ? (
        <ul
          className='ml-[18px] mt-2 space-y-1 text-xs text-muted'
          aria-label='Recent completed actions'
        >
          {milestones.map((tool, index) => (
            <li key={index} className='flex min-w-0 items-start gap-2'>
              <span aria-hidden='true'>✓</span>
              <span className='min-w-0 break-words'>
                {tool.description ?? actionLabel(tool.name, tool.input)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {active && (status === 'thinking' || status === 'running_tool') && quietSeconds >= 20 ? (
        <p className='ml-[18px] mt-2 text-[11px] text-muted'>
          No new activity update for {formatElapsed(quietSeconds * 1000)}.
        </p>
      ) : null}
    </section>
  );
}
