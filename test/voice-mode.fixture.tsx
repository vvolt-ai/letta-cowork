import { useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { ChatWorkspace } from '../src/ui/features/chat/components/ChatWorkspace';
import { useAppStore } from '../src/ui/store/useAppStore';
import type { ClientEvent, ServerEvent } from '../src/ui/types';
import { displayUserPrompt } from '../src/ui/features/chat/presentation';
import { VOICE_PROGRESS_PROMPT } from '../src/electron/libs/runner/voice-progress';
import '../src/ui/index.css';

const agentId = 'agent-fixture', sessionId = 'conv-fixture';
const listeners = new Set<(event: ServerEvent) => void>();
const calls: ClientEvent[] = [];
const options = new URLSearchParams(location.search);
const native = options.has('native') ? { active: undefined as string | undefined, clips: 0 } : undefined;
function emit(event: ServerEvent) {
  useAppStore.getState().handleServerEvent(event);
  for (const listener of listeners) listener(event);
}
function answer(clientRequestId: string, result: string) {
  emit({ type: 'stream.message', payload: { sessionId, clientRequestId,
    message: { type: 'result', success: true, result } as never } });
}
function update(clientRequestId: string, uuid: string, content: string, type: 'assistant' | 'reasoning' = 'assistant') {
  emit({ type: 'stream.message', payload: { sessionId, clientRequestId,
    message: { type, uuid, content } as never } });
}
Object.assign(window, { voiceFixture: { calls, answer, update, native, displayUserPrompt, guidance: VOICE_PROGRESS_PROMPT }, electron: {
  onServerEvent: options.has('noServerEvents') ? undefined : (listener: (event: ServerEvent) => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  getLettaEnv: async () => ({}), listLettaModels: async () => [],
  getLettaAgent: async () => null,
  speakLocalVoice: async (_id: string, text: string) => {
    window.dispatchEvent(new CustomEvent('fixture-local-voice', { detail: text }));
    return 'spoken';
  },
  stopLocalVoice: async () => {},
  openVoiceTranscription: async (id: string) => {
    if (!native) return 'browser';
    native.active = id;
    return 'whisper.cpp';
  },
  transcribeVoiceClip: async (id: string, samples: Float32Array) => {
    if (!native || native.active !== id || !(samples instanceof Float32Array) || !samples.length) throw Error('Invalid native clip');
    const index = native.clips++;
    if (!index) await new Promise(resolve => setTimeout(resolve, 1500));
    return ['Build the sidebar.', 'Use dark mode.', 'Check it on mobile.', 'Fix only the header.', 'Keep this unsent.'][index];
  },
  closeVoiceTranscription: async (id: string) => { if (native && native.active === id) native.active = undefined; },
} });

function sendEvent(event: ClientEvent) {
  calls.push(event);
  if (event.type !== 'session.start' && event.type !== 'session.continue' && event.type !== 'session.stopAndContinue') throw Error('Unexpected event');
  if (event.type === 'session.stopAndContinue') return; // Explicitly settle Stop in the test below.
  emit({ type: 'session.status', payload: { sessionId, status: 'running', agentId, title: 'Voice test' } });
  emit({ type: 'stream.user_prompt', payload: { sessionId, clientRequestId: event.payload.clientRequestId, prompt: event.payload.prompt } });
}
Object.assign(window, { settleVoiceStop: (success: boolean) => {
  const event = [...calls].reverse().find(entry => entry.type === 'session.stopAndContinue');
  if (!event || event.type !== 'session.stopAndContinue') throw Error('No replacement');
  if (!success) {
    emit({type:'session.sendProgress', payload: {clientRequestId: event.payload.clientRequestId!, sessionId, phase:'failed'}});
    return;
  }
  emit({type:'session.status', payload:{sessionId, status:'idle', stopState:'verified'}});
  emit({type:'stream.user_prompt', payload:{sessionId, clientRequestId:event.payload.clientRequestId, prompt:event.payload.prompt}});
} });

function Fixture() {
  const activeSessionId = useAppStore(state => state.activeSessionId);
  const session = useAppStore(state => activeSessionId ? state.sessions[activeSessionId] : undefined);
  const scroll = useRef<HTMLDivElement>(null), end = useRef<HTMLDivElement>(null);
  return <ChatWorkspace workspaceScope="fixture" activeSessionId={activeSessionId} agentId={session?.agentId} title={session?.title}
    visibleMessages={session?.messages.map((message, originalIndex) => ({ message, originalIndex })) ?? []}
    hasNewMessages={false} shouldAutoScroll agentStatus={session?.ephemeral.status ?? 'idle'}
    partialMessage="" showPartialMessage={false} partialReasoning="" isHistoryLoading={false} hasMoreHistory={false}
    reasoningSteps={[]} toolExecutions={session?.ephemeral.tools ?? []} cliResults={[]} onScroll={() => {}} onScrollToBottom={() => {}}
    onSendMessage={() => {}} onLoadMoreHistory={() => {}} sendEvent={sendEvent} scrollContainerRef={scroll}
    messagesEndRef={end} activityOpen={false} onToggleActivity={() => {}} />;
}
useAppStore.getState().setNewConversationAgentId(agentId);
useAppStore.getState().setPrompt('Unrelated typed draft');
createRoot(document.getElementById('root')!).render(<Fixture />);
