import { useCallback, useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react';

import { VoiceWave } from './VoiceWave';
import { stripSpokenProgress, voiceProgressText } from '../../../../electron/libs/runner/voice-progress';
import { composerDraftKey, useAppStore } from '../../../store/useAppStore';
import { finalAssistantText, sameAssistantMessage } from '../../../utils/assistant-messages';

import type { SDKAssistantMessage, ServerEvent } from '../../../types';

type SendVoice = (text: string, onRequest: (id: string) => void) => Promise<void>;
type Take = { id: string; sessionId?: string; text?: string; heard: SDKAssistantMessage[]; progress: string[]; started: boolean };
type Capture = { controller: AbortController; timer?: number; sendTimer?: number; lastVoiceAt: number; pending: boolean; discardPending?: boolean };
type SpeechItem = { text: string; kind: 'progress' | 'reply' | 'test' };
const button = 'inline-flex min-h-8 shrink-0 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium hover:bg-[var(--color-surface-hover)] focus-visible:outline-2 focus-visible:outline-violet-500 disabled:opacity-50';
const autoSendDelaySeconds = 5;
const autoSendDelayMs = autoSendDelaySeconds * 1000;
const maxLength = 2400;

export function VoiceMode({ onSend, onClose }: { onSend: SendVoice; onClose: () => void }) {
  const [phase, setPhase] = useState('Mic off');
  const [backend, setBackend] = useState<'browser' | 'whisper.cpp'>('browser');
  const [status, setStatus] = useState('');
  const [warning, setWarning] = useState('');
  const [draft, setDraft] = useState('');
  const [autoSendPending, setAutoSendPending] = useState(false);
  const [sendSecondsLeft, setSendSecondsLeft] = useState<number | null>(null);
  const [lastHeard, setLastHeard] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [speech, setSpeech] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const [canReplay, setCanReplay] = useState(false);
  const transcriptId = useId();
  const draftRef = useRef('');
  const autoSendArmed = useRef(false);
  const manualDraft = useRef(false);
  const capture = useRef<Capture | undefined>(undefined);
  const playback = useRef<AbortController | undefined>(undefined);
  const speechQueue = useRef<SpeechItem[]>([]);
  const quietUntil = useRef(0);
  const lastReply = useRef('');
  const awaiting = useRef(false);
  const turn = useRef<Take | undefined>(undefined);
  const scope = useRef<{ key: string; agentId?: string; connectionId?: string } | undefined>(undefined);
  const latest = useRef({ onSend, onClose });
  useLayoutEffect(() => { latest.current = { onSend, onClose }; }, [onSend, onClose]);

  function changeDraft(text: string) { draftRef.current = text; setDraft(text); }
  const disarmAutoSend = useCallback(() => {
    window.clearTimeout(capture.current?.sendTimer);
    autoSendArmed.current = false;
    setAutoSendPending(false);
    setSendSecondsLeft(null);
  }, []);
  const keepDraftUnsent = useCallback(() => {
    disarmAutoSend();
    manualDraft.current = Boolean(draftRef.current.trim());
  }, [disarmAutoSend]);
  function scheduleAutoSend(owner: Capture) {
    window.clearTimeout(owner.sendTimer);
    const check = () => {
      if (capture.current !== owner || owner.controller.signal.aborted || !autoSendArmed.current || document.hidden) return;
      if (owner.pending) { setSendSecondsLeft(null); return; }
      const remaining = autoSendDelayMs - (performance.now() - owner.lastVoiceAt);
      if (remaining > 0) {
        const seconds = Math.ceil(remaining / 1000);
        setSendSecondsLeft(seconds);
        owner.sendTimer = window.setTimeout(check, remaining - (seconds - 1) * 1000);
        return;
      }
      disarmAutoSend();
      // Don't silently retry a blocked submission or schedule a second copy.
      manualDraft.current = true;
      if (awaiting.current || (turn.current && !turn.current.started)) {
        setStatus('Voice draft kept unsent: the previous message is still starting.');
        return;
      }
      void submit();
    };
    check();
  }
  function mute() {
    if (autoSendArmed.current) setStatus('Voice draft kept unsent.');
    keepDraftUnsent();
    capture.current?.controller.abort();
    window.clearTimeout(capture.current?.timer);
    capture.current = undefined;
    setPhase('Mic off');
  }
  function refreshIdle(owner: Capture) {
    window.clearTimeout(owner.timer);
    owner.timer = window.setTimeout(() => {
      if (capture.current === owner) mute(); // Keep reply playback available after a long coding turn.
    }, 120_000);
  }

  function stopSpeech() {
    speechQueue.current = [];
    playback.current?.abort();
  }

  function drainSpeech() {
    if (playback.current) return;
    const next = speechQueue.current.shift();
    if (!next) return;
    const owner = new AbortController();
    playback.current = owner;
    if (capture.current) refreshIdle(capture.current);
    setSpeaking(true);
    setSpeech('Starting local playback…');
    void import('./voice-audio').then(async ({ speakReply }) => {
      if (owner.signal.aborted) return 'cancelled';
      return speakReply(next.text, owner.signal, () => { if (playback.current === owner) setSpeech('Speaking…'); });
    }).catch(() => 'failed').then(result => {
      if (playback.current !== owner) return;
      setSpeech(result === 'spoken' ? (next.kind === 'progress' ? 'Progress update played.' : 'Reply played.') : result === 'cancelled' ? '' :
        result === 'unavailable' ? 'No local voice is available. Read the reply in chat.' : 'Voice playback failed. Read the reply in chat or try Play reply again.');
    }).finally(() => {
      if (playback.current !== owner) return;
      playback.current = undefined;
      quietUntil.current = performance.now() + 400;
      setSpeaking(false);
      drainSpeech();
    });
  }

  function play(text: string, kind: SpeechItem['kind'] = 'reply') {
    speechQueue.current.push({ text, kind });
    drainSpeech();
  }
  const playFromStream = useEffectEvent(play);

  useLayoutEffect(() => {
    const initial = useAppStore.getState();
    const initialSession = initial.activeSessionId ? initial.sessions[initial.activeSessionId] : undefined;
    scope.current = { key: composerDraftKey(initial), agentId: initialSession?.agentId, connectionId: initialSession?.lettaConnectionId };
    const unsubscribe = useAppStore.subscribe(state => {
      const previous = scope.current;
      if (!previous) return;
      const key = composerDraftKey(state);
      const session = state.activeSessionId ? state.sessions[state.activeSessionId] : undefined;
      if (previous.key.startsWith('new:') && turn.current?.started && key === `chat:${turn.current.sessionId}`) {
        scope.current = { key, agentId: session?.agentId, connectionId: session?.lettaConnectionId };
      } else if (key !== previous.key || session?.agentId !== previous.agentId || session?.lettaConnectionId !== previous.connectionId) {
        capture.current?.controller.abort();
        stopSpeech();
        turn.current = undefined;
        latest.current.onClose();
      }
    });
    const receive = (event: ServerEvent) => {
      if (event.type === 'stream.user_prompt') {
        const { sessionId, clientRequestId } = event.payload;
        const pending = turn.current;
        if (pending && clientRequestId === pending.id && (!pending.sessionId || pending.sessionId === sessionId)) {
          if (pending.started) return;
          stopSpeech();
          pending.sessionId = sessionId;
          pending.started = true;
          if (pending.text !== undefined && draftRef.current.trim() === pending.text) {
            manualDraft.current = false;
            changeDraft('');
          }
          setStatus('Instruction sent to this chat.');
        } else if (clientRequestId && sessionId === useAppStore.getState().activeSessionId && scope.current?.key === `chat:${sessionId}` &&
                   (!pending || pending.started)) {
          // A normal Send in this same chat should also speak while Voice mode is open.
          if (autoSendArmed.current) setStatus('Voice draft kept unsent.');
          keepDraftUnsent();
          stopSpeech();
          turn.current = { id: clientRequestId, sessionId, started: true, heard: [], progress: [] };
        }
        return;
      }
      const pending = turn.current;
      if (!pending) return;
      if (event.type === 'session.status' && event.payload.sessionId === pending.sessionId && pending.started &&
          (event.payload.stopState === 'stopping' || event.payload.stopState === 'unverified' || event.payload.stopState === 'verified')) {
        stopSpeech();
        turn.current = undefined;
        return;
      }
      if ((event.type === 'session.sendProgress' && event.payload.clientRequestId === pending.id && event.payload.phase === 'failed') ||
          (event.type === 'session.messageAdmission' && event.payload.clientRequestId === pending.id && event.payload.state === 'cancelled')) {
        turn.current = undefined;
        setStatus('');
        setWarning('The instruction did not start. Check the chat before trying again.');
        return;
      }
      if (event.type !== 'stream.message' || !pending.started || event.payload.clientRequestId !== pending.id || event.payload.sessionId !== pending.sessionId) return;
      const { message } = event.payload;
      if (message.type === 'assistant') {
        const previous = pending.heard[pending.heard.length - 1];
        let accumulated = message;
        if (previous && sameAssistantMessage(previous, message)) {
          accumulated = { ...message, content: previous.content + message.content };
          pending.heard[pending.heard.length - 1] = accumulated;
        } else if (pending.heard.length < 64) pending.heard.push(message);
        else return;
        const update = voiceProgressText(accumulated.content);
        if (update && pending.progress.length < 2 && scope.current?.key === `chat:${pending.sessionId}` &&
            !pending.progress.some(previous => voiceProgressText(previous) === update)) {
          pending.progress.push(accumulated.content);
          playFromStream(update, 'progress');
        }
        return;
      }
      if (message.type !== 'result') return;
      turn.current = undefined;
      if (!message.success) { setStatus(''); setWarning('The turn did not complete. Check the chat.'); return; }
      const fullText = finalAssistantText(typeof message.result === 'string' ? message.result : undefined,
        pending.heard[pending.heard.length - 1], pending.heard, (message as { clientRunId?: string }).clientRunId);
      const text = fullText ? stripSpokenProgress(fullText, pending.heard.map(message => message.content).filter(content => voiceProgressText(content))) : '';
      const finalReply = text && !voiceProgressText(text) ? text : '';
      setStatus(finalReply ? 'Reply ready in chat.' : 'Turn finished without a spoken reply.');
      if (!finalReply || scope.current?.key !== `chat:${pending.sessionId}`) return;
      lastReply.current = finalReply;
      setCanReplay(true);
      playFromStream(finalReply);
    };
    const unsubscribeEvents = window.electron?.onServerEvent?.(receive);
    const hidden = () => {
      if (document.hidden) {
        keepDraftUnsent();
        capture.current?.controller.abort();
        latest.current.onClose();
      }
    };
    document.addEventListener('visibilitychange', hidden);
    return () => {
      unsubscribe(); unsubscribeEvents?.();
      document.removeEventListener('visibilitychange', hidden);
      capture.current?.controller.abort();
      const speaking = playback.current;
      playback.current = undefined;
      speechQueue.current = [];
      speaking?.abort();
      window.clearTimeout(capture.current?.timer);
      window.clearTimeout(capture.current?.sendTimer);
      autoSendArmed.current = false;
      capture.current = undefined;
      turn.current = undefined;
      scope.current = undefined;
    };
  }, [keepDraftUnsent]);

  async function submit() {
    const text = draftRef.current.trim();
    if (!text || awaiting.current || !scope.current || (turn.current && !turn.current.started)) return;
    awaiting.current = true;
    keepDraftUnsent();
    setBusy(true);
    setWarning('');
    stopSpeech();
    turn.current = undefined;
    setStatus('Sending. If the agent is working, Cowork verifies the stop first.');
    try {
      const sessionId = useAppStore.getState().activeSessionId ?? undefined;
      await latest.current.onSend(text, id => { turn.current = { id, text, sessionId, heard: [], progress: [], started: false }; });
      if (!scope.current) return;
      setStatus(previous => previous.startsWith('Sending.') ? 'Instruction accepted. Waiting for it to start.' : previous);
    } catch (error) {
      turn.current = undefined;
      if (scope.current) {
        setStatus('');
        setWarning(error instanceof Error ? `${error.message} Check the chat before trying again.` : 'Check the chat before trying again.');
      }
    } finally {
      awaiting.current = false;
      if (scope.current) setBusy(false);
    }
  }

  function sendNow() {
    const owner = capture.current;
    if (!owner || owner.controller.signal.aborted || owner.pending || !autoSendArmed.current || document.hidden) return;
    void submit();
  }

  async function startMic() {
    if (capture.current || !scope.current) return;
    setWarning('');
    setPhase('Starting mic');
    const owner: Capture = { controller: new AbortController(), lastVoiceAt: performance.now(), pending: false };
    capture.current = owner;
    const { signal } = owner.controller;
    refreshIdle(owner);
    try {
      const { startVoiceAudio } = await import('./voice-audio');
      await startVoiceAudio({ signal,
        shouldPause: () => Boolean(playback.current) || performance.now() < quietUntil.current,
        onPhase: next => { if (!signal.aborted) setPhase(next); },
        onBackend: next => { if (!signal.aborted) setBackend(next); },
        onVoiceActivity: () => { owner.lastVoiceAt = performance.now(); },
        onUtterancePending: pending => {
          owner.pending = pending;
          if (!pending) owner.discardPending = false;
          scheduleAutoSend(owner);
        },
        onTranscript: async text => {
          if (signal.aborted || owner.discardPending) return;
          refreshIdle(owner);
          const next = [draftRef.current, text].filter(Boolean).join(' ');
          if (next.length > maxLength) {
            keepDraftUnsent();
            setWarning('That instruction is too long. Edit or clear the draft.');
            return;
          }
          setWarning('');
          changeDraft(next);
          setLastHeard(next);
          if (!manualDraft.current && !awaiting.current && (!turn.current || turn.current.started)) {
            autoSendArmed.current = true;
            setAutoSendPending(true);
            setStatus(`Sends after ${autoSendDelaySeconds} seconds of silence.`);
          } else {
            keepDraftUnsent();
            setStatus('Voice draft kept unsent.');
          }
        }, onError: message => { if (!signal.aborted) { mute(); setWarning(message); } },
      });
    } catch { if (!signal.aborted) { mute(); setWarning('Could not open the microphone. You can still type an instruction.'); } }
  }

  const phaseText = speaking ? 'Speaking' : phase;
  const playbackWarning = speech.startsWith('No local voice') || speech.startsWith('Voice playback failed') ? speech : '';
  return <section aria-label="Live discussion" className="mx-auto mb-4 w-full max-w-[920px] overflow-hidden rounded-xl border border-violet-400 bg-[var(--color-surface)] text-sm text-ink-900">
    <header className="flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-1 sm:px-4">
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 sm:gap-x-7">
        <h3 className="inline-flex shrink-0 items-center gap-2 font-semibold"><VoiceWave className="size-5 text-violet-600" />Discuss live</h3>
        <span role="status" className="inline-flex shrink-0 items-center gap-2 text-xs text-ink-700">
          <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${phaseText === 'Listening' ? 'bg-[var(--color-success)]' : phaseText === 'Mic off' ? 'bg-[var(--color-muted)]' : 'bg-violet-500'}`} />
          {phaseText}
        </span>
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-1">
        {speaking && <button type="button" className={button} onClick={stopSpeech}>Stop speaking</button>}
        <button type="button" className={button} onClick={phase === 'Mic off' ? () => void startMic() : mute} aria-label={phase === 'Mic off' ? 'Enable mic' : 'Mute mic'}>
          <svg aria-hidden="true" className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="9" y="2.5" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0m-7 7v3" /></svg>
          {phase === 'Mic off' ? 'Enable mic' : 'Mute'}
        </button>
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-[var(--color-border)]" />
        <button type="button" className={button} onClick={onClose} aria-label="End live discussion">
          <svg aria-hidden="true" className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="5" y="5" width="14" height="14" rx="2" /></svg>End
        </button>
      </div>
    </header>
    <div className="flex min-h-10 flex-wrap items-center gap-x-2 border-t border-[var(--color-border)] px-3 sm:gap-x-3 sm:px-4">
      <span className="shrink-0 text-xs text-ink-600">You said</span>
      <span data-testid="voice-transcript-preview" className={`min-w-0 flex-1 truncate ${draft || lastHeard ? '' : 'text-muted'}`}>{draft || lastHeard || `Speak, then pause for ${autoSendDelaySeconds} seconds to send.`}</span>
      {autoSendPending ? <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        {sendSecondsLeft !== null && <>
          <span role="timer" className="whitespace-nowrap text-xs tabular-nums text-ink-700">Sending in {sendSecondsLeft}s</span>
          <button type="button" className={`${button} bg-violet-600 text-white hover:bg-violet-700`} disabled={busy} onClick={sendNow}>Send now</button>
        </>}
        <button type="button" className={`${button} bg-violet-500/10`} aria-label="Cancel auto-send" title="Cancel auto-send and keep the draft" onClick={() => { keepDraftUnsent(); setStatus('Auto-send canceled. Voice draft kept unsent.'); }}>Cancel send</button>
      </div>
        : draft.trim() && <span className="shrink-0 rounded-full bg-violet-500/10 px-2 py-0.5 text-[11px] text-ink-700">{busy ? 'Sending…' : 'Not sent'}</span>}
      <button type="button" className={button} aria-expanded={expanded} aria-controls={transcriptId} onClick={() => setExpanded(value => !value)}>
        Transcript
        <svg aria-hidden="true" className={`size-4 transition-transform motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m6 9 6 6 6-6" /></svg>
      </button>
    </div>
    <div id={transcriptId} hidden={!expanded} className="border-t border-[var(--color-border)] px-3 py-2 sm:px-4">
      <p className="mb-2 text-xs text-ink-600">Voice drafts send after {autoSendDelaySeconds} seconds of silence. Edit or cancel to keep the draft unsent. If the agent is working, Cowork verifies the stop before sending the new instruction.</p>
      {phase !== 'Mic off' && backend === 'whisper.cpp' && <p className="mb-2 text-xs text-ink-600">Transcribing on this Mac with whisper.cpp</p>}
      <textarea aria-label="Voice instruction" value={draft} maxLength={maxLength} rows={2} placeholder="Edit or type an instruction…" onChange={event => { changeDraft(event.target.value); keepDraftUnsent(); setStatus(''); }} className="block max-h-32 w-full resize-y rounded-lg border border-[var(--color-border)] bg-transparent px-2.5 py-1.5 focus-visible:outline-2 focus-visible:outline-violet-500" />
      <div className="mt-1 flex flex-wrap items-center gap-1">
        <button type="button" className={`${button} bg-violet-600 text-white hover:bg-violet-700`} disabled={!draft.trim() || busy} onClick={() => void submit()}>Send voice instruction</button>
        <button type="button" className={button} disabled={!draft.trim()} onClick={() => {
          if (capture.current?.pending) capture.current.discardPending = true;
          changeDraft(''); setLastHeard(''); keepDraftUnsent(); setStatus('');
        }}>Clear</button>
        {canReplay && <button type="button" className={button} disabled={speaking} onClick={() => play(lastReply.current)}>Play reply</button>}
        <button type="button" className={button} disabled={speaking} onClick={() => play('Cowork voice playback is working.', 'test')}>Test voice</button>
      </div>
    </div>
    <p role="status" className={expanded && (status || speech) ? 'px-4 pb-2 text-xs text-ink-600' : 'sr-only'}>{[status, playbackWarning ? '' : speech].filter(Boolean).join(' ')}</p>
    {(warning || playbackWarning) && <p role="alert" className="border-t border-[var(--color-border)] px-4 py-2 text-xs text-ink-700">{warning || playbackWarning}</p>}
  </section>;
}
