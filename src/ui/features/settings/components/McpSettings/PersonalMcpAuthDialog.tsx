import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface PersonalAuthStatus {
  configured: boolean;
  active: boolean;
  canOverride: boolean;
  authHeaderName: string;
  contextId: string;
  targetUrl: string;
  reason?: string;
}
export interface PersonalAuthInput {
  contextId: string;
  authToken?: string;
  authHeaderName?: string;
}
export interface PersonalAuthDialogProps {
  serverName: string;
  request: (
    method: 'GET' | 'PUT' | 'DELETE',
    data?: PersonalAuthInput,
  ) => Promise<PersonalAuthStatus>;
  onClose: () => void;
}

/** Same write-only contract in desktop and web; no provider connections here. */
export function PersonalMcpAuthDialog({ serverName, request, onClose }: PersonalAuthDialogProps) {
  const [status, setStatus] = useState<PersonalAuthStatus>();
  const [token, setToken] = useState('');
  const [header, setHeader] = useState('Authorization');
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const live = useRef(false),
    lock = useRef(false),
    form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    live.current = true;
    let current = true;
    request('GET')
      .then((value) => {
        if (current) {
          setStatus(value);
          setHeader(value.authHeaderName);
        }
      })
      .catch(() => {
        if (current)
          setError(
            'Could not load personal settings. Close and reopen after checking your account and connection.',
          );
      });
    return () => {
      current = false;
      live.current = false;
    };
  }, [request]);
  function close() {
    if (lock.current || (token && !window.confirm('Discard the unsaved personal token?'))) return;
    setToken('');
    onClose();
  }
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    form.current?.focus();
    return () => previous?.focus();
  }, []);
  async function mutate(method: 'PUT' | 'DELETE') {
    if (lock.current || !status || uncertain) return;
    if (
      method === 'DELETE' &&
      !window.confirm(
        'Remove only your personal token and use the server authentication? Teammates are not affected.',
      )
    )
      return;
    lock.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const next = await request(
        method,
        method === 'PUT'
          ? { contextId: status.contextId, authToken: token, authHeaderName: header }
          : { contextId: status.contextId },
      );
      if (live.current) {
        setStatus(next);
        setToken('');
        setNotice(
          method === 'PUT'
            ? 'Personal token saved for your account only.'
            : 'Personal override removed. Server authentication will be used.',
        );
      }
    } catch {
      if (live.current) setUncertain(true);
      if (live.current)
        setError(
          'Request failed; edits are preserved. No automatic retry was made. Close and reopen to verify saved state before retrying.',
        );
    } finally {
      lock.current = false;
      if (live.current) setBusy(false);
    }
  }
  const buttonStyle = {
    padding: '8px 14px',
    border: '1px solid #aaa',
    borderRadius: 8,
    cursor: 'pointer',
    color: 'inherit',
    background: 'transparent',
  };
  const inputStyle = {
    width: '100%',
    boxSizing: 'border-box' as const,
    padding: 10,
    border: '1px solid #aaa',
    borderRadius: 8,
    color: 'inherit',
    background: 'transparent',
  };
  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: '#0006',
        display: 'flex',
        justifyContent: 'flex-end',
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <form
        ref={form}
        tabIndex={-1}
        role='dialog'
        aria-modal='true'
        aria-labelledby='personal-mcp-auth-title'
        style={{
          width: 'min(100%, 520px)',
          height: '100%',
          overflow: 'auto',
          boxSizing: 'border-box',
          padding: 24,
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
          color: 'var(--color-ink-900, #292524)',
          background: 'var(--color-surface, #fff)',
        }}
        onSubmit={(event) => {
          event.preventDefault();
          void mutate('PUT');
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            close();
          }
          if (event.key === 'Tab') {
            const items = [
              ...(form.current?.querySelectorAll<HTMLElement>(
                'button:not(:disabled), input:not(:disabled)',
              ) ?? []),
            ];
            if (!items.length) {
              event.preventDefault();
              return;
            }
            if (
              event.shiftKey &&
              (document.activeElement === items[0] || document.activeElement === form.current)
            ) {
              event.preventDefault();
              items[items.length - 1]?.focus();
            } else if (!event.shiftKey && document.activeElement === items[items.length - 1]) {
              event.preventDefault();
              items[0]?.focus();
            }
          }
        }}
      >
        <h2 id='personal-mcp-auth-title'>My credentials — {serverName}</h2>
        <p>
          Use a personal token for your account only. The shared team token and server configuration
          will not change.
        </p>
        {!status && !error && <p role='status'>Loading personal settings…</p>}
        {status && (
          <>
            <p style={{ overflowWrap: 'anywhere' }}>Target: {status.targetUrl}</p>
            <p>
              {status.active
                ? 'Your personal override is selected.'
                : status.configured
                  ? 'Your saved override needs attention.'
                  : 'Using server authentication.'}
            </p>
            {status.reason && <p role='alert'>{status.reason}</p>}
            {status.canOverride ? (
              <>
                <label>
                  Authentication header
                  <input style={inputStyle} readOnly value={header} disabled={busy} />
                </label>
                <label>
                  Personal token
                  <input
                    style={inputStyle}
                    type='password'
                    required
                    maxLength={16384}
                    autoComplete='new-password'
                    spellCheck={false}
                    value={token}
                    disabled={busy}
                    onChange={(event) => setToken(event.target.value)}
                    placeholder='Bearer … or your API key'
                  />
                </label>
                <p>
                  Saved tokens are never shown. Include “Bearer ” if required. Personal
                  authentication replaces shared headers/environment credentials; it does not
                  inherit them.
                </p>
              </>
            ) : (
              <p>
                Personal static tokens require an HTTPS connector. OAuth uses per-user Connect, and
                trusted Vera identities cannot be overridden.
              </p>
            )}
          </>
        )}
        {error && <p role='alert'>{error}</p>}
        {notice && <p role='status'>{notice}</p>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 'auto' }}>
          <button style={buttonStyle} type='button' disabled={busy} onClick={close}>
            Close
          </button>
          {status?.configured && (
            <button
              style={buttonStyle}
              type='button'
              disabled={busy || uncertain}
              onClick={() => void mutate('DELETE')}
            >
              Use shared credentials
            </button>
          )}
          {status?.canOverride && (
            <button style={buttonStyle} type='submit' disabled={busy || uncertain || !token.trim()}>
              {busy ? 'Saving…' : 'Save personal token'}
            </button>
          )}
        </div>
      </form>
    </div>,
    document.body,
  );
}
