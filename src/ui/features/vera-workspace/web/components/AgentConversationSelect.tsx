import { useEffect, useMemo, useState } from 'react';
import { useWorkspaceApi } from '../api';
import type { LettaAgent } from '../types';
import { extractAgentList } from '../utils';
import { SearchableAgentSelect } from './SearchableAgentSelect';

export type LettaConversation = {
  id: string;
  name?: string | null;
  summary?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type AgentConversationSelectProps = {
  agentId: string;
  conversationId: string;
  onAgentChange: (agentId: string) => void;
  onConversationChange: (conversationId: string) => void;
  agents?: LettaAgent[];
  required?: boolean;
  invalid?: boolean;
  disabled?: boolean;
  newConversationLabel?: string;
  hint?: string;
};

export function AgentConversationSelect({
  agentId,
  conversationId,
  onAgentChange,
  onConversationChange,
  agents: providedAgents,
  required = false,
  invalid = false,
  disabled = false,
  newConversationLabel = 'Start a new conversation',
  hint,
}: AgentConversationSelectProps) {
  const { api } = useWorkspaceApi();
  const [loadedAgents, setLoadedAgents] = useState<LettaAgent[]>([]);
  const [agentLoading, setAgentLoading] = useState(providedAgents === undefined);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [conversations, setConversations] = useState<LettaConversation[]>([]);
  const [conversationLoading, setConversationLoading] = useState(false);
  const [conversationError, setConversationError] = useState<string | null>(null);
  const agents = providedAgents ?? loadedAgents;

  useEffect(() => {
    if (providedAgents !== undefined) return;
    let cancelled = false;
    setAgentLoading(true);
    setAgentError(null);
    api<unknown>('/letta/agents?all=true&limit=100')
      .then((result) => {
        if (!cancelled) setLoadedAgents(extractAgentList(result));
      })
      .catch((error) => {
        if (!cancelled) setAgentError(error instanceof Error ? error.message : 'Failed to load agents');
      })
      .finally(() => {
        if (!cancelled) setAgentLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [providedAgents]);

  useEffect(() => {
    let cancelled = false;
    setConversations([]);
    setConversationError(null);

    if (!agentId) {
      setConversationLoading(false);
      return;
    }

    setConversationLoading(true);
    api<unknown>(
      `/letta/conversations?agent_id=${encodeURIComponent(agentId)}&limit=50&order_by=created_at&order=desc`,
    )
      .then((result) => {
        if (!cancelled) setConversations(normalizeConversations(result));
      })
      .catch((error) => {
        if (!cancelled) {
          setConversationError(error instanceof Error ? error.message : 'Failed to load conversations');
        }
      })
      .finally(() => {
        if (!cancelled) setConversationLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [agentId]);

  const selectedConversationMissing = useMemo(
    () => Boolean(conversationId && !conversations.some((conversation) => conversation.id === conversationId)),
    [conversationId, conversations],
  );

  function selectAgent(nextAgentId: string) {
    onAgentChange(nextAgentId);
    if (conversationId) onConversationChange('');
  }

  const status = !agentId
    ? agentLoading
      ? 'Loading agents…'
      : agentError
        ? `Could not load agents: ${agentError}`
        : 'Select an agent to load its conversations.'
    : conversationLoading
      ? 'Loading conversations…'
      : conversationError
        ? `Could not load conversations: ${conversationError}`
        : hint || 'Choose an existing conversation or start a new one.';

  return (
    <div className="agentConversationSelect">
      <div className="twoCols">
        <label>
          Agent
          <SearchableAgentSelect
            agents={agents}
            value={agentId}
            required={required}
            invalid={invalid}
            disabled={disabled || agentLoading}
            onChange={selectAgent}
          />
        </label>
        <label>
          Conversation
          <select
            value={conversationId}
            disabled={disabled || !agentId || conversationLoading}
            onChange={(event) => onConversationChange(event.target.value)}
          >
            <option value="">{newConversationLabel}</option>
            {selectedConversationMissing ? <option value={conversationId}>Current: {conversationId}</option> : null}
            {conversations.map((conversation) => (
              <option key={conversation.id} value={conversation.id}>
                {formatConversationOption(conversation)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <span className={`fieldHint${agentError || conversationError ? ' warning' : ''}`}>{status}</span>
    </div>
  );
}

function normalizeConversations(value: unknown): LettaConversation[] {
  const candidates = Array.isArray(value)
    ? value
    : Array.isArray((value as { data?: unknown[] })?.data)
      ? (value as { data: unknown[] }).data
      : Array.isArray((value as { conversations?: unknown[] })?.conversations)
        ? (value as { conversations: unknown[] }).conversations
        : Array.isArray((value as { items?: unknown[] })?.items)
          ? (value as { items: unknown[] }).items
          : [];

  return candidates
    .map((item) => item as Partial<LettaConversation>)
    .filter((item): item is LettaConversation => Boolean(item.id));
}

function formatConversationOption(conversation: LettaConversation) {
  const label = conversation.name || conversation.summary || conversation.id;
  const timestamp = conversation.updated_at || conversation.updatedAt || conversation.created_at || conversation.createdAt;
  if (!timestamp) return label;
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return label;
  return `${label} · ${date.toLocaleString()}`;
}
