// Synthetic browser-only API and native-event fixture. No provider or business IO.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/index.css';
import { DashboardWorkspace } from '../src/ui/features/dashboard/DashboardWorkspace';
import { useAppStore } from '../src/ui/store/useAppStore';
import type { DashboardConfiguration, PersonalDashboard } from '../src/shared/personal-dashboard';
import type { ClientEvent, ServerEvent } from '../src/ui/types';

const boardOne = '11111111-1111-4111-8111-111111111111';
const boardTwo = '22222222-2222-4222-8222-222222222222';
const boardThree = '33333333-3333-4333-8333-333333333333';
const now = new Date().toISOString();
function board(id: string, title: string, isDefault: boolean, order: number): PersonalDashboard {
  return {
    id,
    title,
    kind: title === 'Logistics' ? 'logistics' : 'contracts',
    isDefault,
    sortOrder: order,
    archivedAt: null,
    contentRevision: 1,
    interactionConversationId: null,
    markdown: `# ${title} fixture summary\n\n| Record | State |\n| --- | --- |\n| SAFE-FIXTURE | Needs review |\n\n![blocked](https://tracking.test/summary)\n\n${Array.from({ length: 25 }, (_, index) => `## Fixture section ${index}\n\nStored fixture evidence and unresolved work.\n`).join('\n')}`,
    maintainingAgentId: 'agent-fixture',
    conversationId: 'conv-maintenance',
    lettaConnectionId: 'organization-default',
    maintenancePrompt: `${title} fixture instructions`,
    enabled: false,
    refreshIntervalMinutes: 60,
    configurationToken: crypto.randomUUID(),
    configurationUpdatedAt: now,
    createdAt: now,
    updatedAt: now,
    updatedByAgentId: 'agent-fixture',
    refreshState: {
      status: 'idle',
      runId: null,
      lastAttemptAt: null,
      lastSuccessAt: now,
      error: null,
    },
  };
}
const data: Record<string, PersonalDashboard[]> = {
  one: [board(boardOne, 'Contracts', true, 0), board(boardTwo, 'Logistics', false, 1)],
  two: [board(boardThree, 'Other owner', true, 0)],
};
let owner = 'one',
  sequence = 0,
  holdId = '',
  releaseRead: undefined | (() => void),
  holdNextAck = false,
  releaseAck: undefined | (() => void),
  failSend = false;
const listeners = new Set<(event: ServerEvent) => void>();
const calls: ClientEvent[] = [];
const clone = <T,>(value: T): T => structuredClone(value);
const check = (scope: string) => {
  if (scope !== `fixture:${owner}`) throw Error('Dashboard account changed.');
};
const get = (scope: string, id: string) => {
  check(scope);
  const found = data[owner].find((row) => row.id === id && !row.archivedAt);
  if (!found) throw Error('404 Dashboard unavailable.');
  return found;
};
const emit = (event: ServerEvent) => {
  useAppStore.getState().handleServerEvent(event);
  for (const callback of listeners) callback(event);
};
const summary = (row: PersonalDashboard) => {
  const {
    id,
    title,
    kind,
    isDefault,
    sortOrder,
    archivedAt,
    updatedAt,
    configurationToken,
    refreshState,
  } = row;
  return clone({
    id,
    title,
    kind,
    isDefault,
    sortOrder,
    archivedAt,
    updatedAt,
    configurationToken,
    refreshState,
  });
};

Object.assign(window, {
  electron: {
    personalDashboardsCapabilities: async () => ({
      multiDashboard: true,
      interactiveChat: false,
      backgroundProcessing: false,
      schemaVersion: 1,
      structuredActions: false,
    }),
    personalDashboardsList: async (scope: string) => {
      check(scope);
      return {
        dashboards: data[owner]
          .filter((row) => !row.archivedAt)
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
          .map(summary),
        nextOffset: null,
      };
    },
    personalDashboardsRead: async (scope: string, id: string) => {
      const saved = clone(get(scope, id));
      if (holdId === id) {
        holdId = '';
        await new Promise<void>((resolve) => {
          releaseRead = resolve;
        });
      }
      return saved;
    },
    personalDashboardsCreate: async (scope: string, config: DashboardConfiguration) => {
      check(scope);
      const created = {
        ...board(crypto.randomUUID(), config.title, false, data[owner].length),
        ...config,
        configurationToken: crypto.randomUUID(),
      } as PersonalDashboard;
      data[owner].push(created);
      return clone(created);
    },
    personalDashboardsConfigure: async (
      scope: string,
      id: string,
      config: DashboardConfiguration,
    ) => {
      const found = get(scope, id);
      if (config.configurationToken !== found.configurationToken)
        throw Error('409 Settings changed');
      Object.assign(found, config, { configurationToken: crypto.randomUUID() });
      return clone(found);
    },
    personalDashboardsRefresh: async (scope: string, id: string) => {
      const found = get(scope, id);
      found.markdown += '\n\nRefreshed fixture';
      return clone(found);
    },
    personalDashboardsArchive: async (scope: string, id: string) => {
      const found = get(scope, id);
      if (found.isDefault) throw Error('Default cannot be archived');
      found.archivedAt = now;
      return { archived: true, id };
    },
    personalDashboardsInteraction: async (
      scope: string,
      id: string,
      token: string,
      create: boolean,
    ) => {
      const found = get(scope, id);
      if (found.configurationToken !== token) throw Error('409 Dashboard settings changed');
      if (create && !found.interactionConversationId)
        found.interactionConversationId = `conv-fixture-${++sequence}`;
      return clone({
        dashboardId: id,
        title: found.title,
        markdown: found.markdown,
        contentRevision: found.contentRevision ?? 0,
        updatedAt: found.updatedAt,
        maintainingAgentId: found.maintainingAgentId,
        lettaConnectionId: found.lettaConnectionId,
        executionConnectionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        interactionConversationId: found.interactionConversationId ?? null,
        configurationToken: found.configurationToken,
      });
    },
    personalDashboardsResetInteraction: async (
      scope: string,
      id: string,
      token: string,
      expected: string,
    ) => {
      const found = get(scope, id);
      if (found.configurationToken !== token || found.interactionConversationId !== expected)
        throw Error('409 Conversation changed');
      found.interactionConversationId = null;
      return { cleared: true, dashboardId: id };
    },
    listLettaConnections: async () => [
      { id: 'fixture-connection', name: 'Fixture', scope: 'organization', isActive: true },
    ],
    listLettaAgents: async () => [{ id: 'agent-fixture', name: 'Fixture agent' }],
    listLettaConversations: async () => [],
    onServerEvent: (callback: (event: ServerEvent) => void) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    openExternal: async () => undefined,
  },
  collectionFixture: {
    snapshot: () => ({
      heldRead: !!releaseRead,
      rows: clone(data[owner]),
      calls: clone(calls),
      active: useAppStore.getState().activeSessionId,
      prompt: useAppStore.getState().prompt,
    }),
    holdRead: (id: string) => {
      holdId = id;
    },
    releaseRead: () => {
      releaseRead?.();
      releaseRead = undefined;
    },
    holdAck: () => {
      holdNextAck = true;
    },
    releaseAck: () => {
      releaseAck?.();
      releaseAck = undefined;
    },
    failSend: () => {
      failSend = true;
    },
    stopWarning: (enabled: boolean) => {
      const id = data[owner].find(
        (row) => row.interactionConversationId,
      )?.interactionConversationId;
      if (!id) return;
      useAppStore.setState((state) => {
        const session = state.sessions[id];
        if (!session) return state;
        return {
          sessions: {
            ...state.sessions,
            [id]: {
              ...session,
              ephemeral: { ...session.ephemeral, stopState: enabled ? 'unverified' : undefined },
            },
          },
        };
      });
    },
    requestPermission: () => {
      const id = data[owner].find(
        (row) => row.interactionConversationId,
      )?.interactionConversationId;
      if (id)
        emit({
          type: 'permission.request',
          payload: {
            sessionId: id,
            toolUseId: 'tool-fixture',
            toolName: 'ReadFixtureRecord',
            input: { fixture: true },
          },
        });
    },
  },
});
useAppStore.setState({
  activeSessionId: 'conv-main',
  prompt: 'main chat unsent draft',
  composerDrafts: {},
  sessions: {},
  pendingStart: false,
  ipcSendEvent: (event) => {
    calls.push(clone(event));
    if (event.type === 'permission.response')
      queueMicrotask(() =>
        emit({
          type: 'session.status',
          payload: { sessionId: event.payload.sessionId, status: 'completed' },
        }),
      );
    if (event.type === 'session.history')
      queueMicrotask(() =>
        emit({
          type: 'session.history',
          payload: {
            sessionId: event.payload.sessionId,
            status: 'idle',
            messages: [],
            hasMore: false,
          },
        }),
      );
    if (event.type === 'session.continue') {
      const payload = event.payload;
      const accepted = () => {
        if (failSend) {
          failSend = false;
          emit({
            type: 'session.status',
            payload: {
              sessionId: payload.sessionId,
              status: 'error',
              error: 'Synthetic runtime rejection',
            },
          });
          return;
        }
        emit({
          type: 'stream.user_prompt',
          payload: { sessionId: payload.sessionId, prompt: payload.prompt },
        });
        emit({
          type: 'stream.message',
          payload: {
            sessionId: payload.sessionId,
            message: {
              type: 'assistant',
              uuid: `fixture-reply-${calls.length}`,
              content: '**Fixture answer**\n\n![blocked](https://tracking.test/chat)',
            },
          },
        });
        emit({
          type: 'stream.message',
          payload: {
            sessionId: payload.sessionId,
            message: {
              type: 'result',
              success: true,
              durationMs: 1,
              conversationId: payload.sessionId,
            },
          },
        });
      };
      if (holdNextAck) {
        holdNextAck = false;
        releaseAck = accepted;
      } else queueMicrotask(accepted);
    }
  },
});
function Fixture() {
  const [identity, setIdentity] = useState(owner);
  return (
    <div className='flex h-screen flex-col'>
      <button
        onClick={() => {
          owner = owner === 'one' ? 'two' : 'one';
          useAppStore.getState().resetOrganizationState();
          setIdentity(owner);
        }}
      >
        Switch fixture owner
      </button>
      <div className='min-h-0 flex-1'>
        <DashboardWorkspace
          key={identity}
          identityScope={`fixture:${identity}`}
          onClose={() => undefined}
        />
      </div>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);
