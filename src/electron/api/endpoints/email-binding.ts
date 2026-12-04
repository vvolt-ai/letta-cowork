/** Exact binding reads. Missing is not interchangeable with failed verification. */
export type EmailBinding = { agentId: string; conversationId: string };
export type EmailBindingResult =
  | { status: 'found'; binding: EmailBinding }
  | { status: 'missing' }
  | { status: 'error'; message: string };

interface BindingClient {
  readonly authContextRevision: number;
  request<T>(path: string): Promise<T>;
}

function isMissingRecord(error: unknown): boolean {
  const failure = error as { httpStatus?: number; message?: string };
  if (failure?.httpStatus !== 404 || typeof failure.message !== 'string') return false;
  try {
    const body = JSON.parse(failure.message.slice(failure.message.indexOf(' - ') + 3));
    return body.message === 'Processed email not found';
  } catch {
    return false;
  }
}

export async function readEmailBinding(
  client: BindingClient,
  accountId: string,
  folderId: string,
  messageId: string,
  verify = false,
): Promise<EmailBindingResult> {
  if ([accountId, folderId, messageId].some((id) => typeof id !== 'string' || !id.trim())) {
    return { status: 'error', message: 'An exact mailbox and message identity is required.' };
  }
  const revision = client.authContextRevision;
  const current = () => {
    if (revision !== client.authContextRevision) throw Error('Authentication context changed');
  };
  let record: { messageId?: string; conversationId?: string; agentId?: string };
  try {
    record = await client.request(
      `/channels/email/processed-ids/${[accountId, folderId, messageId].map(encodeURIComponent).join('/')}`,
    );
    current();
  } catch (error) {
    if (revision === client.authContextRevision && isMissingRecord(error))
      return { status: 'missing' };
    return {
      status: 'error',
      message: 'Could not check the saved email conversation. Refresh to retry; do not resend.',
    };
  }
  if (
    !record ||
    (record.messageId !== undefined && record.messageId !== messageId) ||
    typeof record.agentId !== 'string' ||
    !record.agentId.trim() ||
    typeof record.conversationId !== 'string' ||
    !record.conversationId.trim() ||
    record.conversationId === 'skipped'
  ) {
    return {
      status: 'error',
      message: 'The saved email record has no complete agent/conversation binding.',
    };
  }
  const binding = { agentId: record.agentId, conversationId: record.conversationId };
  if (verify) {
    try {
      // Registry bindings use Vera's organization default, not a picker account.
      const conversation = await client.request<{ id?: string; agent_id?: string }>(
        `/letta/conversations/${encodeURIComponent(binding.conversationId)}`,
      );
      current();
      if (conversation?.id !== binding.conversationId || conversation.agent_id !== binding.agentId)
        throw Error('Binding mismatch');
    } catch {
      return {
        status: 'error',
        message: 'The saved agent/conversation could not be verified. No replacement was created.',
      };
    }
  }
  return { status: 'found', binding };
}
