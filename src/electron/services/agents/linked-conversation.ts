import { listLettaConnections } from './index.js';
import { getVeraCoworkApiClient } from '../../api/index.js';
import { isCoworkConversationTarget } from '../../main/conversation-links.js';
import { createLettaRuntimeClient, ORGANIZATION_DEFAULT_LETTA_CONNECTION, veraRuntimeActorIdentity } from '../letta-runtime/index.js';

import type { LinkedConversationRead, LinkedConversationResult } from '../../../shared/cowork-conversation-link.js';

/** The URL selects the normal desktop chat; no model call or write on open. */
export async function readLinkedConversation(input: LinkedConversationRead): Promise<LinkedConversationResult> {
  if (!isCoworkConversationTarget(input)) return { error: 'unavailable' };
  const api = getVeraCoworkApiClient();
  const actor = veraRuntimeActorIdentity(api);
  const isCurrent = () => Boolean(api.accessToken && api.currentUser?.id === input.userId &&
    api.currentUser?.organizationId === input.organizationId &&
    getVeraCoworkApiClient() === api && veraRuntimeActorIdentity(api) === actor);
  if (!isCurrent()) return { error: 'sign-in' };
  try {
    const connectionId = input.connectionId ?? (await listLettaConnections())
      .find(connection => connection.scope === 'organization' && connection.isDefault)?.id ?? ORGANIZATION_DEFAULT_LETTA_CONNECTION;
    if (!isCurrent()) return { error: 'sign-in' };
    const client = createLettaRuntimeClient(connectionId);
    const chat = await client.conversations.retrieve(input.conversationId, { signal: AbortSignal.timeout(15_000), maxRetries: 0 });
    if (!isCurrent()) return { error: 'sign-in' };
    if (chat.id !== input.conversationId || chat.agent_id !== input.agentId) return { error: 'unavailable' };
    const title = chat.summary?.trim() || 'Conversation';
    return { id: chat.id, agentId: chat.agent_id, lettaConnectionId: connectionId, title, model: chat.model ?? undefined };
  } catch (error) {
    const status = (error as { status?: unknown } | null)?.status;
    if (!isCurrent() || status === 401) return { error: 'sign-in' };
    return { error: 'unavailable' };
  }
}
