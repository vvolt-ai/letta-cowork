import { useEffect, useState } from 'react';
import type { LocalMcpConfig, LocalMcpServer } from '@/shared/local-mcp';
import { parseLocalMcpArgs, parseLocalMcpImport } from './localMcpForm';

const example = '{"mcpServers":{"desktop-commander":{"command":"npx","args":["-y","@wonderwhy-er/desktop-commander@latest"]}}}';
const button = 'rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm disabled:opacity-50';
const field = 'mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2 font-mono text-sm';

export function LocalMcpSettings() {
  const api = window.electron;
  const [config, setConfig] = useState<LocalMcpConfig>();
  const [open, setOpen] = useState(false);
  const [paste, setPaste] = useState('');
  const [draft, setDraft] = useState<LocalMcpServer>();
  const [args, setArgs] = useState('[]');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!api?.getLocalMcp) return;
    let live = true;
    void api.getLocalMcp().then(value => { if (live) setConfig(value); }, () => {
      if (live) setError('Local MCP settings are unavailable for this Cowork account.');
    });
    return () => { live = false; };
  }, [api]);
  if (!api?.getLocalMcp) return null;

  const edit = (server: LocalMcpServer) => {
    setError(''); setDraft(server); setArgs(JSON.stringify(server.args)); setOpen(true);
  };
  const close = () => { setOpen(false); setDraft(undefined); setPaste(''); setError(''); };
  async function save(server: LocalMcpServer, closeEditor: boolean) {
    if (!config || !api || busy) return;
    setBusy(true); setError('');
    try {
      const updated = await api.saveLocalMcp(config.revision, server);
      setConfig(updated);
      if (updated.revision !== config.revision && closeEditor) close();
    } catch {
      setError('Could not save Local MCP settings. Reopen this page to refresh the configuration before trying again.');
    } finally { setBusy(false); }
  }
  async function remove(server: LocalMcpServer) {
    if (!config || !api?.removeLocalMcp || busy || open) return;
    setBusy(true); setError('');
    try {
      setConfig(await api.removeLocalMcp(config.revision, server.name));
    } catch {
      setError('Could not remove the Local MCP server. Reopen this page to refresh the configuration before trying again.');
    } finally { setBusy(false); }
  }
  return <section aria-label="Local MCP" className="space-y-3 rounded-2xl border border-[var(--color-border)] p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="font-semibold text-ink-900">Local MCP</h2>
        <p className="mt-1 text-sm text-muted">Command-based servers for Cowork chats on this computer. Not shared with Vera or remote computers.</p></div>
      <button type="button" className={button} disabled={!config || busy || open} onClick={() => { setOpen(true); setError(''); }}>Add Local MCP</button>
    </div>
    {error && <p role="alert" className="text-sm text-error">{error}</p>}
    {config?.servers.map(server => <div key={server.name} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-2">
      <div className="min-w-0"><span className="font-medium">{server.name}</span> <span className="text-xs text-muted">{server.enabled ? 'Enabled' : 'Disabled'}</span></div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={busy || open} onClick={() => edit(server)}>Edit</button>
        <button type="button" className={button} disabled={busy || open} onClick={() => { void save({ ...server, enabled: !server.enabled }, false); }}>{server.enabled ? 'Disable' : 'Enable'}</button>
        <button type="button" className={`${button} text-error`} aria-label={`Remove ${server.name}`} disabled={busy || open || !api.removeLocalMcp} onClick={() => { void remove(server); }}>Remove</button>
      </div>
    </div>)}
    {open && <div className="space-y-3 rounded-xl bg-[var(--color-surface-secondary)] p-3">
      {!draft ? <>
        <label className="block text-sm">Paste one stdio MCP configuration<textarea value={paste} placeholder={example} maxLength={16384} onChange={event => setPaste(event.target.value)} className={field} rows={4} /></label>
        <button type="button" className={button} onClick={() => {
          try {
            const parsed = parseLocalMcpImport(paste);
            if (config?.servers.some(server => server.name === parsed.name)) throw Error('That name is already saved. Use Edit on the existing server.');
            edit(parsed);
          } catch (err) { setError(err instanceof Error ? err.message : 'Invalid Local MCP configuration.'); }
        }}>Review config</button>
      </> : <form className="space-y-3" onSubmit={event => {
        event.preventDefault();
        try {
          if (!draft.command.trim()) throw Error('An executable is required.');
          void save({ ...draft, args: parseLocalMcpArgs(JSON.parse(args)) }, true);
        }
        catch { setError('Enter an executable and a valid JSON array of string arguments.'); }
      }}>
        <h3 className="text-sm font-semibold">Review {draft.name}</h3>
        <label className="block text-sm">Executable<input value={draft.command} maxLength={1024} disabled={busy} onChange={event => setDraft({ ...draft, command: event.target.value })} className={field} /></label>
        <label className="block text-sm">Arguments (JSON array)<textarea value={args} maxLength={16384} disabled={busy} onChange={event => setArgs(event.target.value)} className={field} rows={3} /></label>
        <p className="text-xs text-muted">Saving does not launch the program. Do not enter credentials as arguments. Only enable programs you trust.</p>
        <button type="submit" className={button} disabled={busy}>Save Local MCP</button>
      </form>}
      <button type="button" className={button} disabled={busy} onClick={close}>Cancel</button>
    </div>}
  </section>;
}
