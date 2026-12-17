import { useEffect, useId, useState } from 'react';
import { getAssistantDraftUpdatedAt } from '../../../store/assistantDraftStore';
import { ActivityStreamBlock } from './ActivityStreamBlock';
import {
  actionLabel,
  formatElapsed,
  isActiveStatus,
  progressSnapshot,
  type ProgressTool,
} from '../progress';
import type { AgentDisplayStatus } from '../../../store/useAppStore';
import type { ActivityTimelineEntry } from '../types';

export interface TurnProgressProps {
  sessionId?: string | null;
  agentName?: string;
  status: AgentDisplayStatus;
  activity?: ActivityTimelineEntry[];
  tools?: ProgressTool[];
  startedAt?: number;
  updatedAt?: number;
  activityAt?: number;
  verifyingCompletion?: boolean;
  stopState?: 'stopping' | 'unverified';
}

export function TurnProgress({
  sessionId,
  agentName,
  status,
  activity = [],
  tools = [],
  startedAt,
  updatedAt,
  activityAt,
  verifyingCompletion,
  stopState,
}: TurnProgressProps) {
  const active = isActiveStatus(status) || stopState === 'stopping';
  const [clock, setClock] = useState(() => Date.now());
  const [expanded, setExpanded] = useState(false);
  const activityId = useId();
  useEffect(() => {
    if (!active) return;
    const tick = () => setClock(Date.now());
    const timer = window.setInterval(tick, 1000);
    window.addEventListener('focus', tick);
    const visible = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [active, sessionId]);
  if (
    status === 'idle' ||
    (!active && (status !== 'completed' || !startedAt)) ||
    stopState === 'unverified'
  )
    return null;

  const draftAt = getAssistantDraftUpdatedAt(sessionId);
  // Receipts can arrive between clock ticks; do not sample an impure clock in render.
  const observedAt = Math.max(activityAt ?? 0, draftAt ?? 0);
  const now = observedAt <= clock + 1000 ? Math.max(clock, observedAt) : clock;
  const view = progressSnapshot({
    status,
    tools,
    startedAt,
    now,
    verifyingCompletion,
    stopState,
    activityAt: Math.max(activityAt ?? 0, draftAt ?? 0) || undefined,
  });
  const elapsed = startedAt
    ? formatElapsed((active ? now : (updatedAt ?? startedAt)) - startedAt)
    : null;
  const paused = status === 'waiting_approval' || Boolean(stopState) || verifyingCompletion;
  const quiet = active && view.quiet && !paused;
  const showFreshness = active && Boolean(view.lastAt);
  const showRecap = !view.featuredResult && ((view.running.length > 0 && active) || view.returned > 0 || view.failed > 0);
  const activityOpen = activity.length > 0 && expanded;
  const otherResults = view.recent.filter((tool) => tool !== view.featuredResult);

  return (
    <section
      data-testid='turn-progress'
      aria-label='Live turn activity'
      className='my-3 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]/50'
    >
      <div className='px-4 py-3.5'>
        {agentName && active && status !== 'generating' ? (
          <p className='mb-2 text-[11px] font-medium text-muted'>{agentName}</p>
        ) : null}
        <div className='flex items-center gap-2.5'>
          <span
            aria-hidden='true'
            className={
              (active && !quiet && !paused
                ? 'h-3 w-3 shrink-0 rounded-full border-2 border-[var(--color-accent)]/30 border-t-[var(--color-accent)] motion-safe:animate-spin'
                : `h-2 w-2 shrink-0 rounded-full ${active ? 'bg-[var(--color-muted)]' : 'bg-[var(--color-status-completed)]'}`)
            }
          />
          <span
            role='status'
            className='min-w-0 flex-1 break-words text-[13px] font-medium text-ink-800'
          >
            {view.title}
          </span>
          {elapsed ? (
            <span
              aria-label='Elapsed time'
              title='Time since this request was accepted'
              className='shrink-0 font-mono text-[11px] tabular-nums text-muted'
            >
              {elapsed}
            </span>
          ) : null}
          {activity.length > 0 ? (
            <button
              type='button'
              aria-label='Activity details'
              title={activityOpen ? 'Hide activity details' : 'Show activity details'}
              aria-expanded={activityOpen}
              aria-controls={activityId}
              onClick={() => setExpanded((value) => !value)}
              className='inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted hover:bg-[var(--color-surface-hover)] hover:text-ink-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-accent)]'
            >
              <svg viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' aria-hidden='true' className={`size-4 transition-transform ${activityOpen ? 'rotate-180' : ''}`}>
                <path d='m6 9 6 6 6-6' />
              </svg>
            </button>
          ) : null}
        </div>
        {view.detail ? (
          <p className='ml-[18px] mt-1 text-xs leading-5 text-muted'>{view.detail}
            {quiet && view.running.length > 0 ? ' We’re waiting for an update on this work.' : ''}
          </p>
        ) : null}
        {active && !paused && !activityOpen && view.running.length > 1 ? (
          <ul className='ml-[18px] mt-2 space-y-1.5' aria-label='Running actions'>
            {view.running.slice(0, 3).map((tool, index) => (
              <li key={tool.id ?? index} className='flex min-w-0 items-start gap-2 text-xs'>
                <span aria-hidden='true' className='text-[var(--color-accent)]'>
                  ↳
                </span>
                <span className='min-w-0 flex-1 break-words text-ink-700'>
                  {tool.description ?? actionLabel(tool.name, tool.input)}
                </span>
                {tool.startedAt ? (
                  <span className='shrink-0 font-mono text-[10px] text-muted'>
                    {formatElapsed(now - tool.startedAt)}
                  </span>
                ) : null}
              </li>
            ))}
            {view.running.length > 3 ? (
              <li className='text-[11px] text-muted'>
                +{view.running.length - 3} more in Activity details
              </li>
            ) : null}
          </ul>
        ) : null}
        {active && !paused && !activityOpen && otherResults.length ? (
          <ul
            className='ml-[18px] mt-2.5 space-y-1.5 text-xs text-muted'
            aria-label='Recent action results'
          >
            {otherResults.map((tool, index) => (
              <li key={tool.id ?? index} className='flex min-w-0 items-start gap-2'>
                <span aria-hidden='true'>{tool.status === 'failed' ? '!' : '↳'}</span>
                <span className='min-w-0 break-words'>
                  <span className={tool.status === 'failed' ? 'text-[var(--color-error)]' : ''}>
                    {tool.status === 'failed' ? 'Failed attempt' : 'Result received'}
                  </span>
                  {': '}
                  {tool.description ?? actionLabel(tool.name, tool.input)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {activity.length > 0 ? (
        <div id={activityId} hidden={!activityOpen}>
          {activityOpen ? <ActivityStreamBlock entries={activity} isLive={active} expandedInCard={true} /> : null}
        </div>
      ) : null}
      {showFreshness || showRecap ? (
        <div className='flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--color-border)]/60 px-4 py-2 text-[11px] text-muted'>
        {showFreshness ? (
          <span data-testid='activity-freshness'>
            {view.quietSeconds < 1 ? 'Last update just now' : `Last update ${formatElapsed(view.quietSeconds * 1000)} ago`}
          </span>
        ) : null}
        {showRecap && view.running.length > 0 && active ? <span>{view.running.length} running</span> : null}
        {showRecap && view.returned > 0 ? (
          <span>
            {view.returned} {view.returned === 1 ? 'result' : 'results'} received
          </span>
        ) : null}
        {showRecap && view.failed > 0 ? (
          <span className='text-[var(--color-error)]'>{view.failed} failed attempts</span>
        ) : null}
        </div>
      ) : null}
    </section>
  );
}
