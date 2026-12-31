import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ChatBrowserPanel } from '../src/ui/features/activity/components/ChatBrowserPanel';
import { WorkspaceLayout } from '../src/ui/features/layout/components/WorkspaceLayout';
import '../src/ui/index.css';
import type { ChatBrowserState, ChatBrowserTarget } from '../src/shared/chat-browser';

const calls: unknown[] = [];
let notify: ((state: ChatBrowserState) => void) | undefined;
const state = { id: 'fixture-tab', url: 'https://example.com/', title: 'Example site', shared: false, allowNavigation: false, loading: false, parked: false };
let owner: string | undefined;
let panel: string | undefined;
Object.assign(window, {
  browserFixtureCalls: calls,
  electron: {
    onChatBrowserState: (callback: typeof notify) => { notify = callback; return () => { notify = undefined; }; },
    chatBrowserAttach: async (token: string, target: ChatBrowserTarget) => {
      panel = token;
      return owner === target.conversationId ? { ...state } : undefined;
    },
    chatBrowserDetach: async (token: string) => {
      if (panel === token) { if (owner) calls.push(['bounds', state.id, null]); panel = undefined; }
    },
    chatBrowserOpen: async (target: ChatBrowserTarget, url: string, token: string) => {
      if (panel !== token) throw Error('Stale panel');
      owner = target.conversationId;
      calls.push(['open', target, url]);
      return { ...state };
    },
    chatBrowserBounds: async (id: string, bounds: unknown, token: string) => { if (panel === token) calls.push(['bounds', id, bounds]); },
    chatBrowserPark: async (id: string, parked: boolean) => { calls.push(['park', id, parked]); state.parked = parked; notify?.({ ...state }); },
    chatBrowserReload: async (id: string) => { calls.push(['reload', id]); },
    chatBrowserOpenDevTools: async (id: string, token: string) => {
      if (panel !== token || id !== state.id) throw Error('Stale browser tab');
      calls.push(['devtools', id]);
    },
    chatBrowserShare: async (id: string, shared: boolean) => { calls.push(['share', id, shared]); Object.assign(state, { shared, allowNavigation: false }); notify?.({ ...state }); },
    chatBrowserAllowNavigation: async (id: string, allowNavigation: boolean) => { calls.push(['navigation', id, allowNavigation]); state.allowNavigation = allowNavigation; notify?.({ ...state }); },
    chatBrowserClose: async (id: string) => { calls.push(['close', id]); owner = undefined; notify?.({ ...state, closed: true }); },
  },
});

function Fixture() {
  const [conversationId, setId] = useState('conv-first');
  const [expanded, setExpanded] = useState(false);
  const [closed, setClosed] = useState(false);
  return <WorkspaceLayout resizableActivity activityExpanded={expanded} sidebar={null} chat={<><button onClick={() => setId(id => id === 'conv-first' ? 'conv-second' : 'conv-first')}>Switch conversation</button><button onClick={() => setClosed(false)}>Open right panel</button></>}
    activity={!closed && <ChatBrowserPanel key={conversationId} target={{ agentId: 'agent-fixture', conversationId }} expanded={expanded} onExpand={() => setExpanded(value => !value)} onClose={() => setClosed(true)} />} />;
}

createRoot(document.getElementById('root')!).render(<Fixture />);
