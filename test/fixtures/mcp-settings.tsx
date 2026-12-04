import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { McpServerFormDialog } from '../../src/ui/features/settings/components/McpSettings/McpServerFormDialog';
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
  mode: 'ok',
  resolve: undefined as undefined | (() => void),
  open: (_edit: boolean) => {},
};
Object.assign(window, { mcpFixture: fixture });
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
