import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ChatBrowserState, ChatBrowserTarget } from '../../../../shared/chat-browser';

const button = 'rounded-md border border-[var(--color-border)] px-2 py-1.5 font-medium hover:bg-[var(--color-bg-100)] disabled:opacity-50';
const message = (error: unknown) => error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '') : 'The browser is unavailable.';
const glyphs = { plus: 'M12 5v14M5 12h14', close: 'm6 6 12 12M18 6 6 18', search: 'M21 21l-4.3-4.3M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z', page: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Zm0 0v6h6M8 13h8m-8 4h6', expand: 'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4', shrink: 'M4 8h4V4m12 4h-4V4M8 20v-4H4m12 4v-4h4', activity: 'M4 7h16M4 12h16M4 17h16M8 5v4m7 1v4m-5 1v4', reload: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6' };
function Icon({ name }: { name: keyof typeof glyphs }) {
  return <svg aria-hidden='true' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='1.55' strokeLinecap='round' strokeLinejoin='round'><path d={glyphs[name]} /></svg>;
}
const iconButton = 'grid size-7 shrink-0 place-items-center rounded-md text-neutral-700 hover:bg-neutral-200/65 disabled:opacity-40 dark:text-neutral-200 dark:hover:bg-neutral-700';

export function ChatBrowserPanel({ target, hidden, expanded, onExpand, onClose, onActivity, activityOpen }: {
  target: ChatBrowserTarget; hidden?: boolean; expanded?: boolean; activityOpen?: boolean;
  onExpand?: () => void; onClose?: () => void; onActivity?: () => void;
}) {
  const [address, setAddress] = useState('');
  const [page, setPage] = useState<ChatBrowserState>();
  const [busy, setBusy] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [navigationBusy, setNavigationBusy] = useState(false);
  const [error, setError] = useState('');
  const [startPage, setStartPage] = useState(true);
  const slot = useRef<HTMLDivElement>(null);
  const locationInput = useRef<HTMLInputElement>(null);
  const active = useRef<string | undefined>(undefined);
  const opening = useRef<ChatBrowserState | undefined>(undefined);
  const live = useRef(false);
  const pending = useRef(false);
  const id = page?.id;

  useEffect(() => {
    live.current = true;
    const unsubscribe = window.electron.onChatBrowserState?.(next => {
      if (active.current !== next.id) { if (pending.current) opening.current = next; return; }
      if (next.closed) { active.current = undefined; setPage(undefined); setError(next.error ?? ''); }
      else setPage(next);
    });
    return () => {
      live.current = false;
      unsubscribe?.();
      if (active.current) void window.electron.chatBrowserClose(active.current).catch(() => undefined);
      active.current = undefined;
    };
  }, []);

  useEffect(() => {
    const node = slot.current;
    if (!id || !node) return;
    let frame = 0;
    let last = '';
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = node.getBoundingClientRect();
        const dialog = document.querySelector('[role=dialog][aria-modal=true], dialog[open]');
        const visible = !hidden && !startPage && !dialog && !document.body.hasAttribute('data-right-panel-dragging') && rect.width > 0 && rect.height > 0;
        const bounds = visible ? { x: rect.left, y: rect.top, width: rect.width, height: rect.height } : null;
        const key = JSON.stringify(bounds);
        if (last === key) return;
        last = key;
        void window.electron.chatBrowserBounds(id, bounds).catch(failure => {
          if (active.current === id) setError(message(failure));
        });
      });
    };
    const observer = new ResizeObserver(update);
    observer.observe(node);
    const overlays = new MutationObserver(update);
    overlays.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-modal', 'open', 'data-right-panel-dragging'] });
    window.addEventListener('resize', update);
    update();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      overlays.disconnect();
      window.removeEventListener('resize', update);
      void window.electron.chatBrowserBounds(id, null).catch(() => undefined);
    };
  }, [id, hidden, startPage]);

  if (!window.electron.chatBrowserOpen) return null;

  const open = async (event: FormEvent) => {
    event.preventDefault();
    if (pending.current || !address.trim()) return;
    pending.current = true;
    opening.current = undefined;
    setBusy(true);
    setError('');
    try {
      const result = await window.electron.chatBrowserOpen!(target, address);
      if (!live.current) { void window.electron.chatBrowserClose(result.id).catch(() => undefined); return; }
      const latest = opening.current as ChatBrowserState | undefined;
      const next = latest?.id === result.id ? latest : result;
      active.current = next.closed ? undefined : next.id;
      setPage(next.closed ? undefined : next);
      if (!next.closed) setStartPage(false);
      if (next.closed) setError(next.error ?? 'This browser tab closed.');
    } catch (failure) {
      if (live.current) setError(message(failure));
    } finally {
      opening.current = undefined;
      pending.current = false;
      if (live.current) setBusy(false);
    }
  };

  const act = async (work: (id: string) => Promise<unknown>) => {
    const tabId = active.current;
    if (!tabId) return;
    try { setError(''); await work(tabId); }
    catch (failure) { if (live.current && active.current === tabId) setError(message(failure)); }
  };

  const toggleShare = async () => {
    if (!page || shareBusy) return;
    const next = !page.shared;
    if (next && !window.confirm('Share this tab with this chat? Visible site text may be included in the conversation. Actions that change the page require your approval.')) return;
    setShareBusy(true);
    try { await act(tabId => window.electron.chatBrowserShare(tabId, next)); }
    finally { if (live.current) setShareBusy(false); }
  };

  const setNavigation = async (allowed: boolean) => {
    const allow = window.electron.chatBrowserAllowNavigation;
    if (!allow || !page?.shared || navigationBusy) return;
    setNavigationBusy(true);
    try { await act(tabId => allow(tabId, allowed)); }
    finally { if (live.current) setNavigationBusy(false); }
  };

  const newTab = !page || startPage;
  const showNewTab = () => {
    setStartPage(true);
    setAddress('');
    setError('');
    requestAnimationFrame(() => locationInput.current?.focus());
  };

  return <section className='flex min-h-0 min-w-0 flex-1 flex-col bg-white text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100' aria-label='Browser'>
    <header className='flex h-12 shrink-0 items-center gap-1.5 border-b border-black/[.07] px-3 dark:border-white/10' data-browser-tab-strip>
      <div className='flex min-w-0 flex-1 items-center gap-1.5'>
        {page && <div className={`flex min-w-0 max-w-[240px] items-center rounded-lg px-1 ${!newTab ? 'bg-neutral-100 dark:bg-neutral-800' : 'text-neutral-500'}`}>
          <button type='button' className='flex h-8 min-w-0 items-center gap-2 px-2 text-left text-sm' aria-pressed={!newTab} onClick={() => setStartPage(false)}>
            <span className='shrink-0'><Icon name='page' /></span><span className='truncate'>{page.title || page.url}</span>
          </button>
          <button type='button' className={iconButton} title='Close tab' aria-label='Close tab' onClick={() => void act(tabId => window.electron.chatBrowserClose(tabId))}><Icon name='close' /></button>
        </div>}
        {newTab && <div className='flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg bg-neutral-100 px-2.5 text-sm dark:bg-neutral-800' data-browser-new-tab>
          <span className='shrink-0'><Icon name='plus' /></span><span className='min-w-0 flex-1 truncate'>New tab</span>
          {(page || onClose) && <button type='button' className={iconButton} aria-label='Close new tab' title='Close new tab' onClick={() => page ? setStartPage(false) : onClose?.()}><Icon name='close' /></button>}
        </div>}
        <button type='button' className={iconButton} title='New tab' aria-label='New tab' onClick={showNewTab}><Icon name='plus' /></button>
      </div>
      {onActivity && <button type='button' className={iconButton} aria-label='Activity and permissions' title='Activity and permissions' aria-pressed={activityOpen} onClick={onActivity}><Icon name='activity' /></button>}
      {onExpand && <button type='button' className={iconButton} aria-label={expanded ? 'Restore right panel width' : 'Expand right panel'} title={expanded ? 'Restore right panel width' : 'Expand right panel'} onClick={onExpand}><Icon name={expanded ? 'shrink' : 'expand'} /></button>}
      {onClose && <button type='button' className={iconButton} aria-label='Close right panel' title='Close right panel' onClick={onClose}><Icon name='close' /></button>}
    </header>
    {newTab ? <div className='flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pt-[clamp(3rem,23vh,15rem)]'>
      <form className='flex h-12 w-full max-w-[720px] shrink-0 items-center gap-2 self-center rounded-full border border-neutral-200 px-4 shadow-sm focus-within:border-neutral-400 dark:border-neutral-700' onSubmit={event => void open(event)}>
        <span className='shrink-0 text-neutral-500'><Icon name='search' /></span>
        <input ref={locationInput} aria-label='Website URL' placeholder='Enter a URL' className='min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-neutral-500' value={address} onChange={event => setAddress(event.target.value)} disabled={busy} />
        <button className={address.trim() || busy ? button + ' text-xs' : 'sr-only'} disabled={busy || !address.trim()}>{busy ? 'Opening…' : 'Open'}</button>
      </form>
      {error && <p role='alert' className='mx-auto mt-3 w-full max-w-[720px] break-words text-sm text-red-700 dark:text-red-300'>{error}</p>}
      <div className='mx-auto mt-9 w-full max-w-[720px]'>
        <p className='mb-3 text-sm font-medium text-neutral-600 dark:text-neutral-300'>Open</p>
        <button type='button' onClick={() => locationInput.current?.focus()} className='flex h-[88px] w-28 flex-col justify-center gap-2 rounded-2xl bg-neutral-100 px-4 text-left text-sm hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700'><Icon name='page' />Page</button>
      </div>
    </div> : page && <>
      <div className='flex min-h-10 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-black/[.07] px-3 py-1 text-xs dark:border-white/10'>
        <button type='button' className={iconButton} title='Reload' aria-label='Reload' onClick={() => void act(tabId => window.electron.chatBrowserReload(tabId))} disabled={page.loading}><Icon name='reload' /></button>
        <span className='min-w-0 flex-1 truncate text-neutral-500 dark:text-neutral-400' title={page.url} role='status'>{page.loading ? 'Loading page…' : page.url}</span>
        <button type='button' className={button} onClick={() => void toggleShare()} disabled={shareBusy || (!page.shared && (page.loading || !!page.error))}>{page.shared ? 'Disconnect chat' : 'Give this chat access'}</button>
        {page.shared && window.electron.chatBrowserAllowNavigation && <label title='Skips approval for recognized read-only navigation in this tab. Other actions still ask.' className='flex shrink-0 items-center gap-1.5 py-1'>
          <input type='checkbox' checked={page.allowNavigation} disabled={navigationBusy || shareBusy} onChange={event => void setNavigation(event.target.checked)} />
          Always allow navigation
        </label>}
      </div>
      {(error || page.error) && <p role='alert' className='shrink-0 break-words px-3 py-2 text-xs text-red-700 dark:text-red-300'>{error || page.error}</p>}
    </>}
    {page && <div ref={slot} data-chat-browser-view hidden={newTab} className={newTab ? 'hidden' : 'min-h-0 flex-1 bg-white'} aria-label='Embedded website' />}
  </section>;
}
