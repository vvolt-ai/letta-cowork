import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';

import '../src/ui/index.css';
import { PersonalDashboardPanel } from '../src/ui/features/dashboard/PersonalDashboardPanel';

import type { PersonalDashboard, DashboardConfiguration } from '../src/shared/personal-dashboard';

const now = new Date().toISOString();
const fixtureParams = new URLSearchParams(location.search);
const connectionCount = Math.min(3, Math.max(0, Number(fixtureParams.get('connections') ?? '1')));
let owner = 'one';
const longContent = Array.from(
  { length: 25 },
  (_, i) =>
    `## Work ${i + 1}\n\nPending fixture work with an evidence link: [record](https://example.test/record).\n`,
).join('\n');
const data: Record<string, PersonalDashboard> = Object.fromEntries(
  ['one', 'two'].map((id) => [
    id,
    {
      id,
      title: `Workspace ${id}`,
      markdown: `# Private ${id}\n\n| Task | State |\n| --- | --- |\n| Fixture | Pending |\n\n![tracking](https://tracking.test/pixel)\n\n[Unsafe](javascript:alert%281%29)\n\n<script>window.fixtureAttack=true</script>\n\n${longContent}`,
      maintainingAgentId: 'agent-fixture',
      conversationId: null,
      lettaConnectionId: fixtureParams.get('savedConnection') ?? 'organization-default',
      maintenancePrompt: `Owner ${id} priorities`,
      enabled: true,
      refreshIntervalMinutes: 60,
      configurationToken: `config-${id}`,
      configurationUpdatedAt: now,
      createdAt: now,
      updatedAt: now,
      updatedByAgentId: 'agent-fixture',
      refreshState: {
        status: 'idle',
        runId: null,
        lastAttemptAt: now,
        lastSuccessAt: now,
        error: null,
      },
    },
  ]),
);
let hold = false,
  release: undefined | (() => void),
  conflict = false,
  reads = 0,
  refreshCalls = 0;
const targetQueries: Array<{ kind: string; search?: string; after?: string; agentId?: string }> =
  [];
const clone = (value: PersonalDashboard) => structuredClone(value);
const scope = (expected: string) => {
  if (expected !== `fixture:${owner}`) throw new Error('Dashboard account changed.');
  return data[owner];
};
Object.assign(window, {
  dashboardFixture: {
    holdNext: () => {
      hold = true;
    },
    release: () => {
      release?.();
      release = undefined;
    },
    conflict: () => {
      conflict = true;
    },
    append: () => {
      data[owner].markdown += '\n\nNew fixture outcome';
    },
    poll: () => document.dispatchEvent(new Event('visibilitychange')),
    reads: () => reads,
    refreshCalls: () => refreshCalls,
    targetQueries: () => targetQueries,
    current: () => clone(data[owner]),
  },
  electron: {
    personalDashboardRead: async (expected: string) => {
      reads++;
      const saved = clone(scope(expected));
      if (hold) {
        hold = false;
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      return saved;
    },
    personalDashboardConfigure: async (expected: string, config: DashboardConfiguration) => {
      const current = scope(expected);
      if (conflict) {
        conflict = false;
        throw Error('409 Settings changed elsewhere. Your edits were not applied.');
      }
      if (current.configurationToken !== config.configurationToken)
        throw Error('409 Settings changed.');
      Object.assign(current, config, { configurationToken: `updated-${Date.now()}` });
      return clone(current);
    },
    personalDashboardRefresh: async (expected: string) => {
      refreshCalls++;
      const current = scope(expected);
      current.markdown += '\n\nManual refresh outcome';
      return clone(current);
    },
    listLettaConnections: async () => [
      ...Array.from({ length: connectionCount }, (_, index) => ({
        id: index ? `fixture-connection-${index + 1}` : 'fixture-connection',
        name: `Fixture connection ${index + 1}`,
        scope: 'organization',
        isActive: true,
      })),
      { id: 'fixture-inactive', name: 'Inactive fixture', scope: 'organization', isActive: false },
      { id: 'fixture-personal', name: 'Personal fixture', scope: 'personal', isActive: true },
    ],
    listLettaAgents: async (search = '') => {
      targetQueries.push({ kind: 'agents', search });
      return search
        ? [{ id: 'agent-search-result', name: `Found ${search}` }]
        : [
            { id: 'agent-fixture', name: 'Fixture maintainer' },
            { id: 'agent-page-two', name: 'Second page maintainer' },
          ];
    },
    listLettaConversations: async (agentId: string) => {
      targetQueries.push({ kind: 'conversations', agentId });
      return [{ id: 'conv-fixture', agentId, summary: 'Existing dashboard chat', archived: false }];
    },
  },
});

export function Fixture() {
  const [identity, setIdentity] = useState(owner);
  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <button
        onClick={() => {
          owner = owner === 'one' ? 'two' : 'one';
          setIdentity(owner);
        }}
      >
        Switch fixture owner
      </button>
      <div style={{ flex: 1, minHeight: 0 }}>
        <PersonalDashboardPanel key={identity} identityScope={`fixture:${identity}`} />
      </div>
    </div>
  );
}
const root = document.getElementById('root');
if (!root) throw Error('Fixture root missing');
createRoot(root).render(<Fixture />);
