/**
 * PromptTextArea component - textarea with attach, mic, and send buttons.
 */

import { memo, useId } from 'react';
import type { DictationPhase } from './hooks/useDictation';

export interface PromptTextAreaProps {
  prompt: string;
  disabled: boolean;
  isRunning: boolean;
  isUploading: boolean;
  canSend: boolean;
  placeholder: string;
  promptRef: React.RefObject<HTMLTextAreaElement | null>;
  onPromptChange: (value: string) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste: (event: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  onAttach: () => void;
  onSend: () => void;
  onStop: () => void;
  multiline?: boolean;
  onToggleMultiline?: () => void;
  onQueueAfterResponse?: () => void;
  onStopAndResend?: () => void;
  canAppendWhileRunning?: boolean;
  /** Speech-to-text */
  onMicToggle?: () => void;
  onMicCancel?: () => void;
  dictationPhase?: DictationPhase;
  isMicSupported?: boolean;
}

export const PromptTextArea = memo(function PromptTextArea({
  prompt,
  disabled,
  isRunning,
  isUploading,
  canSend,
  placeholder,
  promptRef,
  onPromptChange,
  onKeyDown,
  onPaste,
  onAttach,
  onSend,
  onStop,
  multiline = false,
  onToggleMultiline,
  onQueueAfterResponse,
  onStopAndResend,
  canAppendWhileRunning = false,
  onMicToggle,
  onMicCancel,
  dictationPhase = 'idle',
  isMicSupported = false,
}: PromptTextAreaProps) {
  const keyboardHelpId = useId();
  const isMicListening = dictationPhase === 'recording';
  const micBusy = dictationPhase !== 'idle' && !isMicListening;
  const dictationStatus = {
    idle: '', permission: 'Waiting for microphone permission…', recording: 'Recording on this device…',
    preparing: 'Preparing speech model (first use may download it)…', transcribing: 'Transcribing on this device…',
  }[dictationPhase];
  return (
    <div className='mt-1 flex flex-col gap-1'>
      {dictationStatus && (
        <div className='flex items-center gap-2 px-1 text-xs text-muted'>
          <span role='status'>{dictationStatus}</span>
          <button type='button' className='underline' onClick={onMicCancel}>Cancel dictation</button>
        </div>
      )}
      <div className='flex items-end gap-2'>
        <button
          type='button'
          onClick={onAttach}
          className='flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-muted transition hover:bg-[var(--color-surface-hover)] hover:text-ink-900'
          disabled={disabled && !isRunning}
          aria-label='Attach files'
        >
          <svg
            viewBox='0 0 24 24'
            className='h-4 w-4'
            fill='none'
            stroke='currentColor'
            strokeWidth='1.6'
          >
            <path d='M16.5 6.5l-7.1 7.1a3 3 0 104.2 4.2l6-6a4 4 0 10-5.7-5.7l-6.3 6.3' />
          </svg>
        </button>

        {isMicSupported && (
          <button
            type='button'
            onClick={onMicToggle}
            title={isMicListening ? 'Stop recording' : 'Speak to write'}
            aria-label={isMicListening ? 'Stop recording' : 'Speak to write'}
            aria-pressed={isMicListening}
            disabled={micBusy || (!isMicListening && disabled && !isRunning)}
            className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-[18px] border transition ${
              isMicListening
                ? 'border-red-400 bg-red-50 text-red-500'
                : 'border-transparent bg-transparent text-muted hover:bg-[var(--color-surface-hover)] hover:text-ink-900'
            }`}
          >
            {/* Pulsing ring when listening */}
            {isMicListening && (
              <span className='absolute inset-0 rounded-[18px] animate-ping bg-red-400/30' />
            )}
            <svg
              viewBox='0 0 24 24'
              className='relative h-4 w-4'
              fill='none'
              stroke='currentColor'
              strokeWidth='1.75'
            >
              <rect x='9' y='2' width='6' height='11' rx='3' />
              <path d='M5 10a7 7 0 0014 0M12 19v3M9 22h6' strokeLinecap='round' />
            </svg>
          </button>
        )}

        <textarea
          rows={1}
          className='min-w-0 flex-1 min-h-[44px] max-h-[168px] resize-none border-0 bg-transparent px-2 py-2.5 text-sm leading-6 text-ink-900 placeholder:text-muted focus:outline-none focus:ring-0 disabled:cursor-not-allowed disabled:opacity-60'
          aria-label='Message'
          aria-describedby={onToggleMultiline ? keyboardHelpId : undefined}
          placeholder={isMicListening ? 'Listening…' : placeholder}
          value={prompt}
          onChange={(e) => onPromptChange(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          ref={promptRef}
          disabled={disabled && !isRunning}
        />
        <button
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${
            isRunning
              ? 'bg-[var(--color-status-error)] text-white hover:bg-[var(--color-status-error)]/90'
              : 'bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)]'
          }`}
          onClick={isRunning ? onStop : onSend}
          aria-label={isRunning ? 'Stop session' : 'Send prompt'}
          disabled={(disabled && !isRunning) || (!isRunning && (!canSend || isUploading))}
        >
          {isRunning ? (
            <svg viewBox='0 0 24 24' className='h-4 w-4' aria-hidden='true'>
              <rect x='6' y='6' width='12' height='12' rx='2' fill='currentColor' />
            </svg>
          ) : isUploading ? (
            <svg
              viewBox='0 0 24 24'
              className='h-4 w-4 animate-spin'
              fill='none'
              stroke='currentColor'
              strokeWidth='2'
            >
              <circle className='opacity-25' cx='12' cy='12' r='10' stroke='currentColor' />
              <path className='opacity-75' d='M4 12a8 8 0 018-8' stroke='currentColor' />
            </svg>
          ) : (
            <svg viewBox='0 0 24 24' className='h-4 w-4' aria-hidden='true'>
              <path
                d='M3.4 20.6 21 12 3.4 3.4l2.8 7.2L16 12l-9.8 1.4-2.8 7.2Z'
                fill='currentColor'
              />
            </svg>
          )}
        </button>
      </div>
      {onToggleMultiline && (
        <div className='flex flex-wrap items-center gap-x-2 gap-y-1 px-2 text-xs text-muted'>
          <button type='button' aria-pressed={multiline} onClick={() => { onToggleMultiline(); promptRef.current?.focus(); }}
            className='rounded-md px-1.5 py-1 font-medium hover:bg-[var(--color-surface-hover)] aria-pressed:bg-[var(--color-accent-light)] aria-pressed:text-ink-900'>
            Multiline
          </button>
          <span id={keyboardHelpId}>{multiline ? `Enter for a new line · Cmd/Ctrl+Enter to ${isRunning ? 'queue' : 'send'}` : 'Shift+Enter for a new line'}</span>
        </div>
      )}
      {isRunning && canAppendWhileRunning ? (
        <div className='flex flex-wrap justify-end gap-2 pt-1'>
          <button
            type='button'
            onClick={onQueueAfterResponse}
            className='rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-ink-700 transition hover:border-[var(--color-accent)] hover:text-[var(--color-accent)]'
          >
            Queue message
          </button>
          <details className='group/interrupt relative text-xs'>
            <summary className='cursor-pointer rounded-full px-3 py-1.5 text-muted hover:bg-[var(--color-surface-hover)] hover:text-ink-900'>
              Interrupt & update
            </summary>
            <div className='absolute bottom-full right-0 z-50 mb-2 w-64 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 shadow-[var(--shadow-card)]'>
              <p className='leading-5 text-ink-700'>
                Request a stop, then add this draft to the current request. Submission waits for
                stop confirmation; unverified stops keep your draft.
              </p>
              <button
                type='button'
                onClick={onStopAndResend}
                className='mt-2 rounded-lg border border-warning/40 bg-[var(--color-warning-light)] px-3 py-1.5 font-medium text-warning'
              >
                Confirm stop & update
              </button>
            </div>
          </details>
        </div>
      ) : null}
    </div>
  );
});
