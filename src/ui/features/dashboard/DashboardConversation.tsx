import { useCallback, useEffect, useRef, useState } from 'react';

import {
  assertInteractionTarget,
  dashboardConnection,
  dashboardQuestion,
} from './dashboard-interaction';
import { RestrictedMarkdownContext } from '../../render/markdown';
import { useAppStore } from '../../store/useAppStore';
import {
  hasUnsettledStop,
  isPromptTurnRunning,
  requestConversationStop,
} from '../../utils/request-stop';
import { ConversationViewer } from '../chat/components/ConversationViewer';
import { DecisionPanel } from '../system/components/DecisionPanel';

import type { PendingDashboardQuestion } from './dashboard-interaction';
import type {
  DashboardInteractionContext,
  PersonalDashboard,
} from '../../../shared/personal-dashboard';
import type { CanUseToolResponse } from '../../types';

export function DashboardConversation({
  dashboard,
  identityScope,
  question,
  onQuestionChange,
  pending,
  onPending,
  onPendingFailure,
  onClose,
}: {
  dashboard: PersonalDashboard;
  identityScope: string;
  question: string;
  onQuestionChange: (text: string) => void;
  pending: boolean;
  onPending: (entry: PendingDashboardQuestion) => void;
  onPendingFailure: () => void;
  onClose: () => void;
}) {
  const [context, setContext] = useState<DashboardInteractionContext | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState('');
  const alive = useRef(true);
  const inFlight = useRef(false);
  const generation = useRef(0);
  const invalidateGeneration = useCallback(() => {
    generation.current++;
  }, []);
  const sessionId = context?.interactionConversationId ?? '';
  const knownSessionId = context
    ? context.interactionConversationId
    : dashboard.interactionConversationId;
  const session = useAppStore((state) =>
    knownSessionId ? state.sessions[knownSessionId] : undefined,
  );
  const send = useAppStore((state) => state.ipcSendEvent);
  const pendingStart = useAppStore((state) => state.pendingStart);
  const running = isPromptTurnRunning(session);

  const register = useCallback(
    (next: DashboardInteractionContext) => {
      if (!next.interactionConversationId) return;
      assertInteractionTarget(
        next,
        dashboard.id,
        dashboard.maintainingAgentId,
        dashboard.lettaConnectionId,
      );
      const store = useAppStore.getState();
      const existing = store.sessions[next.interactionConversationId];
      if (
        existing &&
        ((existing.agentId && existing.agentId !== next.maintainingAgentId) ||
          dashboardConnection(existing.lettaConnectionId) !== next.executionConnectionId)
      )
        throw Error('This conversation is already bound to a different agent or connection.');
      store.openExistingConversation(
        {
          id: next.interactionConversationId,
          agentId: next.maintainingAgentId,
          lettaConnectionId: next.executionConnectionId,
          model: existing?.model,
          title: `${next.title} · Questions`,
        },
        { activate: false },
      );
    },
    [dashboard.id, dashboard.maintainingAgentId, dashboard.lettaConnectionId],
  );

  useEffect(() => {
    alive.current = true;
    const request = ++generation.current;
    void window.electron
      .personalDashboardsInteraction(
        identityScope,
        dashboard.id,
        dashboard.configurationToken,
        false,
      )
      .then((next) => {
        if (!alive.current || request !== generation.current) return;
        if (next.dashboardId !== dashboard.id) throw Error('Dashboard context mismatch.');
        register(next);
        setContext(next);
      })
      .catch(() => {
        if (alive.current && request === generation.current)
          setError(
            'Could not verify dashboard/agent access. Reload the dashboard or review its settings.',
          );
      });
    return () => {
      alive.current = false;
      invalidateGeneration();
    };
  }, [identityScope, dashboard.id, dashboard.configurationToken, register, invalidateGeneration]);

  const submit = async () => {
    if (inFlight.current || pending || !question.trim() || !send || pendingStart || running) return;
    inFlight.current = true;
    setPreparing(true);
    setError('');
    const request = generation.current;
    const text = question;
    let registered = false;
    try {
      const next = await window.electron.personalDashboardsInteraction(
        identityScope,
        dashboard.id,
        dashboard.configurationToken,
        true,
      );
      if (!alive.current || request !== generation.current) return;
      assertInteractionTarget(
        next,
        dashboard.id,
        dashboard.maintainingAgentId,
        dashboard.lettaConnectionId,
      );
      register(next);
      setContext(next);
      const id = next.interactionConversationId;
      const current = useAppStore.getState().sessions[id];
      if (useAppStore.getState().pendingStart)
        throw Error('Another main chat is starting. Your dashboard question was retained.');
      if (isPromptTurnRunning(current))
        throw Error(
          'This dashboard conversation is still running or stopping. Wait for its result.',
        );
      const prompt = dashboardQuestion(next, text);
      onPending({ sessionId: id, prompt, question: text });
      registered = true;
      send({
        type: 'session.continue',
        payload: {
          sessionId: id,
          agentId: next.maintainingAgentId,
          lettaConnectionId: next.executionConnectionId,
          prompt,
          model: current?.model?.trim() ?? '',
          permissionMode: 'standard',
        },
      });
      // Clear only on the exact native stream.user_prompt acknowledgment.
    } catch (failure) {
      if (alive.current && request === generation.current) {
        if (registered) onPendingFailure();
        setError(
          failure instanceof Error
            ? failure.message
            : 'Question could not be submitted. Your draft is retained.',
        );
      }
    } finally {
      inFlight.current = false;
      if (alive.current) setPreparing(false);
    }
  };

  const permission = (toolUseId: string, result: CanUseToolResponse) => {
    if (!alive.current || !sessionId || !send) return;
    const request = useAppStore
      .getState()
      .sessions[sessionId]?.permissionRequests.find((value) => value.toolUseId === toolUseId);
    if (!request || request.source === 'recovered') return;
    send({ type: 'permission.response', payload: { sessionId, toolUseId, result, scope: 'once' } });
    useAppStore.getState().resolvePermissionRequest(sessionId, toolUseId);
  };

  const reset = async () => {
    if (
      !knownSessionId ||
      inFlight.current ||
      pending ||
      running ||
      hasUnsettledStop(session) ||
      !window.confirm(
        'Start a new interaction conversation? Old history is retained. This does not stop an already accepted agent turn; reconcile any outstanding work first.',
      )
    )
      return;
    inFlight.current = true;
    setPreparing(true);
    setError('');
    const request = ++generation.current;
    try {
      const receipt = await window.electron.personalDashboardsResetInteraction(
        identityScope,
        dashboard.id,
        dashboard.configurationToken,
        knownSessionId,
      );
      if (!receipt.cleared || receipt.dashboardId !== dashboard.id)
        throw Error('Conversation reset was not confirmed. Reload before retrying.');
      if (!alive.current || request !== generation.current) return;
      setContext(null);
      const next = await window.electron.personalDashboardsInteraction(
        identityScope,
        dashboard.id,
        dashboard.configurationToken,
        false,
      );
      if (alive.current && request === generation.current) setContext(next);
    } catch (failure) {
      if (alive.current && request === generation.current)
        setError(
          failure instanceof Error
            ? failure.message
            : 'Conversation reset could not be verified. Reload before retrying.',
        );
    } finally {
      inFlight.current = false;
      if (alive.current) setPreparing(false);
    }
  };

  const composer = (
    <div className='space-y-3'>
      {session?.permissionRequests
        .filter((request) => request.source !== 'recovered')
        .map((request) => (
          <DecisionPanel
            key={request.toolUseId}
            request={request}
            onSubmit={(result) => permission(request.toolUseId, result)}
          />
        ))}
      {session?.permissionRequests.some((request) => request.source === 'recovered') && (
        <p role='status' className='text-xs text-amber-700'>
          Recovered approvals require the normal chat recovery controls. Do not blindly repeat an
          operation.
        </p>
      )}
      {error && (
        <p role='alert' className='text-sm text-red-700'>
          {error}
        </p>
      )}
      {hasUnsettledStop(session) && (
        <p role='status' className='text-xs text-amber-700'>
          Stop is not yet verified. Do not repeat an operation until its outcome is reconciled.
        </p>
      )}
      <label className='block text-xs text-muted'>
        Question for this dashboard
        <textarea
          aria-label='Dashboard question'
          rows={3}
          maxLength={16000}
          value={question}
          onChange={(event) => onQuestionChange(event.target.value)}
          className='mt-1 w-full resize-y rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-000)] p-3 text-sm text-ink-900'
        />
      </label>
      <div className='flex items-center gap-3'>
        <button
          className='rounded-xl border border-[var(--color-border)] px-4 py-2 text-sm disabled:opacity-50'
          disabled={
            preparing || pending || !context || !question.trim() || !send || pendingStart || running
          }
          onClick={() => void submit()}
        >
          {preparing ? 'Preparing…' : pending ? 'Awaiting acknowledgment…' : 'Send'}
        </button>
        {(running || pending || hasUnsettledStop(session)) && sessionId && send && (
          <button
            className='text-sm text-red-700 underline'
            disabled={session?.ephemeral.stopState === 'stopping'}
            onClick={() => requestConversationStop(sessionId, send)}
          >
            {session?.ephemeral.stopState === 'stopping'
              ? 'Stop verification pending'
              : hasUnsettledStop(session)
                ? 'Retry Stop verification'
                : 'Request stop'}
          </button>
        )}
      </div>
      <p className='text-[11px] text-muted'>
        Separate from maintenance. Uses existing tool approvals, never automatic write approval.
        Chat results do not automatically change the stored dashboard. Closing this drawer does not
        stop an accepted run.
      </p>
    </div>
  );

  return (
    <RestrictedMarkdownContext.Provider value={true}>
      <aside
        role='region'
        aria-label='Dashboard agent conversation'
        className='absolute inset-y-0 right-0 z-20 flex w-full min-w-0 flex-col border-l border-[var(--color-border)] bg-[var(--color-bg-000)] shadow-2xl sm:max-w-[620px]'
      >
        <header className='shrink-0 border-b border-[var(--color-border)] p-3'>
          <div className='flex items-center justify-between gap-3'>
            <h2 className='truncate text-sm font-semibold'>Ask agent · {dashboard.title}</h2>
            <button onClick={onClose} className='text-sm underline'>
              Close chat
            </button>
          </div>
          <button
            className='mt-2 text-xs underline disabled:opacity-50'
            disabled={
              !knownSessionId || preparing || pending || running || hasUnsettledStop(session)
            }
            onClick={() => void reset()}
          >
            New conversation
          </button>
          <p className='mt-2 text-xs text-muted'>
            Agent: {dashboard.maintainingAgentId} · {dashboard.lettaConnectionId}
          </p>
          <details className='mt-2 text-xs text-muted'>
            <summary>Context shared with each question</summary>
            <p>
              Current stored dashboard summary (up to 24,000 characters), title, revision and saved
              timestamp. Live business records are not automatically re-read. Dashboard text grants
              no permissions.
            </p>
            <p>
              Revision {context?.contentRevision ?? '—'} · Saved{' '}
              {context?.updatedAt
                ? new Date(context.updatedAt).toLocaleString()
                : 'not yet generated'}
            </p>
          </details>
        </header>
        {sessionId ? (
          <div className='min-h-0 flex-1'>
            <ConversationViewer sessionId={sessionId} showOpenInLetta={false} composer={composer} />
          </div>
        ) : (
          <div className='flex min-h-0 flex-1 flex-col justify-end overflow-auto p-4'>
            <p className='mb-auto py-4 text-sm text-muted'>
              Ask a question to start this dashboard's separate conversation. Opening the drawer
              does not run the agent.
            </p>
            {composer}
          </div>
        )}
      </aside>
    </RestrictedMarkdownContext.Provider>
  );
}
