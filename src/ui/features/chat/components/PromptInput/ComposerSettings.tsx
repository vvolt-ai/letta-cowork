import { useEffect, useId, useRef, useState } from 'react';
import type { ChatReasoningEffort } from '../../../../../shared/chat-reasoning-effort';
import type { DictationLanguage } from './hooks/useDictation';

const EFFORT_LABEL: Record<ChatReasoningEffort, string> = {
  none: 'Off', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra High', max: 'Max',
};
const LANGUAGES = {
  en: 'English', hi: 'Hindi', gu: 'Gujarati', es: 'Spanish', fr: 'French', de: 'German',
} satisfies Record<DictationLanguage, string>;
const selectClass = 'h-8 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-000)] px-2 text-xs text-ink-800 disabled:opacity-60';

interface ComposerSettingsProps {
  showReasoning: boolean;
  onToggleReasoning: () => void;
  supportedEfforts: readonly ChatReasoningEffort[];
  effort?: ChatReasoningEffort;
  onSelectEffort: (effort: ChatReasoningEffort | undefined) => void;
  language?: DictationLanguage;
  languageDisabled: boolean;
  onSelectLanguage: (language: DictationLanguage) => void;
  multiline: boolean;
  onToggleMultiline: () => void;
}

export function ComposerSettings({ showReasoning, onToggleReasoning, supportedEfforts, effort,
  onSelectEffort, language, languageDisabled, onSelectLanguage, multiline, onToggleMultiline,
}: ComposerSettingsProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  return (
    <div ref={root} className='shrink-0'
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={(event) => {
        if (!open || event.key !== 'Escape') return;
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }}>
      <button ref={trigger} type='button' aria-label='Composer settings' title='Composer settings'
        aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen(value => !value)}
        className='grid h-8 w-8 place-items-center rounded-lg text-ink-600 transition hover:bg-[var(--color-surface-hover)] aria-expanded:bg-[var(--color-surface-hover)]'>
        <svg viewBox='0 0 24 24' className='h-4 w-4' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' aria-hidden='true'>
          <path d='M4 7h5m4 0h7M4 17h9m4 0h3' />
          <circle cx='11' cy='7' r='2' /><circle cx='15' cy='17' r='2' />
        </svg>
      </button>
      {open && (
        <div id={panelId} role='group' aria-label='Composer settings' className='absolute bottom-full right-0 z-[80] mb-2 grid max-h-[min(20rem,60vh)] w-64 max-w-full gap-3 overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 text-xs text-ink-800 shadow-2xl'>
          <h3 className='text-sm font-semibold'>Composer settings</h3>
          <label className='grid gap-1'>
            <span className='font-medium'>Reasoning effort</span>
            <select className={selectClass} value={supportedEfforts.length ? effort ?? '' : ''} disabled={!supportedEfforts.length}
              onChange={(event) => onSelectEffort(supportedEfforts.find(level => level === event.target.value))}>
              <option value=''>{supportedEfforts.length ? 'Keep current effort' : 'Unavailable for this model'}</option>
              {supportedEfforts.map(level => <option key={level} value={level}>{EFFORT_LABEL[level]}</option>)}
            </select>
          </label>
          {language && (
            <label className='grid gap-1'>
              <span className='font-medium'>Dictation language</span>
              <select className={selectClass} value={language} disabled={languageDisabled}
                onChange={(event) => onSelectLanguage(event.target.value as DictationLanguage)}>
                {Object.entries(LANGUAGES).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </select>
            </label>
          )}
          <div className='grid gap-2 border-t border-[var(--color-border)] pt-3'>
            <label className='flex items-center justify-between gap-2'>
              <span>Show reasoning in chat</span>
              <input type='checkbox' checked={showReasoning} onChange={onToggleReasoning} className='accent-[var(--color-accent)]' />
            </label>
            <label className='flex items-center justify-between gap-2'>
              <span>Multiline</span>
              <input type='checkbox' checked={multiline} onChange={onToggleMultiline} className='accent-[var(--color-accent)]' />
            </label>
            <p className='text-muted'>{multiline ? 'Enter: new line · Cmd/Ctrl+Enter: submit' : 'Shift+Enter: new line'}</p>
          </div>
        </div>
      )}
    </div>
  );
}
