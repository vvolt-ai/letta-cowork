import { useRef } from 'react';

import type { ScheduledTask } from './web/components/scheduler/types';

const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

export function ScheduleTime({ value }: { value?: string | null }) {
  if (!value) return '—';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  return <time className="scheduleTimestamp" dateTime={value} title={date.toLocaleString(undefined, { timeZoneName: 'short' })}>
    <span>{day.format(date)}</span><span>{time.format(date)}</span>
  </time>;
}

export function ScheduleActions({ task, isRunning, onRuns, onRun, onEdit, onToggle, onDelete }: {
  task: ScheduledTask;
  isRunning: boolean;
  onRuns: () => void;
  onRun: () => void;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const more = useRef<HTMLDetailsElement>(null);
  function choose(action: () => void) {
    if (more.current) more.current.open = false;
    more.current?.querySelector('summary')?.focus();
    action();
  }
  return <div className="scheduleActions">
    <div className="scheduleActionMain">
      <button className="secondaryButton" type="button" onClick={onRuns}>Runs</button>
      <button className="secondaryButton" type="button" onClick={onRun} disabled={isRunning || task.processingMode === 'jev'}
        title={task.processingMode === 'jev' ? 'Use a real webhook event or local mapping preview; no paid test is triggered automatically.' : undefined}>
        {isRunning ? task.scheduleType === 'inbound_webhook' ? 'Requesting…' : 'Running…' : 'Run now'}
      </button>
    </div>
    <details className="scheduleMore" ref={more} onKeyDown={event => {
      if (event.key === 'Escape' && more.current?.open) {
        event.stopPropagation();
        more.current.open = false;
        more.current.querySelector('summary')?.focus();
      }
    }}>
      <summary className="secondaryButton" aria-label={`More actions for ${task.name}`}>More<span aria-hidden="true">&nbsp;⌄</span></summary>
      <div className="scheduleExtraActions">
        <button type="button" className="secondaryButton" onClick={() => choose(onEdit)}>Edit</button>
        <button type="button" className="secondaryButton" onClick={() => choose(onToggle)}>{task.enabled ? 'Pause' : 'Resume'}</button>
        <button type="button" className="dangerButton" onClick={() => choose(onDelete)}>Delete</button>
      </div>
    </details>
  </div>;
}
