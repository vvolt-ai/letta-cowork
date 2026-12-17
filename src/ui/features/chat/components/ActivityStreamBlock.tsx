import { memo, useState } from 'react';

import { ToolExecutionBlock } from './ToolBlocks';
import { actionLabel } from '../progress';

import type { ActivityTimelineEntry } from '../types';

interface ActivityStreamBlockProps {
  entries: ActivityTimelineEntry[];
  isLive: boolean;
  /** When provided, the containing progress card owns the disclosure button. */
  expandedInCard?: boolean;
}

const cleanReasoning = (value: string) =>
  value
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/(^|\s)\*\*([^*\n]+)\*\*(?=\s|$)/g, '$1$2')
    .replace(/(^|\s)__([^_\n]+)__(?=\s|$)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*/g, '')
    .trim();

export const ActivityStreamBlock = memo(function ActivityStreamBlock({
  entries,
  isLive,
  expandedInCard,
}: ActivityStreamBlockProps) {
  // Keep the reader's disclosure choice as live events arrive.
  const [locallyExpanded, setExpanded] = useState(false);
  const embedded = expandedInCard !== undefined;
  const expanded = expandedInCard ?? locallyExpanded;

  const toolCount = entries.filter((entry) => entry.kind === 'tool').length;
  const failedCount = entries.filter(
    (entry) => entry.kind === 'tool' && entry.status === 'failed',
  ).length;
  const runningCount = entries.filter(
    (entry) => entry.kind === 'tool' && entry.status === 'running',
  ).length;
  const reasoningCount = entries.reduce(
    (count, entry) => count + (entry.kind === 'reasoning' ? entry.steps.length : 0),
    0,
  );
  const summary = [
    toolCount > 0 ? `${toolCount} action${toolCount === 1 ? '' : 's'}` : null,
    isLive && runningCount > 0 ? `${runningCount} running` : null,
    reasoningCount > 0 ? `${reasoningCount} agent note${reasoningCount === 1 ? '' : 's'}` : null,
    failedCount > 0 ? `${failedCount} failed` : null,
    !isLive && runningCount > 0 ? `${runningCount} unconfirmed` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <section className={embedded ? 'min-w-0 border-t border-[var(--color-border)]/60 px-4 py-2' : 'min-w-0'}>
      {!embedded ? <button
        type='button'
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        className='inline-flex min-h-7 max-w-full items-center gap-2 rounded-md px-1 py-1 text-left transition hover:bg-[var(--color-surface-hover)]/55 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]'
      >
        <span
          aria-hidden='true'
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${failedCount ? 'bg-[var(--color-error)]' : isLive ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-muted)]'}`}
        />
        <span className='text-xs font-medium text-ink-700'>Activity details</span>
        <span className='min-w-0 flex-1 truncate text-xs text-muted'>{summary}</span>
        <svg
          viewBox='0 0 24 24'
          className={`h-4 w-4 shrink-0 text-muted transition-transform ${expanded ? 'rotate-180' : ''}`}
          fill='none'
          stroke='currentColor'
          strokeWidth='2'
        >
          <path d='M6 9l6 6 6-6' />
        </svg>
      </button> : null}

      {expanded ? (
        <div className='max-h-[300px] overflow-y-auto py-1 pl-4 pr-1'>
          <div className='relative space-y-1 before:absolute before:bottom-3 before:left-[6px] before:top-3 before:w-px before:bg-[var(--color-border)]'>
            {entries.flatMap((entry) => {
              if (entry.kind === 'reasoning') {
                return entry.steps.map((step, index) => {
                  const text = cleanReasoning(step);
                  if (!text) return null;
                  const isLast =
                    isLive &&
                    entry === entries[entries.length - 1] &&
                    index === entry.steps.length - 1;
                  return (
                    <div key={`${entry.id}:${index}`} className='relative flex gap-3 py-1.5 pl-0.5'>
                      <span
                        className='relative z-10 mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full border-2 border-[var(--color-surface)] bg-[var(--color-muted)]'
                      />
                      <p
                        className={`min-w-0 whitespace-pre-wrap text-[13px] leading-5 ${isLast ? 'text-ink-800' : 'text-ink-600'}`}
                      >
                        {text}
                      </p>
                    </div>
                  );
                });
              }

              return [
                <div key={entry.id} className='relative pl-5'>
                  <span
                    className={`absolute left-[2px] top-3 z-10 h-2.5 w-2.5 rounded-full border-2 border-[var(--color-surface)] ${entry.status === 'running' ? 'motion-safe:animate-pulse bg-[var(--color-accent)]' : entry.status === 'failed' ? 'bg-[var(--color-error)]' : 'bg-[var(--color-success)]'}`}
                  />
                  <ToolExecutionBlock
                    name={entry.name}
                    description={entry.description ?? actionLabel(entry.name, entry.input)}
                    status={entry.status}
                    input={entry.input}
                    output={entry.output}
                    logs={entry.logs}
                  />
                </div>,
              ];
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
});
