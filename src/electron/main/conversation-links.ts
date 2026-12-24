import type { CoworkConversationLink, CoworkConversationTarget } from '../../shared/cowork-conversation-link.js';

export const CONVERSATION_LINK_SCHEME = 'veracowork';
const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const agent = new RegExp(`^(?:agent-)?${uuid}$`, 'i');
const conversation = new RegExp(`^(?:(?:conv|conversation)-)?${uuid}$`, 'i');
const connection = new RegExp(`^${uuid}$`, 'i');

export function isCoworkConversationTarget(value: unknown): value is CoworkConversationTarget {
  if (!value || typeof value !== 'object') return false;
  const target = value as Partial<CoworkConversationTarget>;
  return typeof target.agentId === 'string' && agent.test(target.agentId) &&
    typeof target.conversationId === 'string' && conversation.test(target.conversationId) &&
    (target.connectionId === undefined || typeof target.connectionId === 'string' && connection.test(target.connectionId));
}

export function parseCoworkConversationLink(url: unknown): CoworkConversationTarget | undefined {
  if (typeof url !== 'string' || url.length > 512 || /[\s\\#]/.test(url) ||
    !/^veracowork:\/\/open-conversation\/?\?/i.test(url)) return;
  let parsed: URL;
  try { parsed = new URL(url); } catch { return; }
  const keys = new Set(['agentId', 'conversationId', 'connectionId']);
  for (const name of parsed.searchParams.keys()) {
    if (!keys.delete(name)) return; // Unknown or repeated parameter.
  }
  const target = {
    agentId: parsed.searchParams.get('agentId'),
    conversationId: parsed.searchParams.get('conversationId'),
    connectionId: parsed.searchParams.get('connectionId') ?? undefined,
  };
  if (isCoworkConversationTarget(target)) return target;
}

/** Keep at most one in-memory request until the signed-in renderer can pull it. */
export class CoworkConversationInbox {
  private pending?: CoworkConversationLink;
  private sequence = 0;

  receive(values: readonly string[]): boolean {
    for (const value of values) {
      const target = parseCoworkConversationLink(value);
      if (!target) continue;
      this.pending = { ...target, requestId: ++this.sequence };
      return true;
    }
    return false;
  }

  take(): CoworkConversationLink | undefined {
    const link = this.pending;
    this.pending = undefined;
    return link;
  }
}
