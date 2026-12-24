import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '../src/ui/index.css';
import { ConversationLinkListener } from '../src/ui/hooks/useConversationLinks';
import { PromptInput } from '../src/ui/features/chat/components/PromptInput';
import { useAppStore } from '../src/ui/store/useAppStore';

import type { CoworkConversationLink, LinkedConversationRead } from '../src/shared/cowork-conversation-link';
import type { ClientEvent } from '../src/ui/types';

const target = { agentId: 'agent-fixture', conversationId: 'conv-fixture' };
let pending: CoworkConversationLink | undefined = { ...target, requestId: 1 };
let notify: (() => void) | undefined;
const reads: LinkedConversationRead[] = [];
const events: ClientEvent[] = [];
function send(event: ClientEvent) {
  events.push(event);
  if (event.type === 'session.history') useAppStore.getState().handleServerEvent({ type: 'session.history', payload: {
    sessionId: event.payload.sessionId, status: 'idle', messages: [{ type: 'assistant', uuid: 'reply', content: 'Saved response' }], hasMore: false,
  } });
}
useAppStore.getState().resetOrganizationState();
useAppStore.getState().setIPCSendEvent(send);
Object.assign(window, {
  linkFixture: {
    reads, events, listRefresh: () => useAppStore.getState().handleServerEvent({ type: 'session.list', payload: { sessions: [] } }),
    deliver: (requestId: number, connectionId?: string) => {
      pending = { ...target, requestId, connectionId };
      notify?.();
    },
  },
  electron: {
    takeConversationLink: async () => { const value = pending; pending = undefined; return value; },
    onConversationLink: (callback: () => void) => { notify = callback; return () => { notify = undefined; }; },
    getLettaEnv: async () => ({}),
    getLettaAgent: async () => ({ id: target.agentId }),
    listLettaModels: async () => [],
    readLinkedConversation: async (input: LinkedConversationRead) => {
      reads.push(input);
      if (input.connectionId === 'wrong') return { error: 'unavailable' };
      return { id: target.conversationId, agentId: target.agentId, lettaConnectionId: input.connectionId ?? 'default', title: 'Existing conversation' };
    },
  },
});
const openChat = (chat: Parameters<ReturnType<typeof useAppStore.getState>['openExistingConversation']>[0]) => useAppStore.getState().openExistingConversation(chat);
const showError = (error: string) => useAppStore.getState().setGlobalError(error);
function Fixture() {
  const session = useAppStore(state => state.activeSessionId ? state.sessions[state.activeSessionId] : undefined);
  const error = useAppStore(state => state.globalError);
  return <>
    <ConversationLinkListener userId="fixture-user" organizationId="fixture-org" onOpen={openChat} onError={showError} />
    {error && <p role="alert">{error}</p>}
    {session && <main>
      <h1>{session.title}</h1>
      {session.messages.map(message => message.type === 'assistant' ? <p key={message.uuid}>{String(message.content)}</p> : null)}
      <PromptInput sendEvent={send} />
    </main>}
  </>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><Fixture /></StrictMode>);
