/**
 * Main ChatTimeline component
 * Displays a timeline of conversation messages, tool executions, and reasoning
 */

import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  isTechnicalMessage,
  isTechnicalHistoryEntry,
  visibleChatEntries,
} from '../../presentation';
import { TurnProgress } from '../TurnProgress';
import {sessionErrorDetails} from '../../../../../electron/libs/runner/session-error-display';
import { useChatTimeline } from './hooks/useChatTimeline';
import { TimelineMessage } from './TimelineMessage';
import { useAppStore } from '../../../../store/useAppStore';
import { AgentDropdown } from '../AgentDropdown';
import { AssistantMessage } from '../AssistantMessage';

import type { ChatTimelineProps, TimelineEntry } from '../../types';

export type { ChatTimelineProps, TimelineEntry } from '../../types';

type ConversationOption = {
  id: string;
  agentId: string;
  summary?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  lastMessageAt?: string | null;
  model?: string | null;
};

const NEW_CONVERSATION_VALUE = '__new_conversation__';

function parseConversationDate(timestamp?: string | null): number | undefined {
  if (!timestamp) return undefined;
  const parsed = Date.parse(timestamp);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function formatConversationDate(timestamp?: string | null): string {
  const parsed = parseConversationDate(timestamp);
  if (parsed === undefined) return '';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(parsed);
}

function NewConversationAgentSelector() {
  const selectedAgentId = useAppStore((state) => state.newConversationAgentId);
  const setSelectedAgentId = useAppStore((state) => state.setNewConversationAgentId);
  const [selectedConversationId, setSelectedConversationId] = useState(NEW_CONVERSATION_VALUE);
  const [conversations, setConversations] = useState<ConversationOption[]>([]);
  const [conversationsLoading, setConversationsLoading] = useState(false);
  const [conversationsError, setConversationsError] = useState<string | null>(null);
  const [savingAgentId, setSavingAgentId] = useState(false);
  const setGlobalError = useAppStore((state) => state.setGlobalError);
  const openExistingConversation = useAppStore((state) => state.openExistingConversation);

  useEffect(() => {
    let cancelled = false;
    window.electron
      .getLettaEnv()
      .then((env) => {
        if (cancelled) return;
        if (!useAppStore.getState().newConversationAgentId) {
          setSelectedAgentId(env.LETTA_AGENT_ID?.trim() ?? '');
        }
      })
      .catch((error) => {
        console.error('Failed to load Letta environment:', error);
      });

    return () => {
      cancelled = true;
    };
  }, [setSelectedAgentId]);

  useEffect(() => {
    let cancelled = false;
    const agentId = selectedAgentId.trim();

    setSelectedConversationId(NEW_CONVERSATION_VALUE);
    setConversations([]);
    setConversationsError(null);

    if (!agentId) {
      setConversationsLoading(false);
      return () => {
        cancelled = true;
      };
    }

    setConversationsLoading(true);
    window.electron
      .listLettaConversations(agentId)
      .then((items) => {
        if (!cancelled) setConversations(items ?? []);
      })
      .catch((error) => {
        if (cancelled) return;
        console.error('Failed to load conversations for new-chat selector:', error);
        setConversationsError('Could not load conversations for this agent.');
      })
      .finally(() => {
        if (!cancelled) setConversationsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedAgentId]);

  const handleAgentChange = useCallback(
    async (agentId: string) => {
      const trimmedAgentId = agentId.trim();
      if (!trimmedAgentId) return;

      setSavingAgentId(true);
      setSelectedAgentId(trimmedAgentId);
      try {
        const currentEnv = await window.electron.getLettaEnv();
        await window.electron.updateLettaEnv({
          ...currentEnv,
          LETTA_AGENT_ID: trimmedAgentId,
        });
        setGlobalError(null);
      } catch (error) {
        console.error('Failed to select agent for new conversation:', error);
        setGlobalError('Failed to select agent for the new conversation.');
      } finally {
        setSavingAgentId(false);
      }
    },
    [setGlobalError],
  );

  const handleConversationChange = useCallback(
    (conversationId: string) => {
      setSelectedConversationId(conversationId);
      if (conversationId === NEW_CONVERSATION_VALUE) return;

      const conversation = conversations.find((item) => item.id === conversationId);
      if (!conversation) return;

      openExistingConversation({
        id: conversation.id,
        title: conversation.summary?.trim() || conversation.id,
        agentId: conversation.agentId || selectedAgentId,
        model: conversation.model?.trim() || undefined,
        createdAt: parseConversationDate(conversation.createdAt),
        updatedAt: parseConversationDate(conversation.lastMessageAt ?? conversation.updatedAt),
      });
    },
    [conversations, openExistingConversation, selectedAgentId],
  );

  return (
    <div className='mt-6 grid gap-4 text-left'>
      <div>
        <AgentDropdown
          value={selectedAgentId}
          onChange={handleAgentChange}
          disabled={savingAgentId}
        />
      </div>

      <label className='grid min-w-0 gap-1.5'>
        <span className='text-xs text-ink-700'>Conversation</span>
        <select
          className='w-full min-w-0 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink-800 outline-none transition focus:border-accent/40 disabled:cursor-not-allowed disabled:opacity-60'
          value={selectedConversationId}
          onChange={(event) => handleConversationChange(event.target.value)}
          disabled={!selectedAgentId.trim() || conversationsLoading}
        >
          <option value={NEW_CONVERSATION_VALUE}>
            {selectedAgentId.trim() ? 'New conversation' : 'Select an agent first'}
          </option>
          {conversations.map((conversation) => {
            const summary = conversation.summary?.trim();
            const label =
              summary && summary !== conversation.id
                ? `${summary} — ${conversation.id}`
                : conversation.id;
            const metadata = [
              formatConversationDate(
                conversation.lastMessageAt ?? conversation.updatedAt ?? conversation.createdAt,
              ),
              conversation.model,
            ]
              .filter(Boolean)
              .join(' • ');
            return (
              <option key={conversation.id} value={conversation.id}>
                {metadata ? `${label} — ${metadata}` : label}
              </option>
            );
          })}
        </select>
        {conversationsLoading ? (
          <span className='text-xs leading-5 text-muted'>Loading existing conversations…</span>
        ) : conversationsError ? (
          <span className='text-xs leading-5 text-[var(--color-status-error)]'>
            {conversationsError}
          </span>
        ) : (
          <span className='text-xs leading-5 text-muted'>
            New conversation is selected by default. Choose an existing one to continue it.
          </span>
        )}
      </label>
    </div>
  );
}

export function ChatTimeline({
  messages,
  activeSessionId,
  agentName,
  agentStatus = 'idle',
  partialMessage,
  showPartialMessage,
  partialReasoning = '',
  reasoningSteps = [],
  toolExecutions = [],
  cliResults = [],
  showReasoning = false,
  errorMessage,
  errorDetails,
  errorAction,
  turnStartedAt,
  turnUpdatedAt,
  turnActivityAt,
  verifyingCompletion,
  stopState,
}: ChatTimelineProps) {
  const [technicalVisibility, setTechnicalVisibility] = useState<Record<string, boolean>>({});
  const conversationKey = activeSessionId ?? 'new';
  const showTechnical = technicalVisibility[conversationKey] ?? false;
  const navigationAgentId = useAppStore((state) => state.newConversationAgentId);
  const timeline = useChatTimeline({
    messages,
    activeSessionId,
    partialReasoning,
    reasoningSteps,
    showReasoning,
    toolExecutions,
    cliResults,
    agentStatus,
  });

  const lastCommittedAssistant = [...messages]
    .reverse()
    .find((item) => item.message.type === 'assistant');
  const displayTimeline = useMemo(
    () => visibleChatEntries(timeline, showTechnical),
    [timeline, showTechnical],
  );
  const technicalCount = timeline.filter(isTechnicalHistoryEntry).length;
  const { progressTools, liveActivity, embeddedActivityIds } = useMemo(() => {
    let start = -1;
    timeline.forEach((entry, index) => {
      if (
        entry.kind === 'user' &&
        !isTechnicalMessage(entry.message as import('../../../../types').UserPromptMessage) &&
        !(
          'origin' in entry.message &&
          entry.message.origin &&
          entry.message.origin !== 'user' &&
          entry.message.origin !== 'unknown'
        )
      )
        start = index;
    });
    const current = timeline.slice(start + 1);
    const liveGroups = current.filter(
      (entry): entry is Extract<TimelineEntry, { kind: 'activity_group' }> =>
        entry.kind === 'activity_group' && entry.isLive,
    );
    const progressTools = start < 0 ? toolExecutions : current.flatMap((entry) =>
      entry.kind === 'activity_group'
        ? entry.children.flatMap((child) =>
            child.kind === 'tool'
              ? [
                  {
                    name: child.name,
                    id: child.id,
                    startedAt: child.startedAt,
                    finishedAt: child.finishedAt,
                    description: child.description,
                    input: child.input,
                    status: child.status === 'succeeded' ? ('completed' as const) : child.status,
                  },
                ]
              : [],
          )
        : [],
    );
    return {
      progressTools,
      liveActivity: liveGroups.flatMap((entry) => entry.children),
      embeddedActivityIds: new Set(liveGroups.map((entry) => entry.id)),
    };
  }, [timeline, toolExecutions]);
  const committedAssistantText =
    lastCommittedAssistant && 'content' in lastCommittedAssistant.message
      ? String((lastCommittedAssistant.message as { content?: string }).content ?? '').trim()
      : '';
  const streamingAssistantText = String(partialMessage ?? '').trim();
  const shouldRenderPartialMessage =
    showPartialMessage &&
    streamingAssistantText.length > 0 &&
    streamingAssistantText !== committedAssistantText;
  const finalEntry =
    turnStartedAt &&
    agentStatus === 'completed' &&
    displayTimeline[displayTimeline.length - 1]?.kind === 'assistant'
      ? displayTimeline[displayTimeline.length - 1]
      : undefined;
  const precedingEntries = finalEntry ? displayTimeline.slice(0, -1) : displayTimeline;

  return (
    <div className='mx-auto flex w-full min-w-0 max-w-[920px] flex-col gap-2 overflow-hidden'>
      {technicalCount > 0 ? (
        <div className='flex justify-end'>
          <button
            type='button'
            aria-pressed={showTechnical}
            onClick={() =>
              setTechnicalVisibility((current) => ({
                ...current,
                [conversationKey]: !current[conversationKey],
              }))
            }
            className='rounded-md px-2 py-1 text-[11px] text-muted hover:bg-[var(--color-surface-hover)] hover:text-ink-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]'
          >
            {showTechnical ? 'Hide technical history' : 'Show technical history'}{' '}
            <span className='tabular-nums'>({technicalCount})</span>
          </button>
        </div>
      ) : null}
      {displayTimeline.length === 0 && timeline.length > 0 && !shouldRenderPartialMessage ? (
        <p className='py-4 text-center text-xs text-muted'>
          No conversational messages in this loaded section. Load earlier messages or show technical
          history.
        </p>
      ) : timeline.length === 0 ? (
        <div className='mx-auto my-20 max-w-md px-8 py-10 text-center'>
          <div className='mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--color-accent-subtle)] text-[var(--color-accent)]'>
            <svg
              viewBox='0 0 24 24'
              className='h-6 w-6'
              fill='none'
              stroke='currentColor'
              strokeWidth='1.8'
            >
              <path d='M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z' />
            </svg>
          </div>
          <div className='text-xl font-medium text-ink-900'>
            {!activeSessionId && navigationAgentId
              ? `Hi, I'm ${agentName || 'Vera'}`
              : 'Start a conversation'}
          </div>
          <div className='mt-1.5 text-sm leading-6 text-muted'>
            Ask for work, upload files, or use slash commands. Reasoning and tool activity will stay
            compact here.
          </div>
          {!activeSessionId && !navigationAgentId ? <NewConversationAgentSelector /> : null}
        </div>
      ) : (
        precedingEntries.map((entry) =>
          embeddedActivityIds.has(entry.id) && stopState !== 'unverified' ? null : (
            <TimelineMessage key={entry.id} entry={entry} agentName={agentName} />
          ),
        )
      )}

      <TurnProgress
        key={`${conversationKey}:${turnStartedAt ?? 'pending'}`}
        sessionId={activeSessionId}
        agentName={agentName}
        status={agentStatus}
        tools={progressTools}
        activity={liveActivity}
        startedAt={turnStartedAt}
        updatedAt={turnUpdatedAt}
        activityAt={turnActivityAt}
        verifyingCompletion={verifyingCompletion}
        stopState={stopState}
      />
      {finalEntry ? (
        <TimelineMessage key={finalEntry.id} entry={finalEntry} agentName={agentName} />
      ) : null}

      {shouldRenderPartialMessage ? (
        <AssistantMessage
          key='assistant-partial'
          fallbackText={partialMessage}
          agentName={agentName}
          isStreaming
        />
      ) : null}

      {errorMessage ? (
        <div
          role='alert'
          className='flex min-w-0 items-start gap-3 rounded-2xl border border-[var(--color-status-error)]/25 bg-[var(--color-status-error)]/5 px-4 py-3 text-sm'
        >
          <svg
            viewBox='0 0 24 24'
            className='mt-0.5 h-4 w-4 shrink-0 text-[var(--color-status-error)]'
            fill='none'
            stroke='currentColor'
            strokeWidth='2'
          >
            <circle cx='12' cy='12' r='10' />
            <path d='M12 8v4M12 16h.01' />
          </svg>
          <div className='min-w-0 break-words'>
            <div className='font-medium text-[var(--color-status-error)]'>
              Couldn’t complete this request
            </div>
            {errorDetails ? <pre className='mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words text-xs text-[var(--color-status-error)] [overflow-wrap:anywhere]'>{sessionErrorDetails(errorDetails)}</pre> : null}
            <div className='mt-0.5 text-xs leading-5 text-[var(--color-status-error)]/80'>
              {errorMessage}
            </div>
            {errorAction}
          </div>
        </div>
      ) : null}
    </div>
  );
}
