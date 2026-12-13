import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { DashboardRequestGate } from './dashboard-state';
import { AgentDropdown } from '../chat/components/AgentDropdown';
import {
  ConversationDropdown,
  type ConversationOption,
} from '../chat/components/ConversationDropdown';
import { InnerPageLayout } from '../layout/components/InnerPageLayout';

import type { DashboardConfiguration, PersonalDashboard } from '../../../shared/personal-dashboard';

const STARTER =
  'Maintain my daily workspace using my configured responsibilities and authorized job results. Put decisions and time-sensitive priorities first. Show completed work, unresolved items, important updates and next actions with useful source links. Keep unresolved items until evidence resolves them. If a source is unavailable, retain its previous information and mark it stale. Write a complete, concise Markdown dashboard. Do not perform business actions or send messages as part of this refresh.';
const MarkdownRenderer = lazy(() => import('../../render/markdownRenderer'));
const EMPTY: DashboardConfiguration = {
  title: 'My workspace',
  maintainingAgentId: '',
  conversationId: null,
  lettaConnectionId: 'organization-default',
  maintenancePrompt: STARTER,
  enabled: true,
  refreshIntervalMinutes: 60,
  configurationToken: null,
};
const input =
  'w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 text-sm text-ink-900 outline-none focus:ring-2 focus:ring-[var(--color-accent)]';
const button =
  'rounded-xl border border-[var(--color-border)] px-3 py-2 text-xs font-semibold text-ink-800 hover:bg-[var(--color-surface-secondary)] disabled:opacity-50';

export interface DashboardEditorDraft {
  form: DashboardConfiguration;
  editing: boolean;
  scrollTop?: number;
}

function settings(row: PersonalDashboard | null): DashboardConfiguration {
  if (!row) return { ...EMPTY };
  const {
    title,
    maintainingAgentId,
    conversationId,
    lettaConnectionId,
    maintenancePrompt,
    enabled,
    refreshIntervalMinutes,
    configurationToken,
  } = row;
  return {
    kind: row.kind,
    sortOrder: row.sortOrder,
    title,
    maintainingAgentId,
    conversationId: conversationId ?? null,
    lettaConnectionId,
    maintenancePrompt,
    enabled,
    refreshIntervalMinutes,
    configurationToken,
  };
}

export function PersonalDashboardPanel({
  onClose,
  identityScope,
  dashboardId,
  initialConfiguration,
  editorDraft,
  onDraftChange,
  onDashboardChange,
  onSaved,
  onAskAgent,
}: {
  onClose?: () => void;
  identityScope: string;
  /** undefined = legacy default; null = create; UUID = exact collection board. */
  dashboardId?: string | null;
  initialConfiguration?: Partial<DashboardConfiguration>;
  editorDraft?: DashboardEditorDraft;
  onDraftChange?: (draft: DashboardEditorDraft) => void;
  onDashboardChange?: (dashboard: PersonalDashboard | null) => void;
  onSaved?: (dashboard: PersonalDashboard) => void;
  onAskAgent?: () => void;
}) {
  const [dashboard, setDashboard] = useState<PersonalDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(editorDraft?.editing ?? dashboardId === null);
  const [form, setForm] = useState<DashboardConfiguration>(
    () => editorDraft?.form ?? { ...EMPTY, ...initialConfiguration },
  );
  const [busy, setBusy] = useState(false);
  const [connections, setConnections] = useState<Array<{ id: string; name: string }>>([]);
  const [conversations, setConversations] = useState<ConversationOption[]>([]);
  const [conversationsLoading, setConversationsLoading] = useState(false);
  const [conversationsError, setConversationsError] = useState('');
  const gate = useRef(new DashboardRequestGate());
  const alive = useRef(true);
  const busyRef = useRef(false);
  const [clock, setClock] = useState(() => Date.now());
  const scrollContainer = useRef<HTMLDivElement>(null);
  const scrollTop = useRef(editorDraft?.scrollTop ?? 0);

  useEffect(() => {
    onDraftChange?.({ form, editing, scrollTop: scrollTop.current });
  }, [form, editing, onDraftChange]);
  useLayoutEffect(() => {
    if (!loading && scrollContainer.current) scrollContainer.current.scrollTop = scrollTop.current;
  }, [loading, dashboard?.id]);

  const load = useCallback(async () => {
    if (busyRef.current) return;
    const request = gate.current.next();
    try {
      if (dashboardId === null) {
        setLoading(false);
        return;
      }
      const data =
        dashboardId === undefined
          ? await window.electron.personalDashboardRead(identityScope)
          : await window.electron.personalDashboardsRead(identityScope, dashboardId);
      if (!alive.current || !gate.current.current(request)) return;
      setDashboard(data);
      onDashboardChange?.(data);
      setError(null);
    } catch (failure) {
      if (!alive.current || !gate.current.current(request)) return;
      const message = failure instanceof Error ? failure.message : 'Dashboard unavailable.';
      // Never keep cached private content visible after a permission failure.
      if (
        /401|403|404|unavailable|forbidden|unauthorized|access.*inactive|account changed|API_AUTH_STATE_CHANGED|sign in/i.test(
          message,
        )
      ) {
        setDashboard(null);
        setEditing(false);
        setForm({ ...EMPTY });
        onDashboardChange?.(null);
      }
      setError(message);
    } finally {
      if (alive.current && gate.current.current(request)) setLoading(false);
    }
  }, [identityScope, dashboardId, onDashboardChange]);

  useEffect(() => {
    alive.current = true;
    const requests = gate.current;
    queueMicrotask(() => {
      if (alive.current) void load();
    });
    const poll = () => {
      setClock(Date.now());
      if (document.visibilityState === 'visible') void load();
    };
    const timer = window.setInterval(poll, 15_000);
    document.addEventListener('visibilitychange', poll);
    window.addEventListener('online', poll);
    return () => {
      alive.current = false;
      requests.invalidate();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
      window.removeEventListener('online', poll);
    };
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    void window.electron
      .listLettaConnections()
      .then((rows) => {
        if (!cancelled)
          setConnections(rows.filter((row) => row.isActive && row.scope === 'organization'));
      })
      .catch(() => {
        if (!cancelled) setConnections([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const choosingConversation = form.conversationId !== null;
  useEffect(() => {
    if (!editing || !choosingConversation || !form.maintainingAgentId) return;
    let cancelled = false;
    void Promise.resolve()
      .then(() => {
        if (cancelled) return [];
        setConversations([]);
        setConversationsLoading(true);
        setConversationsError('');
        return window.electron.listLettaConversations(
          form.maintainingAgentId,
          form.lettaConnectionId === 'organization-default' ? undefined : form.lettaConnectionId,
        );
      })
      .then((rows) => {
        if (!cancelled)
          setConversations(
            rows.filter((row) => row.agentId === form.maintainingAgentId && !row.archived),
          );
      })
      .catch(() => {
        if (!cancelled)
          setConversationsError(
            'Could not load conversations for this agent and connection. Reopen settings to retry.',
          );
      })
      .finally(() => {
        if (!cancelled) setConversationsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    editing,
    choosingConversation,
    identityScope,
    form.lettaConnectionId,
    form.maintainingAgentId,
  ]);

  const mutate = async (work: () => Promise<PersonalDashboard>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const request = gate.current.next();
    try {
      const data = await work();
      if (!alive.current || !gate.current.current(request)) return;
      setDashboard(data);
      onDashboardChange?.(data);
      onSaved?.(data);
      setForm(settings(data));
      setEditing(false);
    } catch (failure) {
      if (alive.current && gate.current.current(request)) {
        const message =
          failure instanceof Error
            ? failure.message
            : 'Operation failed. Your edits were preserved.';
        if (
          /401|403|forbidden|unauthorized|access.*inactive|account changed|API_AUTH_STATE_CHANGED|sign in/i.test(
            message,
          )
        ) {
          setDashboard(null);
          setEditing(false);
          setForm({ ...EMPTY });
        }
        setError(message);
      }
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  };
  const openSettings = () => {
    setForm(settings(dashboard));
    setEditing(true);
  };
  const markdown = dashboard?.markdown ?? '';
  const content = useMemo(
    () =>
      markdown ? (
        <Suspense fallback={<p className='text-muted'>Rendering workspace…</p>}>
          <MarkdownRenderer text={markdown} restricted />
        </Suspense>
      ) : null,
    [markdown],
  );
  const state = dashboard?.refreshState;
  const active = state?.status === 'queued' || state?.status === 'running';
  const stale =
    dashboard?.updatedAt &&
    clock - new Date(dashboard.updatedAt).getTime() > dashboard.refreshIntervalMinutes * 120_000;
  const changed =
    editing && !!dashboard && form.configurationToken !== dashboard.configurationToken;

  return (
    <InnerPageLayout
      scrollContainerRef={scrollContainer}
      onContentScroll={(event) => {
        scrollTop.current = event.currentTarget.scrollTop;
        onDraftChange?.({ form, editing, scrollTop: scrollTop.current });
      }}
      title={dashboard?.title ?? 'Your daily workspace'}
      description='Priorities, results and next steps — maintained in the background.'
      onClose={onClose}
      actions={
        <div className='flex gap-2'>
          {onAskAgent && (
            <button
              className={button}
              disabled={!dashboard || editing || busy}
              onClick={onAskAgent}
            >
              Ask agent
            </button>
          )}
          <button className={button} onClick={openSettings} disabled={busy || loading || editing}>
            Settings
          </button>
          <button
            className={button}
            disabled={!dashboard || busy || active || editing}
            onClick={() => {
              if (!dashboard) return;
              void mutate(() =>
                dashboardId
                  ? window.electron.personalDashboardsRefresh(
                      identityScope,
                      dashboardId,
                      dashboard.configurationToken,
                    )
                  : window.electron.personalDashboardRefresh(identityScope),
              );
            }}
          >
            {active ? 'Refreshing…' : 'Refresh now'}
          </button>
        </div>
      }
      contentWidthClassName='max-w-5xl'
    >
      {error && (
        <div
          role='alert'
          className='mb-4 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800'
        >
          {error}
          <button className='ml-3 underline' onClick={() => void load()}>
            Reload
          </button>
        </div>
      )}
      {dashboard && (
        <div className='mb-5 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted'>
          <span>
            {dashboard.enabled
              ? `Automatic · every ${dashboard.refreshIntervalMinutes} minutes`
              : 'Automatic refresh paused'}
          </span>
          <span>
            Saved:{' '}
            {dashboard.updatedAt
              ? new Date(dashboard.updatedAt).toLocaleString()
              : 'Not yet generated'}
          </span>
          <span role='status'>{state?.status === 'idle' ? 'Ready' : state?.status}</span>
        </div>
      )}
      {(stale || state?.status === 'partial' || state?.status === 'failed') && (
        <div
          role='status'
          className='mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900'
        >
          {state?.error ??
            'This workspace is stale. Last saved content is shown; check source timestamps before acting.'}
        </div>
      )}
      {editing && (
        <form
          className='mb-6 space-y-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5'
          onSubmit={(event) => {
            event.preventDefault();
            if (!form.maintainingAgentId || form.conversationId === '') {
              setError(
                'Choose an agent and a conversation, or select the fresh-conversation option.',
              );
              return;
            }
            void mutate(() =>
              dashboardId === null
                ? window.electron.personalDashboardsCreate(identityScope, form)
                : dashboardId
                  ? window.electron.personalDashboardsConfigure(identityScope, dashboardId, form)
                  : window.electron.personalDashboardConfigure(identityScope, form),
            );
          }}
        >
          <h2 className='text-base font-semibold text-ink-900'>Workspace settings</h2>
          <p className='text-xs text-muted'>
            The maintenance prompt guides the dashboard. It does not grant business-write or send
            permissions. Configure daily jobs separately under Schedules.
          </p>
          {changed && (
            <div role='alert' className='text-sm text-amber-700'>
              Settings changed elsewhere. Your edits are preserved.{' '}
              <button
                type='button'
                className='underline'
                onClick={() => setForm(settings(dashboard))}
              >
                Discard edits and use latest settings
              </button>
            </div>
          )}
          <label className='block text-xs text-ink-800'>
            Title
            <input
              required
              maxLength={160}
              className={`${input} mt-1`}
              value={form.title}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
            />
          </label>
          {dashboardId !== undefined && (
            <div className='grid gap-4 sm:grid-cols-2'>
              <label className='block text-xs text-ink-800'>
                Dashboard kind
                <select
                  className={`${input} mt-1`}
                  value={form.kind ?? 'custom'}
                  onChange={(event) =>
                    setForm({ ...form, kind: event.target.value as DashboardConfiguration['kind'] })
                  }
                >
                  {['custom', 'contracts', 'logistics', 'invoices', 'email'].map((kind) => (
                    <option key={kind} value={kind}>
                      {kind}
                    </option>
                  ))}
                </select>
              </label>
              <label className='block text-xs text-ink-800'>
                Display position (lower first)
                <input
                  type='number'
                  min={0}
                  max={1000000}
                  step={1}
                  className={`${input} mt-1`}
                  value={form.sortOrder ?? 0}
                  onChange={(event) => setForm({ ...form, sortOrder: Number(event.target.value) })}
                />
              </label>
            </div>
          )}
          <div className={`grid gap-4 ${connections.length > 1 ? 'sm:grid-cols-2' : ''}`}>
            {connections.length > 1 && (
              <label className='block text-xs text-ink-800'>
                Letta connection
                <select
                  className={`${input} mt-1`}
                  value={form.lettaConnectionId}
                  onChange={(event) => {
                    setForm({
                      ...form,
                      lettaConnectionId: event.target.value,
                      maintainingAgentId: '',
                      conversationId: null,
                    });
                  }}
                >
                  <option value='organization-default'>
                    Organization default (current user binding)
                  </option>
                  {connections.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                  {form.lettaConnectionId !== 'organization-default' &&
                    !connections.some((row) => row.id === form.lettaConnectionId) && (
                      <option value={form.lettaConnectionId}>
                        Saved connection — verify access
                      </option>
                    )}
                </select>
              </label>
            )}
            <div className='block text-xs text-ink-800'>
              <AgentDropdown
                key={`${identityScope}:${form.lettaConnectionId}`}
                label='Maintaining agent'
                value={form.maintainingAgentId}
                connectionId={
                  form.lettaConnectionId === 'organization-default'
                    ? undefined
                    : form.lettaConnectionId
                }
                disabled={busy}
                onChange={(id) => {
                  if (id !== form.maintainingAgentId)
                    setForm({ ...form, maintainingAgentId: id, conversationId: null });
                }}
              />
            </div>
          </div>
          <fieldset className='space-y-2 rounded-xl border border-[var(--color-border)] p-3'>
            <legend className='px-1 text-xs font-semibold text-ink-800'>Conversation</legend>
            <div className='flex flex-wrap gap-3 text-sm text-ink-800'>
              <label>
                <input
                  type='radio'
                  name='dashboard-conversation'
                  checked={form.conversationId === null}
                  onChange={() => setForm({ ...form, conversationId: null })}
                />{' '}
                New conversation every refresh
              </label>
              <label>
                <input
                  type='radio'
                  name='dashboard-conversation'
                  disabled={!form.maintainingAgentId}
                  checked={form.conversationId !== null}
                  onChange={() => setForm({ ...form, conversationId: '' })}
                />{' '}
                Reuse selected conversation
              </label>
            </div>
            {form.conversationId !== null && (
              <ConversationDropdown
                key={`${identityScope}:${form.lettaConnectionId}:${form.maintainingAgentId}`}
                label='Dashboard conversation'
                value={form.conversationId}
                conversations={conversations}
                emptyValue=''
                emptyLabel='Select a conversation'
                disabled={busy || !form.maintainingAgentId || conversationsLoading}
                onChange={(conversationId) => setForm({ ...form, conversationId })}
              />
            )}
            {choosingConversation && conversationsLoading && (
              <p role='status' className='text-xs text-muted'>
                Loading conversations for selected agent…
              </p>
            )}
            {choosingConversation && conversationsError && (
              <p role='alert' className='text-xs text-red-700'>
                {conversationsError}
              </p>
            )}
            <p className='text-xs text-muted'>
              To recover from a corrupted chat, choose “New conversation every refresh” and save.
              Your dashboard and prompt are retained; old chats are not deleted. Only private,
              nonarchived conversations are eligible. Reusing a chat puts dashboard data in its
              history—avoid a chat that is being used for other work.
            </p>
          </fieldset>
          <label className='block text-xs text-ink-800'>
            Maintenance prompt
            <textarea
              aria-label='Maintenance prompt'
              required
              maxLength={16_000}
              rows={8}
              className={`${input} mt-1 resize-y`}
              value={form.maintenancePrompt}
              onChange={(event) => setForm({ ...form, maintenancePrompt: event.target.value })}
            />
          </label>
          <div className='flex flex-wrap items-center gap-5'>
            <label className='flex items-center gap-2 text-sm text-ink-800'>
              <input
                type='checkbox'
                checked={form.enabled}
                onChange={(event) => setForm({ ...form, enabled: event.target.checked })}
              />
              Enable background refresh
            </label>
            <label className='text-xs text-ink-800'>
              Every{' '}
              <select
                className='ml-1 rounded border border-[var(--color-border)] bg-[var(--color-surface)] p-2'
                value={form.refreshIntervalMinutes}
                onChange={(event) =>
                  setForm({ ...form, refreshIntervalMinutes: Number(event.target.value) })
                }
              >
                {[60, 120, 240, 720, 1440].map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {minutes / 60} hour{minutes === 60 ? '' : 's'}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className='flex gap-2'>
            <button
              type='submit'
              className={button}
              disabled={busy || changed || !form.maintainingAgentId || form.conversationId === ''}
            >
              {busy ? 'Saving…' : 'Save settings'}
            </button>
            <button
              type='button'
              className={button}
              disabled={busy}
              onClick={() => {
                if (dashboardId === null) {
                  onClose?.();
                  return;
                }
                setEditing(false);
                setForm(settings(dashboard));
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      {loading ? (
        <div role='status' className='py-16 text-center text-muted'>
          Loading your workspace…
        </div>
      ) : content ? (
        <article className='min-w-0 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-sm sm:p-8'>
          {content}
        </article>
      ) : (
        <div className='rounded-2xl border border-dashed border-[var(--color-border)] px-5 py-16 text-center'>
          <h2 className='text-lg font-semibold text-ink-900'>
            {active
              ? 'Preparing your workspace'
              : dashboard
                ? 'Your first workspace is ready to generate'
                : 'Make room for your daily work'}
          </h2>
          <p className='mx-auto mt-2 max-w-lg text-sm text-muted'>
            {active
              ? 'Your maintaining agent is checking saved job results. No content is invented while it runs.'
              : 'Choose an agent and connection, describe your priorities, then refresh. Maintenance reads your authorized saved job results; it does not run business jobs or check live mailbox/ERP sources.'}
          </p>
          {!dashboard && !editing && (
            <button className={`${button} mt-5`} onClick={openSettings}>
              Set up my workspace
            </button>
          )}
        </div>
      )}
    </InnerPageLayout>
  );
}
