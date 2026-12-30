import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { McpServerFormDialog } from '../../src/ui/features/settings/components/McpSettings/McpServerFormDialog';
import { LocalMcpSettings } from '../../src/ui/features/settings/components/McpSettings/LocalMcpSettings';
import type { LocalMcpConfig, LocalMcpServer } from '../../src/shared/local-mcp';
import type { McpServer } from '../../src/ui/features/settings/components/McpSettings/types';
import '../../src/ui/index.css';

const server = {
  id: 'fixture-server',
  name: 'Existing MCP',
  slug: 'fixture',
  url: 'https://example.invalid/mcp',
  description: 'Existing description',
  transport: 'http',
  authMode: 'static',
  authHeaderName: 'Authorization',
  hasAuth: true,
  ownerUserId: 'fixture-user',
  enabled: false,
  customHeaders: { Authorization: 'MASKED_MUST_NOT_HYDRATE' },
} as McpServer;
const fixture = {
  payloads: [] as unknown[],
  localSaves: [] as LocalMcpServer[],
  localRemovals: [] as string[],
  confirmLocalRemoval: false,
  mode: 'ok',
  resolve: undefined as undefined | (() => void),
  open: (_edit: boolean) => {},
};
let local: LocalMcpConfig = { revision: 'fixture-0', servers: [] };
Object.assign(window, { mcpFixture: fixture, electron: {
  getLocalMcp: async () => local,
  saveLocalMcp: async (revision: string, next: LocalMcpServer) => {
    if (revision !== local.revision) throw Error('Fixture stale revision');
    fixture.localSaves.push(next);
    local = { revision: `fixture-${fixture.localSaves.length}`, servers: [next] };
    return local;
  },
  removeLocalMcp: async (revision: string, name: string) => {
    if (revision !== local.revision) throw Error('Fixture stale revision');
    fixture.localRemovals.push(name);
    if (!fixture.confirmLocalRemoval) return local;
    local = { revision: 'fixture-removed', servers: local.servers.filter(server => server.name !== name) };
    return local;
  },
} });
function App() {
  const [open, setOpen] = useState(false),
    [editing, setEditing] = useState<McpServer | null>(null);
  function show(edit: boolean) {
    setEditing(edit ? server : null);
    setOpen(true);
  }
  useEffect(() => {
    fixture.open = show;
  }, []);
  return (
    <main className='min-h-screen bg-[var(--color-surface)] p-8 text-ink-900'>
      <h1>MCP fixture — no live API calls</h1>
      <button onClick={() => show(false)}>New MCP</button>
      <button onClick={() => show(true)}>Edit fixture</button>
      <LocalMcpSettings />
      <McpServerFormDialog
        open={open}
        editing={editing}
        onClose={() => setOpen(false)}
        onSubmit={async (payload) => {
          fixture.payloads.push(payload);
          if (fixture.mode === 'pending')
            await new Promise<void>((resolve) => {
              fixture.resolve = resolve;
            });
          if (fixture.mode === 'throw') throw Error('PRIVATE_TRANSPORT_BODY');
          return fixture.mode === 'fail'
            ? { ok: false, error: 'Fixture save failed' }
            : { ok: true };
        }}
      />
    </main>
  );
}
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
