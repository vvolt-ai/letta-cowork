import { useEffect, useRef, useState } from 'react';
import type { ChatComputerCatalog } from '../../../../../shared/chat-computers';

export function ComputerPicker({ connectionId, deviceId, disabled, select }: {
  connectionId?: string;
  deviceId: string | null;
  disabled: boolean;
  select(deviceId: string | null): void;
}) {
  const [open, setOpen] = useState(false);
  const [catalog, setCatalog] = useState<ChatComputerCatalog>();
  const [error, setError] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open || disabled) return;
    let current = true;
    setError(false);
    setCatalog(undefined);
    void window.electron.listLettaComputers(connectionId).then(result => {
      if (current) setCatalog(result);
    }, () => { if (current) setError(true); });
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => { current = false; document.removeEventListener('pointerdown', dismiss); };
  }, [connectionId, disabled, open]);
  const computers = catalog?.supported ? catalog.computers : [];
  const label = deviceId ? computers.find(computer => computer.deviceId === deviceId)?.name ?? 'Registered computer' : 'This computer';
  const choose = (id: string | null) => { select(id); setOpen(false); trigger.current?.focus(); };
  return <div ref={root} className="relative min-w-0" onKeyDown={event => {
    if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
  }}>
    <button ref={trigger} type="button" className="flex h-8 max-w-[min(9rem,100%)] items-center gap-1 rounded-lg px-1.5 text-xs text-ink-700 hover:bg-[var(--color-surface-hover)] disabled:opacity-60"
      disabled={disabled} aria-expanded={open && !disabled} aria-label={`Execution computer: ${label}`} title={label}
      onClick={() => setOpen(value => !value)}>
      <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v4m-4 0h8"/></svg>
      <span className="truncate">{label}</span>
    </button>
    {open && !disabled && <div role="group" aria-label="Execution computer" className="absolute bottom-full left-0 z-[80] mb-2 max-h-[min(22rem,65vh)] w-64 overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-xs text-ink-800 shadow-2xl">
      <p className="px-2 pb-1 font-semibold">Run the next turn on</p>
      <button type="button" aria-pressed={deviceId === null} className="w-full rounded-lg px-2 py-1.5 text-left hover:bg-[var(--color-surface-hover)]" onClick={() => choose(null)}>This computer{deviceId === null ? ' · Selected' : ''}</button>
      {!catalog && !error && <p role="status" className="px-2 py-1.5">Finding registered computers…</p>}
      {error && <p role="status" className="px-2 py-1.5">Could not list computers. Reopen to retry.</p>}
      {catalog?.supported === false && <p className="px-2 py-1.5">{catalog.reason}</p>}
      {catalog?.supported && computers.length === 0 && <p className="px-2 py-1.5">No registered computers found.</p>}
      {computers.map(computer => <button key={computer.deviceId} type="button" disabled={computer.status !== 'online'} aria-pressed={computer.deviceId === deviceId}
        className="block w-full break-words rounded-lg px-2 py-1.5 text-left hover:bg-[var(--color-surface-hover)] disabled:opacity-60" onClick={() => choose(computer.deviceId)}>
        {computer.name}{computers.some(other => other.name === computer.name && other.deviceId !== computer.deviceId) ? ` (${computer.deviceId.slice(-8)})` : ''}{computer.status === 'offline' ? ' · Offline' : ''}{computer.deviceId === deviceId ? ' · Selected' : ''}
      </button>)}
      {catalog?.supported && catalog.truncated && <p className="px-2 py-1.5">Only the first registered computers are shown.</p>}
      <p className="px-2 pt-1 text-muted">Chat history stays here. Files and tools stay on the selected computer.</p>
    </div>}
  </div>;
}
