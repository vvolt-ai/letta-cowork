import { useCallback, useEffect, useRef, useState } from 'react';
import type { DesktopUpdateState } from '../../../electron/services/desktop-updates/update-types';
function useDesktopUpdates() {
  const [state, setState] = useState<DesktopUpdateState | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const alive = useRef(false),
    revision = useRef(-1);
  const accept = useCallback((next: DesktopUpdateState) => {
    if (alive.current && next.revision >= revision.current) {
      revision.current = next.revision;
      setState(next);
    }
  }, []);
  useEffect(() => {
    alive.current = true;
    const api = window.electron;
    if (!api?.getDesktopUpdateState || !api.onDesktopUpdateState) {
      setError('Restart Cowork to load the update checker.');
      return () => {
        alive.current = false;
      };
    }
    const off = api.onDesktopUpdateState(accept);
    void api
      .getDesktopUpdateState()
      .then(accept)
      .then(() => api.checkDesktopUpdates(false))
      .then(accept)
      .catch(() => {
        if (alive.current) setError('Could not load app update status.');
      });
    return () => {
      alive.current = false;
      off();
    };
  }, [accept]);
  const run = async (action: () => Promise<DesktopUpdateState | { opened: boolean }>) => {
    setBusy(true);
    setError(null);
    try {
      const value = await action();
      if ('revision' in value) accept(value);
    } catch (cause) {
      if (alive.current)
        setError(
          String(cause).includes('Finish active chats and local scheduled runs before installing.')
            ? 'Finish active chats and local scheduled runs before installing.'
            : 'Could not complete that update action. Check for updates again or use the browser download.',
        );
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  return {
    state,
    busy,
    error,
    check: () => run(() => window.electron.checkDesktopUpdates(true)),
    later: () =>
      state?.release && run(() => window.electron.dismissDesktopUpdate(state.release!.version)),
    download: () =>
      state?.release &&
      run(() =>
        window.electron.downloadDesktopUpdate(
          state.release!.version,
          state.backgroundDownload === 'ready'
            ? state.platform === 'win32'
              ? 'quit-and-install'
              : 'installer'
            : 'browser',
        ),
      ),
    browserDownload: () =>
      state?.release &&
      run(() => window.electron.downloadDesktopUpdate(state.release!.version, 'browser')),
  };
}
function installerAction(state: DesktopUpdateState) {
  if (state.backgroundDownload === 'downloading') return 'Downloading update…';
  if (state.backgroundDownload === 'ready' && state.platform === 'win32') return 'Quit and install';
  if (state.backgroundDownload === 'ready')
    return state.platform === 'linux' ? 'Show downloaded archive' : 'Open installer';
  return state.backgroundDownload === 'failed' ? 'Download in browser' : 'Download update';
}
function installerDetails(state: DesktopUpdateState) {
  if (state.backgroundDownload === 'downloading')
    return 'Cowork is downloading and verifying the installer in the background.';
  if (state.backgroundDownload === 'ready' && state.platform === 'win32')
    return 'Save your work before installing. Cowork will quit after the setup wizard opens, not restart automatically.';
  if (state.backgroundDownload === 'ready')
    return 'Installer downloaded and verified. Open it when convenient; Cowork won’t restart automatically.';
  if (state.backgroundDownload === 'failed')
    return 'Cowork couldn’t stage a verified installer. You can use the browser download instead.';
  return 'Download in your browser and install when convenient. Cowork won’t restart automatically.';
}
export function AppUpdateNotice() {
  const { state, busy, error, later, download } = useDesktopUpdates();
  if (state?.status !== 'available' || !state.showPrompt || !state.release) return null;
  return (
    <aside
      role='status'
      aria-live='polite'
      className='fixed top-20 right-5 z-30 w-[360px] max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-ink-900 shadow-elevated'
    >
      <p className='text-sm font-semibold'>New version available</p>
      <p className='mt-1 text-xs text-muted'>
        Vera Cowork {state.release.version} is available. You are using {state.currentVersion}.
      </p>
      {state.release.notes && (
        <p className='mt-2 max-h-24 overflow-y-auto whitespace-pre-wrap text-xs text-ink-700'>
          {state.release.notes}
        </p>
      )}
      <p className='mt-2 text-[11px] text-muted'>{installerDetails(state)}</p>
      {error && (
        <p role='alert' className='mt-2 text-xs text-red-600'>
          {error}
        </p>
      )}
      <div className='mt-3 flex justify-end gap-2'>
        <button
          type='button'
          disabled={busy}
          onClick={() => void later()}
          className='rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-xs disabled:opacity-50'
        >
          Later
        </button>
        <button
          type='button'
          disabled={busy || state.backgroundDownload === 'downloading'}
          onClick={() => void download()}
          className='rounded-lg bg-[var(--color-accent)] px-3 py-1.5 text-xs text-white disabled:opacity-50'
        >
          {busy ? 'Checking…' : installerAction(state)}
        </button>
      </div>
    </aside>
  );
}
export function AppUpdatesPanel() {
  const { state, busy, error, check, download, browserDownload, later } = useDesktopUpdates();
  const status = state?.status ?? 'idle';
  const title: Record<string, string> = {
    idle: 'Check for a newer version',
    checking: 'Checking for updates…',
    available: `Vera Cowork ${state?.release?.version ?? ''} is available`,
    'up-to-date': 'You are up to date',
    unconfigured: 'Release feed not configured',
    unsupported: 'No compatible update available',
    error: 'Update check unavailable',
    'signed-out': 'Sign in to Vera to check updates',
  };
  return (
    <section className='space-y-5 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6'>
      <div>
        <h2 className='text-lg font-semibold'>App updates</h2>
        <p className='mt-1 text-sm text-muted'>
          Current version: {state?.currentVersion ?? 'Loading…'}
          {state ? ` · ${state.platform} / ${state.arch}` : ''}
        </p>
      </div>
      <div role='status' aria-live='polite'>
        <h3 className='font-medium'>{title[status]}</h3>
        {state?.message && <p className='mt-1 text-sm text-muted'>{state.message}</p>}
        {state?.lastCheckedAt && (
          <p className='mt-1 text-xs text-muted'>
            Last checked {new Date(state.lastCheckedAt).toLocaleString()}
          </p>
        )}
      </div>
      {state?.release && (
        <div className='space-y-2'>
          <p className='whitespace-pre-wrap text-sm text-ink-700'>{state.release.notes}</p>
          <p className='text-xs text-muted'>
            Installer: {state.release.format}
            {state.release.minimumOsVersion
              ? ` · Requires OS ${state.release.minimumOsVersion}+`
              : ''}
          </p>
          {state.release.sha256 && (
            <details className='text-xs text-muted'>
              <summary className='cursor-pointer'>Installer SHA-256</summary>
              <code className='mt-1 block break-all select-all'>{state.release.sha256}</code>
              <p className='mt-1'>
                Provided by Vera. Cowork verifies background downloads against this checksum.
              </p>
            </details>
          )}
        </div>
      )}
      {state?.downloadOpened && (
        <p className='text-sm text-green-700'>
          Download opened in your browser. Save your work before installing the new version.
        </p>
      )}
      {state?.status === 'available' && (
        <p className='text-sm text-muted'>{installerDetails(state)}</p>
      )}
      {state?.installerOpened && (
        <p className='text-sm text-green-700'>
          {state.platform === 'linux'
            ? 'Downloaded archive shown in your file manager.'
            : 'Installer opened. Save your work before installing.'}
        </p>
      )}
      {error && (
        <p role='alert' className='text-sm text-red-600'>
          {error}
        </p>
      )}
      <div className='flex flex-wrap gap-2'>
        <button
          type='button'
          disabled={busy || status === 'checking'}
          onClick={() => void check()}
          className='rounded-lg border border-[var(--color-border)] px-4 py-2 text-sm disabled:opacity-50'
        >
          {busy || status === 'checking' ? 'Checking…' : 'Check for updates'}
        </button>
        {state?.status === 'available' && (
          <>
            <button
              type='button'
              disabled={busy || state.backgroundDownload === 'downloading'}
              onClick={() => void download()}
              className='rounded-lg bg-[var(--color-accent)] px-4 py-2 text-sm text-white disabled:opacity-50'
            >
              {installerAction(state)}
            </button>
            {state.backgroundDownload === 'ready' && state.platform === 'win32' && (
              <button
                type='button'
                disabled={busy}
                onClick={() => void browserDownload()}
                className='rounded-lg border border-[var(--color-border)] px-4 py-2 text-sm disabled:opacity-50'
              >
                Download in browser
              </button>
            )}
            <button
              type='button'
              disabled={busy}
              onClick={() => void later()}
              className='rounded-lg border border-[var(--color-border)] px-4 py-2 text-sm disabled:opacity-50'
            >
              Remind me tomorrow
            </button>
          </>
        )}
      </div>
      <p className='text-xs text-muted'>
        Packaged apps check after sign-in and every hour. Later snoozes this version for 24 hours.
        Development builds check only when requested. Cowork won’t restart automatically.
      </p>
    </section>
  );
}
