import { memo, useEffect, useRef, useState } from 'react';

import {sessionErrorDetails,sessionErrorLabel} from '../../../../electron/libs/runner/session-error-display';
import { STATUS_LABELS as DISPLAY_STATUS_LABELS } from '../progress';

import type { AgentDisplayStatus } from '../../../store/useAppStore';

interface ConversationHeaderProps {
  title: string;
  agentName: string;
  agentId?: string;
  sessionId?: string;
  status: AgentDisplayStatus;
  errorMessage?: string;
  errorDetails?: string;
  verifyingCompletion?: boolean;
  stopState?: 'stopping' | 'unverified';
  activityOpen?: boolean;
  projectOpen?: boolean;
  onToggleActivity?: () => void;
  onToggleProject?: () => void;
  onOpenMemory?: () => void;
  onToggleVoice?: () => void;
  voiceOpen?: boolean;
  onRename?: (title: string) => void;
}

const STATUS_LABELS: Record<AgentDisplayStatus, { label: string; color: string }> = {
  idle: { label: 'Idle', color: 'text-muted' },
  thinking: { label: 'Thinking', color: 'text-[var(--color-status-thinking)]' },
  running_tool: { label: 'Running tool', color: 'text-[var(--color-status-running)]' },
  waiting_approval: { label: 'Waiting approval', color: 'text-[var(--color-warning)]' },
  generating: { label: 'Responding', color: 'text-[var(--color-accent)]' },
  completed: { label: 'Completed', color: 'text-[var(--color-status-completed)]' },
  error: { label: 'Error', color: 'text-[var(--color-status-error)]' },
};

export const ConversationHeader = memo(function ConversationHeader({
  title,
  agentName,
  agentId,
  sessionId,
  status,
  errorMessage,
  errorDetails,
  verifyingCompletion,
  stopState,
  activityOpen = true,
  projectOpen = false,
  onToggleActivity,
  onToggleProject,
  onOpenMemory,
  onToggleVoice,
  voiceOpen,
  onRename,
}: ConversationHeaderProps) {
  const [rename, setRename] = useState<{ sessionId: string; title: string } | null>(null);
  const renameTrigger = useRef<HTMLButtonElement>(null);
  const renameInput = useRef<HTMLInputElement>(null);
  const editing = Boolean(rename && rename.sessionId === sessionId && onRename);
  useEffect(() => {
    if (editing) renameInput.current?.select();
  }, [editing]);
  useEffect(() => { setRename(null); }, [sessionId]);
  const finishRename = () => {
    setRename(null);
    requestAnimationFrame(() => renameTrigger.current?.focus());
  };
  const showFailure = status==='error'||Boolean(errorMessage&&['idle','completed'].includes(status));
  const statusMeta = {
    ...(STATUS_LABELS[status] ?? STATUS_LABELS.idle),
    ...(showFailure?{color:STATUS_LABELS.error.color}:{}),
    label: showFailure ? sessionErrorLabel(errorDetails) : DISPLAY_STATUS_LABELS[status] ?? DISPLAY_STATUS_LABELS.idle,
  };
  const toggleLabel = activityOpen ? 'Hide activity' : 'Show activity';
  const toggleAria = activityOpen ? 'Hide activity panel' : 'Show activity panel';
  const isRawConversationId = title.startsWith('conv-');
  const displayTitle = !title || isRawConversationId ? 'New conversation' : title;

  const handleOpenInLetta = () => {
    if (agentId && sessionId) {
      const lettaUrl = new URL(`https://chat.letta.com/chat/${encodeURIComponent(agentId)}`);
      lettaUrl.searchParams.set('conversation', sessionId);
      window.electron.openExternal(lettaUrl.href);
    }
  };

  return (
    <header className='h-12 border-b border-[var(--color-border)] bg-[var(--color-bg-000)]/90 px-4 backdrop-blur-md lg:px-8'>
      <div className='mx-auto grid h-full w-full max-w-[1200px] grid-cols-[minmax(0,1fr)_auto] items-center gap-3 lg:grid-cols-[1fr_auto_1fr]'>
        <div className='hidden min-w-0 items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted lg:flex'>
          <span>Vera Cowork</span>
          <span className='hidden h-1 w-1 rounded-full bg-[var(--color-border-hover)] sm:block' />
          <span className='hidden truncate sm:block'>{agentName}</span>
        </div>

        <div className='flex min-w-0 items-center justify-start gap-2 lg:justify-center'>
          {editing && rename ? (
            <form className='flex min-w-0 items-center gap-1' onSubmit={event => {
              event.preventDefault();
              const next = rename.title.trim();
              if (next) { if (next !== title) onRename?.(next); finishRename(); }
            }} onKeyDown={event => {
              if (event.key === 'Escape') { event.preventDefault(); finishRename(); }
            }}>
              <input ref={renameInput} aria-label='Conversation name' maxLength={160}
                value={rename.title} onChange={event => setRename({ ...rename, title: event.target.value })}
                className='min-w-0 max-w-48 rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1 text-xs text-ink-900' />
              <button type='submit' disabled={!rename.title.trim()} className='shrink-0 rounded px-1 text-xs font-semibold text-ink-900 disabled:opacity-50'>Save</button>
              <button type='button' onClick={finishRename} className='shrink-0 rounded px-1 text-xs text-muted' aria-label='Cancel rename'>×</button>
            </form>
          ) : (
            <>
              <h2 className='min-w-0 max-w-[50vw] truncate text-[15px] font-medium tracking-tight text-ink-900 sm:max-w-[40vw]'>{displayTitle}</h2>
              {sessionId && onRename && (
                <button ref={renameTrigger} type='button' aria-label='Rename conversation' title='Rename conversation'
                  onClick={() => setRename({ sessionId, title: displayTitle })}
                  className='inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted hover:bg-[var(--color-surface-hover)] hover:text-ink-900'>
                  <svg viewBox='0 0 24 24' className='h-3.5 w-3.5' fill='none' stroke='currentColor' strokeWidth='1.8' aria-hidden='true'>
                    <path d='m14 5 5 5M5 19l4-1 11-11-3-3L6 15l-1 4Z' />
                  </svg>
                </button>
              )}
            </>
          )}
          <span
            title={sessionErrorDetails(errorDetails) ?? errorMessage}
            className={`hidden max-w-[38vw] shrink-0 items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-0.5 text-[10px] font-medium sm:inline-flex sm:max-w-[24rem] ${statusMeta.color}`}
          >
            <span className='h-1.5 w-1.5 rounded-full bg-current' />
            <span className='min-w-0 truncate'>
              {stopState === 'stopping'
                ? 'Stopping'
                : stopState === 'unverified'
                  ? 'Stop unverified'
                  : verifyingCompletion && status === 'generating'
                    ? 'Verifying completion'
                    : statusMeta.label}
            </span>
          </span>
        </div>

        <div className='flex items-center justify-self-end gap-1.5'>
          {onToggleVoice && <button type='button' aria-pressed={voiceOpen} onClick={onToggleVoice} className={`h-8 shrink-0 rounded-full px-3.5 text-xs font-semibold text-white transition-colors hover:bg-violet-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500 ${voiceOpen ? 'bg-violet-800' : 'bg-violet-700'}`}>Discuss live</button>}
          {onOpenMemory ? (
            <button
              type='button'
              onClick={onOpenMemory}
              aria-label='Open memory'
              title='Open memory'
              className='inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[var(--color-border)] px-2.5 text-xs text-ink-600 hover:bg-[var(--color-surface-hover)]'
            >
              <svg
                viewBox='0 0 24 24'
                className='h-3.5 w-3.5'
                fill='none'
                stroke='currentColor'
                strokeWidth='1.7'
                aria-hidden='true'
              >
                <path d='M12 5v15M12 5C8 2 3 4 3 4v15s5-2 9 1c4-3 9-1 9-1V4s-5-2-9 1Z' />
              </svg>
              <span className='hidden xl:inline'>Memory</span>
            </button>
          ) : null}
          {onToggleProject ? (
            <button
              type='button'
              onClick={onToggleProject}
              aria-pressed={projectOpen}
              className={`hidden h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition lg:inline-flex ${projectOpen ? 'border-[var(--color-accent)] bg-[var(--color-accent-light)] text-[var(--color-accent)]' : 'border-[var(--color-border)] bg-[var(--color-surface)] text-ink-600 hover:bg-[var(--color-surface-hover)] hover:text-ink-900'}`}
              title={projectOpen ? 'Hide project files' : 'Show project files'}
            >
              <svg
                className='h-3.5 w-3.5'
                viewBox='0 0 24 24'
                fill='none'
                stroke='currentColor'
                strokeWidth='2'
              >
                <path d='M3 6.5h6l2 2h10v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' />
                <path d='M3 8.5v-3a2 2 0 0 1 2-2h4l2 2h4' />
              </svg>
              Files
            </button>
          ) : null}

          {/* Open in Letta Button */}
          {agentId && sessionId && (
            <button
              onClick={handleOpenInLetta}
              className='inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-xs font-medium text-ink-600 transition hover:bg-[var(--color-surface-hover)] hover:text-ink-900'
              title='Open in Letta'
              aria-label='Open in Letta'
            >
              <svg
                className='h-3 w-3'
                viewBox='0 0 24 24'
                fill='none'
                stroke='currentColor'
                strokeWidth='2'
              >
                <path d='M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' />
                <polyline points='15 3 21 3 21 9' />
                <line x1='10' y1='14' x2='21' y2='3' />
              </svg>
              <span className='hidden sm:inline'>Letta</span>
            </button>
          )}

          {onToggleActivity ? (
            <button
              type='button'
              onClick={onToggleActivity}
              aria-label={toggleAria}
              title={toggleLabel}
              className='hidden h-8 w-8 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] text-ink-700 transition hover:bg-[var(--color-surface-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] lg:inline-flex'
            >
              <svg
                viewBox='0 0 24 24'
                className='h-4 w-4 text-ink-500'
                fill='none'
                stroke='currentColor'
                strokeWidth='2'
              >
                {activityOpen ? <path d='M15 6l-6 6 6 6' /> : <path d='M9 6l6 6-6 6' />}
              </svg>
            </button>
          ) : null}
        </div>
      </div>
    </header>
  );
});
