import { useCallback, useEffect, useRef, useState } from 'react';

import { DashboardQuestionAdmissions, dashboardTemplates } from './dashboard-interaction';
import { DashboardConversation } from './DashboardConversation';
import { PersonalDashboardPanel, type DashboardEditorDraft } from './PersonalDashboardPanel';

import type { PendingDashboardQuestion } from './dashboard-interaction';
import type {
  DashboardCapabilities,
  DashboardKind,
  DashboardSummary,
  PersonalDashboard,
} from '../../../shared/personal-dashboard';

const control =
  'rounded-lg border border-[var(--color-border)] px-3 py-2 text-xs disabled:opacity-50';
const denied = (text: string) =>
  /401|403|forbidden|unauthorized|account changed|API_AUTH_STATE_CHANGED|sign in/i.test(text);

export function DashboardWorkspace({
  identityScope,
  onClose,
}: {
  identityScope: string;
  onClose: () => void;
}) {
  const [capability, setCapability] = useState<DashboardCapabilities | null>(null);
  const [legacyReason, setLegacyReason] = useState('');
  const [rows, setRows] = useState<DashboardSummary[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState<DashboardKind | null>(null);
  const [picker, setPicker] = useState(false);
  const [current, setCurrent] = useState<PersonalDashboard | null>(null);
  const [chat, setChat] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [pendingBoards, setPendingBoards] = useState<ReadonlySet<string>>(() => new Set());
  const [editors, setEditors] = useState(() => new Map<string, DashboardEditorDraft>());
  const admissions = useRef(new DashboardQuestionAdmissions());
  const alive = useRef(true);
  const listGeneration = useRef(0);
  const actionBusy = useRef(false);
  const previousSelection = useRef<string | null>(null);
  const cacheKey = creating ? `new:${creating}` : (selected ?? 'none');
  const syncPending = useCallback(() => setPendingBoards(admissions.current.ids()), []);
  const invalidateAsync = useCallback(() => {
    listGeneration.current++;
    admissions.current.clear();
  }, []);

  const clearPrivate = useCallback(() => {
    setRows([]);
    setCurrent(null);
    setSelected(null);
    setCreating(null);
    setChat(false);
    setDrafts({});
    setEditors(new Map());
    admissions.current.clear();
    setPendingBoards(new Set());
  }, []);

  const load = useCallback(
    async (offset = 0) => {
      const request = ++listGeneration.current;
      try {
        const page = await window.electron.personalDashboardsList(identityScope, offset);
        if (!alive.current || request !== listGeneration.current) return;
        setRows((previous) =>
          offset === 0
            ? page.dashboards
            : [
                ...previous,
                ...page.dashboards.filter((row) => !previous.some((old) => old.id === row.id)),
              ],
        );
        setNextOffset(page.nextOffset);
        setError('');
        // A selected board may be on a later page. Never silently retarget its chat.
        if (offset === 0) setSelected((id) => id ?? page.dashboards[0]?.id ?? null);
      } catch (failure) {
        if (!alive.current || request !== listGeneration.current) return;
        const message =
          failure instanceof Error ? failure.message : 'Dashboard collection unavailable.';
        if (denied(message)) clearPrivate();
        setError(message);
      }
    },
    [identityScope, clearPrivate],
  );

  useEffect(() => {
    alive.current = true;
    void (async () => {
      try {
        if (!window.electron.personalDashboardsCapabilities) {
          setLegacyReason(
            'Restart the updated desktop application to enable dashboard collections. The existing default workspace is shown below.',
          );
          return;
        }
        const result = await window.electron.personalDashboardsCapabilities(identityScope);
        if (!alive.current) return;
        if (result.schemaVersion !== 1)
          throw Error('Dashboard API version is not supported. Upgrade the desktop/backend pair.');
        setCapability(result);
        if (!result.multiDashboard)
          setLegacyReason(
            'Multiple dashboards are not enabled on the backend. Complete the staged migration and backend rollout first. Your existing workspace remains available.',
          );
        else await load();
      } catch (failure) {
        if (!alive.current) return;
        const message =
          failure instanceof Error ? failure.message : 'Dashboard capability check failed.';
        if (/404|not found/i.test(message))
          setLegacyReason(
            'This backend does not support dashboard collections yet. Upgrade the backend before creating additional boards.',
          );
        else setError(message);
      }
    })();
    return () => {
      alive.current = false;
      invalidateAsync();
    };
  }, [identityScope, load, invalidateAsync]);

  useEffect(() => {
    const unsubscribe = window.electron.onServerEvent((event) => {
      if (!alive.current) return;
      if (event.type === 'stream.user_prompt') {
        const receipt = admissions.current.acknowledge(
          event.payload.sessionId,
          event.payload.prompt,
        );
        if (receipt) {
          setDrafts((previous) =>
            previous[receipt.id] === receipt.question
              ? { ...previous, [receipt.id]: '' }
              : previous,
          );
          syncPending();
        }
      } else if (event.type === 'session.messageAdmission') {
        if (
          admissions.current.admission(
            event.payload.sessionId,
            event.payload.requestId,
            event.payload.state,
          )
        ) {
          setError(
            'The queued question was cancelled. Its draft was retained; no automatic retry was performed.',
          );
          syncPending();
        }
      } else if (
        event.type === 'session.status' &&
        event.payload.status === 'error' &&
        !event.payload.stopState &&
        !event.payload.stopRequestId
      ) {
        if (admissions.current.failed(event.payload.sessionId).length) {
          setError(
            'A question was not acknowledged by the runtime. Its draft was retained; inspect the conversation outcome before resubmitting.',
          );
          syncPending();
        }
      }
    });
    return unsubscribe;
  }, [syncPending]);

  const onDraftChange = useCallback(
    (draft: DashboardEditorDraft) => {
      setEditors((previous) => new Map(previous).set(cacheKey, draft));
    },
    [cacheKey],
  );
  const onDashboardChange = useCallback((value: PersonalDashboard | null) => {
    setCurrent(value);
    if (!value) setChat(false);
  }, []);
  const onSaved = useCallback(
    (value: PersonalDashboard) => {
      setCurrent(value);
      setSelected(value.id);
      setCreating(null);
      setPicker(false);
      void load();
    },
    [load],
  );

  const select = (id: string) => {
    setSelected(id);
    setCreating(null);
    setPicker(false);
    setCurrent(null);
    setChat(false);
  };
  const archive = async () => {
    if (current && (editors.get(current.id)?.editing || drafts[current.id]?.trim())) {
      setError('Finish or cancel settings and send or clear the unsent question before archiving.');
      return;
    }
    if (
      actionBusy.current ||
      !current ||
      current.isDefault ||
      !window.confirm(
        `Archive “${current.title}”? Its document and chat history are retained. Already accepted agent turns are not stopped; request stop and reconcile their outcome first if needed.`,
      )
    )
      return;
    actionBusy.current = true;
    setBusy(true);
    try {
      const receipt = await window.electron.personalDashboardsArchive(
        identityScope,
        current.id,
        current.configurationToken,
      );
      if (!receipt.archived || receipt.id !== current.id)
        throw Error('Archive was not confirmed. Reload before retrying.');
      if (!alive.current) return;
      setEditors((previous) => {
        const next = new Map(previous);
        next.delete(current.id);
        return next;
      });
      setCurrent(null);
      setSelected(null);
      setChat(false);
      await load();
    } catch (failure) {
      if (alive.current)
        setError(
          failure instanceof Error ? failure.message : 'Archive failed. No retry was performed.',
        );
    } finally {
      actionBusy.current = false;
      if (alive.current) setBusy(false);
    }
  };

  if (legacyReason)
    return (
      <div className='flex h-full min-h-0 flex-col'>
        <p
          role='status'
          className='shrink-0 border-b border-amber-300 bg-amber-50 p-3 text-xs text-amber-900'
        >
          {legacyReason}
        </p>
        <div className='min-h-0 flex-1'>
          <PersonalDashboardPanel identityScope={identityScope} onClose={onClose} />
        </div>
      </div>
    );
  if (!capability?.multiDashboard)
    return (
      <div className='p-6'>
        <h1 className='text-base font-semibold'>Dashboards</h1>
        <p role={error ? 'alert' : 'status'} className='mt-3 text-sm'>
          {error || 'Checking dashboard capabilities…'}
        </p>
        <button className={`${control} mt-4`} onClick={onClose}>
          Close dashboards
        </button>
      </div>
    );

  const template = dashboardTemplates.find((row) => row.kind === creating);
  return (
    <section className='relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden'>
      <nav
        aria-label='Dashboard switcher'
        className='shrink-0 border-b border-[var(--color-border)] bg-[var(--color-surface)] p-3'
      >
        <div className='flex min-w-0 items-center gap-2 overflow-x-auto pb-2'>
          {rows.map((row) => (
            <button
              key={row.id}
              aria-pressed={!creating && selected === row.id}
              title={row.title}
              className={`${control} max-w-[240px] shrink-0 truncate ${!creating && selected === row.id ? 'bg-[var(--color-surface-secondary)] font-semibold' : ''}`}
              onClick={() => select(row.id)}
            >
              {row.title}
              {row.isDefault ? ' · Default' : ''}
            </button>
          ))}
          {nextOffset !== null && (
            <button className={control} onClick={() => void load(nextOffset)}>
              More dashboards
            </button>
          )}
        </div>
        <div className='flex flex-wrap items-center gap-2'>
          <button
            className={control}
            onClick={() => {
              previousSelection.current = selected;
              setPicker((value) => !value);
            }}
          >
            + New dashboard
          </button>
          <button className={control} onClick={() => void load()}>
            Reload list
          </button>
          {current && !creating && (
            <button
              className={control}
              disabled={busy || !!current.isDefault || pendingBoards.has(current.id)}
              title={
                current.isDefault
                  ? 'Pause the default dashboard in Settings; it remains the legacy-client target.'
                  : 'Archive without deleting chats or business records'
              }
              onClick={() => void archive()}
            >
              Archive
            </button>
          )}
        </div>
        {picker && (
          <div className='mt-3 rounded-xl border border-[var(--color-border)] p-3'>
            <h2 className='mb-2 text-sm font-semibold'>Choose a starter template</h2>
            <div className='flex flex-wrap gap-2'>
              {dashboardTemplates.map((row) => (
                <button
                  key={row.kind}
                  className={control}
                  onClick={() => {
                    setCreating(row.kind);
                    setPicker(false);
                    setCurrent(null);
                    setChat(false);
                  }}
                >
                  {row.kind === 'custom' ? 'Custom' : row.title}
                </button>
              ))}
            </div>
            <p className='mt-2 text-xs text-muted'>
              Templates guide the agent; they grant no new permissions. Initial sources are your
              authorized scheduled-job results, not live ERP/mailbox adapters.
            </p>
          </div>
        )}
      </nav>
      {error && (
        <p role='alert' className='shrink-0 bg-red-50 p-3 text-sm text-red-800'>
          {error}
        </p>
      )}
      <div className='min-h-0 min-w-0 flex-1'>
        {creating && template ? (
          <PersonalDashboardPanel
            key={cacheKey}
            dashboardId={null}
            identityScope={identityScope}
            initialConfiguration={{
              title: template.title,
              kind: template.kind,
              maintenancePrompt: `${template.prompt}\nRetain unresolved information when evidence is unavailable, mark stale data, and produce a complete concise Markdown dashboard.`,
              enabled: false,
            }}
            editorDraft={editors.get(cacheKey)}
            onDraftChange={onDraftChange}
            onSaved={onSaved}
            onClose={() => {
              setCreating(null);
              setSelected(previousSelection.current);
            }}
          />
        ) : selected ? (
          <PersonalDashboardPanel
            key={cacheKey}
            dashboardId={selected}
            identityScope={identityScope}
            editorDraft={editors.get(cacheKey)}
            onDraftChange={onDraftChange}
            onDashboardChange={onDashboardChange}
            onSaved={onSaved}
            onAskAgent={capability.interactiveChat ? () => setChat(true) : undefined}
            onClose={onClose}
          />
        ) : (
          <div className='p-8'>
            <h1 className='text-lg font-semibold'>Your dashboards</h1>
            <p className='mt-3 text-sm text-muted'>
              Create a Contracts, Logistics, Invoices, Email or Custom workspace. Configure its
              agent before requesting a refresh.
            </p>
            <button className={`${control} mt-4`} onClick={() => setPicker(true)}>
              Create first dashboard
            </button>
            <button className={`${control} ml-3`} onClick={onClose}>
              Close
            </button>
          </div>
        )}
      </div>
      {chat && current && current.id === selected && !creating && (
        <DashboardConversation
          key={`${current.id}:${current.configurationToken}`}
          dashboard={current}
          identityScope={identityScope}
          question={drafts[current.id] ?? ''}
          onQuestionChange={(text) =>
            setDrafts((previous) => ({ ...previous, [current.id]: text }))
          }
          pending={pendingBoards.has(current.id)}
          onPending={(entry: PendingDashboardQuestion) => {
            admissions.current.start(current.id, entry);
            syncPending();
          }}
          onPendingFailure={() => {
            admissions.current.remove(current.id);
            syncPending();
          }}
          onClose={() => setChat(false)}
        />
      )}
    </section>
  );
}
