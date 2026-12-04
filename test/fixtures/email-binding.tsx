// Real modal/store; fake Zoho navigation and deferred IPC. Never calls an API.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { EmailInboxModal } from '../../src/ui/features/email/components/EmailInboxModal';
import { useAppStore } from '../../src/ui/store/useAppStore';
import '../../src/ui/index.css';

const pending: Array<{ messageId: string; verify: boolean; resolve: (result: unknown) => void }> =
  [];
const events: unknown[] = [];
Object.assign(window, {
  electron: {
    getEmailConversationBinding: (_a: string, _f: string, messageId: string, verify = false) =>
      new Promise((resolve) => pending.push({ messageId, verify, resolve })),
    // A stale bulk row must not override an exact missing/error response.
    getProcessedEmailDetailsFromServer: async () => [
      { messageId: 'A', conversationId: 'conv-stale', agentId: 'agent-stale' },
    ],
    fetchEmailById: async () => ({}),
    getLettaEnv: async () => ({}),
    listLettaModels: async () => [],
    getLettaAgent: async () => null,
  },
  emailTest: {
    pending,
    injectRuntime: () => {
      const state = useAppStore.getState();
      const id = state.activeSessionId!;
      const reminder =
        '<system-reminder>\nVera execution budget for this request only: at most 100 internal agent/model-loop steps (max_turns=100).\n</system-reminder>';
      useAppStore.setState({
        sessions: {
          ...state.sessions,
          [id]: {
            ...state.sessions[id],
            messages: [
              ...state.sessions[id].messages,
              { type: 'user_prompt', id: 'budget-fixture', origin: 'user', prompt: reminder },
              {
                type: 'user_prompt',
                id: 'question-fixture',
                origin: 'channel',
                prompt: reminder + '\nPlease explain this email.',
              },
            ],
          },
        },
      });
    },
    resolve: (index: number, result: unknown) => pending[index].resolve(result),
    snapshot: () => ({
      active: useAppStore.getState().activeSessionId,
      sessions: useAppStore.getState().sessions,
      events,
    }),
  },
});
useAppStore.setState({
  sessions: {},
  activeSessionId: null,
  ipcSendEvent: (event) => events.push(event),
  prompt: '',
});
const emails = ['A', 'B'].map((messageId) => ({
  accountId: 'account',
  folderId: 'folder',
  messageId,
  subject: `Email ${messageId}`,
}));
function Fixture() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button onClick={() => setOpen(true)}>Reopen fixture</button>
      <EmailInboxModal
        open={open}
        onOpenChange={setOpen}
        emails={emails as never}
        accountId='account'
        folderId='folder'
        isFetching={false}
        onUseEmailAsInput={() => {}}
        onRefresh={() => {}}
      />
    </>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);
