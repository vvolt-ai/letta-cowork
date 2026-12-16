import { useEffect, useRef, useState } from 'react';
import type {
  CodexWorkerConfiguration,
  CodexWorkerDiagnostic,
} from '../../../../shared/codex-worker';

export function CodexWorkerPanel() {
  const [configuration, setConfiguration] = useState<CodexWorkerConfiguration>();
  const [diagnostic, setDiagnostic] = useState<CodexWorkerDiagnostic>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(() =>
    typeof window !== 'undefined' && typeof window.electron?.getCodexWorker === 'function'
      ? ''
      : 'Restart the paired desktop runtime to load Codex setup.',
  );
  const generation = useRef(0);
  useEffect(() => {
    const current = ++generation.current;
    if (!window.electron?.getCodexWorker) return;
    window.electron
      .getCodexWorker()
      .then((value) => {
        if (generation.current === current) setConfiguration(value);
      })
      .catch(() => {
        if (generation.current === current)
          setNotice('Codex setup is unavailable. Sign in and reopen Settings.');
      });
    return () => {
      generation.current = current + 1;
    };
  }, []);
  const update = (key: keyof CodexWorkerConfiguration['settings'], value: string | boolean) => {
    setConfiguration((current) =>
      current
        ? {
            ...current,
            settings: {
              ...current.settings,
              [key]: value,
              ...(['executablePath', 'codexHome', 'voltaHome'].includes(key)
                ? { acknowledgeFullAccess: false }
                : {}),
            },
          }
        : current,
    );
    setNotice('');
    setDiagnostic(undefined);
  };
  const action = async (kind: 'save' | 'probe') => {
    if (!configuration || busy) return;
    const current = generation.current,
      snapshot = configuration;
    setBusy(true);
    setNotice('');
    setDiagnostic(undefined);
    try {
      if (kind === 'save') {
        const reply = await window.electron.saveCodexWorker(snapshot.scope, snapshot.settings);
        if (generation.current === current && reply.scope === snapshot.scope) {
          setConfiguration(reply);
          setNotice(
            'Saved for this account. Applies to new desktop SDK sessions; already-acquired sessions retain their snapshot until released.',
          );
        }
      } else {
        const reply = await window.electron.probeCodexWorker(snapshot.scope, {
          ...snapshot.settings,
          enabled: false,
        });
        if (generation.current === current) setDiagnostic(reply);
      }
    } catch (error) {
      if (generation.current === current)
        setNotice(
          error instanceof Error && error.message.includes('CODEX_AUTHORIZATION_CANCELLED')
            ? 'Canceled. This action made no configuration changes or model calls.'
            : 'Setup/check failed. Verify the paths and current account; reopen Settings after account changes.',
        );
    } finally {
      if (generation.current === current) setBusy(false);
    }
  };
  return (
    <section className='space-y-5 text-sm' aria-label='Codex worker setup'>
      <p className='text-muted'>
        Use an existing local Codex CLI login for delegated Handoff tasks. Configuration is scoped
        to this signed-in Cowork account, not every user of the desktop. Cowork does not import
        tokens or change its isolated home directory.
      </p>
      <div className='rounded-lg border border-[var(--color-border)] p-4 text-ink-700'>
        <strong>Full-access worker warning</strong>
        <p className='mt-1'>
          The pinned Letta adapter requests full device access without Codex approval prompts.
          Cowork&apos;s approvals do not cover each Codex command. The selected Codex profile may
          also load its own MCP connections, plugins, skills and existing Codex history. Review that
          profile before enabling delegation. Account-scoped configuration is not an
          operating-system sandbox.
        </p>
      </div>
      {configuration ? (
        <fieldset disabled={busy} className='space-y-4'>
          {(['executablePath', 'codexHome', 'voltaHome'] as const).map((key) => (
            <label key={key} className='block space-y-1'>
              <span className='font-medium text-ink-800'>
                {key === 'executablePath'
                  ? 'Codex executable (absolute path)'
                  : key === 'codexHome'
                    ? 'Authorized Codex profile directory (normally ~/.codex)'
                    : 'Volta home (optional, normally ~/.volta)'}
              </span>
              <input
                value={configuration.settings[key]}
                onChange={(event) => update(key, event.target.value)}
                spellCheck={false}
                autoComplete='off'
                className='w-full rounded-lg border border-[var(--color-border)] bg-transparent px-3 py-2 font-mono text-xs'
              />
            </label>
          ))}
          <p className='text-xs text-muted'>
            Use directories, not auth.json contents. No tokens, keys or passwords belong here. Volta
            home is set only for the Codex child; Cowork and its other tools keep their existing
            environment.
          </p>
          <label className='flex items-start gap-2'>
            <input
              type='checkbox'
              checked={configuration.settings.acknowledgeFullAccess}
              onChange={(event) => update('acknowledgeFullAccess', event.target.checked)}
            />
            <span>
              I authorize this account&apos;s Codex workers to use the selected local profile and
              understand the full-access limitation.
            </span>
          </label>
          <label className='flex items-center gap-2'>
            <input
              type='checkbox'
              checked={configuration.settings.enabled}
              onChange={(event) => update('enabled', event.target.checked)}
            />
            <span>Enable Codex delegation for this account</span>
          </label>
          <div className='flex flex-wrap gap-2'>
            <button
              type='button'
              onClick={() => void action('probe')}
              className='rounded-lg border px-3 py-2'
            >
              Check version and login
            </button>
            <button
              type='button'
              onClick={() => void action('save')}
              disabled={
                configuration.settings.enabled && !configuration.settings.acknowledgeFullAccess
              }
              className='rounded-lg border px-3 py-2 disabled:opacity-40'
            >
              Save configuration
            </button>
          </div>
        </fieldset>
      ) : null}
      {busy ? <p role='status'>Checking/saving Codex configuration…</p> : null}
      {diagnostic ? (
        <p role='status'>
          {diagnostic.available ? `Codex ${diagnostic.version}: ` : 'Codex check failed. '}
          {diagnostic.authenticated
            ? `Logged in (${diagnostic.method}). No model task was started.`
            : diagnostic.code === 'CODEX_NOT_AUTHENTICATED'
              ? 'Codex reports no login for this profile. Sign in through Codex yourself.'
              : 'The check failed; this does not prove you are signed out. Verify the executable/profile/Volta paths and local credential-store access.'}
        </p>
      ) : null}
      {notice ? (
        <p role='status' className='text-muted'>
          {notice}
        </p>
      ) : null}
      <p className='text-xs text-muted'>
        Disabling affects new desktop SDK sessions, not existing sessions or their work. Stop/close
        those separately if required. Parent Letta/Vera credentials and automatic parent MCP
        configuration are not forwarded to Codex.
      </p>
    </section>
  );
}
