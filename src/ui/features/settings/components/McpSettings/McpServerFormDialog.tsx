import * as Dialog from '@radix-ui/react-dialog';
import {
  cloneElement,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
} from 'react';

import { buildMcpPayload, createMcpDraft, parsePastedMcpConfig, type McpDraft } from './mcpForm';

import type { CreateMcpServerInput, McpServer, UpdateMcpServerInput } from './types';

interface Props {
  open: boolean;
  editing: McpServer | null;
  onClose: () => void;
  onSubmit: (
    data: CreateMcpServerInput | UpdateMcpServerInput,
  ) => Promise<{ ok: boolean; error?: string }>;
}
const inputClass =
  'mt-1.5 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-000)] px-3 py-2.5 text-sm outline-none focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[var(--color-accent)]/10';
const buttonClass =
  'rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 text-sm font-medium text-ink-700 hover:bg-[var(--color-surface-secondary)] disabled:opacity-50';
type TextKey = Exclude<keyof McpDraft, 'shareOrgWide' | 'enabled'>;

/** Normal MCP fields follow cowork-web. Secrets are write-only; public access is separate. */
export function McpServerFormDialog(props: Props) {
  return props.open ? <McpServerEditor key={props.editing?.id ?? 'new'} {...props} /> : null;
}

function McpServerEditor({ open, editing, onClose, onSubmit }: Props) {
  const [draft, setDraft] = useState(() => createMcpDraft(editing));
  const [errors, setErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [parsed, setParsed] = useState(false);
  const active = useRef(false),
    busy = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  function update(patch: Partial<McpDraft>) {
    setDraft((previous) => ({ ...previous, ...patch }));
    setErrors([]);
    setParsed(false);
  }
  function parse() {
    try {
      if (!draft.pastedConfig.trim()) throw Error('Paste an MCP JSON config first.');
      update(parsePastedMcpConfig(draft.pastedConfig));
      setParsed(true);
    } catch (error) {
      setErrors([error instanceof Error ? error.message : 'Invalid MCP JSON config.']);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy.current) return;
    const result = buildMcpPayload(draft);
    setErrors(result.errors);
    if (!result.payload) return;
    busy.current = true;
    setSubmitting(true);
    try {
      const saved = await onSubmit(result.payload);
      if (!active.current) return;
      if (saved.ok) {
        setDraft(createMcpDraft());
        onClose();
      } else setErrors([saved.error ?? 'Failed to save MCP server.']);
    } catch {
      // Never reflect raw transport bodies containing credentials or replay an uncertain save.
      if (active.current)
        setErrors(['Unable to confirm the save. Refresh the server list before retrying.']);
    } finally {
      if (active.current) {
        busy.current = false;
        setSubmitting(false);
      }
    }
  }
  const text = (
    key: TextKey,
    label: string,
    maxLength?: number,
    type = 'text',
    placeholder?: string,
  ) => (
    <Field label={label}>
      <input
        type={type}
        className={inputClass}
        value={draft[key]}
        onChange={(event) => update({ [key]: event.target.value })}
        maxLength={maxLength}
        placeholder={placeholder}
        autoComplete={type === 'password' ? 'new-password' : 'off'}
        required={key === 'name' || key === 'url'}
      />
    </Field>
  );
  const area = (
    key: TextKey,
    label: string,
    rows: number,
    hint?: string,
    placeholder?: string,
    maxLength?: number,
  ) => (
    <Field label={label} hint={hint}>
      <textarea
        className={`${inputClass} ${key === 'description' ? '' : 'font-mono'}`}
        value={draft[key]}
        onChange={(event) => update({ [key]: event.target.value })}
        rows={rows}
        placeholder={placeholder}
        maxLength={maxLength}
        spellCheck={false}
        autoComplete='off'
      />
    </Field>
  );
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!value && !busy.current) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className='fixed inset-0 z-[100] bg-ink-900/45 backdrop-blur-sm' />
        <Dialog.Content
          className='fixed inset-y-0 right-0 z-[101] flex w-full max-w-[680px] flex-col border-l border-[var(--color-border)] bg-[var(--color-surface)] shadow-2xl outline-none'
          onEscapeKeyDown={(event) => {
            if (busy.current) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (busy.current) event.preventDefault();
          }}
        >
          <div className='flex items-start justify-between gap-4 border-b border-[var(--color-border)] px-6 py-5'>
            <div>
              <Dialog.Title className='text-lg font-semibold text-ink-900'>
                {editing ? 'Edit MCP server' : 'Add MCP server'}
              </Dialog.Title>
              <Dialog.Description className='mt-1 text-sm text-muted'>
                {editing
                  ? 'Update the connector details. Existing secrets are kept if left blank.'
                  : 'Paste an MCP JSON config or enter server details manually.'}
              </Dialog.Description>
            </div>
            <button
              type='button'
              className={buttonClass}
              onClick={onClose}
              disabled={submitting}
              aria-label='Close MCP form'
            >
              ×
            </button>
          </div>
          <form onSubmit={submit} noValidate className='flex min-h-0 flex-1 flex-col'>
            <div className='min-h-0 flex-1 overflow-y-auto px-6 py-5'>
              <fieldset disabled={submitting} className='min-w-0 space-y-4 border-0 p-0'>
                {errors.length > 0 && (
                  <div
                    role='alert'
                    className='rounded-xl border border-error/30 bg-[var(--color-error-light)] p-3 text-sm text-error'
                  >
                    <strong>Fix these MCP server details</strong>
                    <ul className='mt-1 list-inside list-disc'>
                      {errors.map((error) => (
                        <li key={error}>{error}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {area(
                  'pastedConfig',
                  'Paste MCP JSON config',
                  5,
                  undefined,
                  '{"mcpServers":{"sales":{"url":"https://example.com/mcp","headers":{"Authorization":"Bearer ..."}}}}',
                )}
                <button type='button' className={buttonClass} onClick={parse}>
                  Parse pasted config
                </button>
                {parsed && (
                  <p role='status' className='text-sm text-muted'>
                    MCP config parsed. Review the fields, then save.
                  </p>
                )}
                {text('name', 'Name', 120, 'text', 'Sales MCP')}
                {area(
                  'description',
                  'Agent description',
                  3,
                  undefined,
                  'Search customers, quotes, opportunities, and orders.',
                  1000,
                )}
                <div className='grid gap-4 sm:grid-cols-2'>
                  <Field label='Transport'>
                    <select
                      className={inputClass}
                      value={draft.transport}
                      onChange={(event) =>
                        update({ transport: event.target.value as McpDraft['transport'] })
                      }
                    >
                      <option value='http'>HTTP / Streamable HTTP</option>
                      <option value='sse'>SSE</option>
                    </select>
                  </Field>
                  {text('url', 'URL', 512, 'url', 'https://example.com/mcp')}
                </div>
                <Field label='Authentication'>
                  <select
                    className={inputClass}
                    value={draft.authMode}
                    onChange={(event) =>
                      update({ authMode: event.target.value as McpDraft['authMode'] })
                    }
                  >
                    <option value='none'>None</option>
                    <option value='static'>Static token / headers</option>
                    <option value='oauth'>OAuth / OpenID Connect</option>
                  </select>
                </Field>
                {draft.authMode === 'static' && (
                  <div className='grid gap-4 sm:grid-cols-2'>
                    {text('authHeaderName', 'Auth header name', 64, 'text', 'Authorization')}
                    {text(
                      'authToken',
                      'Auth token',
                      4096,
                      'password',
                      editing ? 'Leave blank to keep existing token' : 'Bearer ...',
                    )}
                  </div>
                )}
                {draft.authMode === 'oauth' && (
                  <section className='space-y-4 rounded-xl border border-[var(--color-border)] p-4'>
                    <p className='text-sm text-muted'>
                      Vera discovers the OAuth/OpenID authorization server. After saving, use
                      Connect in web MCP Settings to complete browser authorization.
                    </p>
                    {text(
                      'oauthScopes',
                      'Scopes override',
                      undefined,
                      'text',
                      'Optional: openid profile account:read',
                    )}
                    {text(
                      'oauthClientId',
                      'Pre-registered client ID',
                      2048,
                      'text',
                      'Optional when dynamic registration is supported',
                    )}
                    {text(
                      'oauthClientSecret',
                      'Client secret',
                      4096,
                      'password',
                      editing ? 'Leave blank to keep existing secret' : 'Optional',
                    )}
                  </section>
                )}
                {area(
                  'customHeaders',
                  'Custom headers JSON',
                  4,
                  editing
                    ? 'Leave blank to keep saved headers. Enter {} only to clear them.'
                    : 'JSON object with string values.',
                )}
                {area(
                  'env',
                  'Env JSON',
                  4,
                  editing
                    ? 'Leave blank to keep saved environment variables. Enter {} only to clear them.'
                    : 'Use uppercase environment names and string values.',
                )}
                <div className='flex flex-wrap gap-5 text-sm text-ink-700'>
                  <label className='flex items-center gap-2'>
                    <input
                      type='checkbox'
                      checked={draft.shareOrgWide}
                      onChange={(event) => update({ shareOrgWide: event.target.checked })}
                    />{' '}
                    Share with workspace
                  </label>
                  <label className='flex items-center gap-2'>
                    <input
                      type='checkbox'
                      checked={draft.enabled}
                      onChange={(event) => update({ enabled: event.target.checked })}
                    />{' '}
                    Enabled
                  </label>
                </div>
              </fieldset>
            </div>
            <div className='flex shrink-0 justify-end gap-2 border-t border-[var(--color-border)] px-6 py-4'>
              <button type='button' className={buttonClass} onClick={onClose} disabled={submitting}>
                Cancel
              </button>
              <button
                type='submit'
                disabled={submitting}
                className='rounded-xl bg-[var(--color-accent)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50'
              >
                {submitting ? 'Saving…' : editing ? 'Update MCP' : 'Save MCP'}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactElement<{ id?: string; 'aria-describedby'?: string }>;
}) {
  const id = useId();
  return (
    <div className='block'>
      <label htmlFor={id} className='text-sm font-medium text-ink-700'>
        {label}
      </label>
      {cloneElement(children, { id, 'aria-describedby': hint ? `${id}-hint` : undefined })}
      {hint && (
        <span id={`${id}-hint`} className='mt-1 block text-xs text-muted'>
          {hint}
        </span>
      )}
    </div>
  );
}
