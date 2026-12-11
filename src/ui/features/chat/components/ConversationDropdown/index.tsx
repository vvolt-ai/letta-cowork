export interface ConversationOption {
  id: string;
  agentId: string;
  summary?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  lastMessageAt?: string | null;
  model?: string | null;
  archived?: boolean;
}

function formatDate(timestamp?: string | null): string {
  if (!timestamp) return '';
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

/** Shared presentation extracted from StartSessionModal. Loading uses the
 * existing listLettaConversations API, not a feature-specific endpoint. */
export function ConversationDropdown({
  value,
  onChange,
  conversations,
  disabled,
  emptyValue,
  emptyLabel,
  label = 'Conversation',
}: {
  value: string;
  onChange: (id: string) => void;
  conversations: ConversationOption[];
  disabled?: boolean;
  emptyValue: string;
  emptyLabel: string;
  label?: string;
}) {
  return (
    <select
      aria-label={label}
      className='w-full min-w-0 max-w-full rounded-xl border border-ink-900/10 bg-surface-secondary px-4 py-2.5 text-sm text-ink-800 transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/20'
      value={value}
      onChange={(event) => onChange(event.target.value)}
      disabled={disabled}
    >
      <option value={emptyValue}>{emptyLabel}</option>
      {value !== emptyValue && !conversations.some((row) => row.id === value) && (
        <option value={value}>{value} — verify access</option>
      )}
      {conversations.map((conversation) => {
        const summary = conversation.summary?.trim();
        const name =
          summary && summary !== conversation.id
            ? `${summary} — ${conversation.id}`
            : conversation.id;
        const meta = [
          formatDate(
            conversation.lastMessageAt ?? conversation.updatedAt ?? conversation.createdAt,
          ),
          conversation.model,
        ]
          .filter(Boolean)
          .join(' • ');
        return (
          <option key={conversation.id} value={conversation.id}>
            {meta ? `${name} — ${meta}` : name}
          </option>
        );
      })}
    </select>
  );
}
