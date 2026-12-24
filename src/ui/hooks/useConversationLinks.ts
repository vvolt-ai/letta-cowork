import { useEffect, useRef } from 'react';

import type { CoworkConversationLink, VerifiedLinkedConversation } from '../../shared/cowork-conversation-link';

export function useConversationLinks({ userId, organizationId, onOpen, onError }: {
  userId: string;
  organizationId: string;
  onOpen: (chat: VerifiedLinkedConversation) => boolean;
  onError: (message: string) => void;
}) {
  const initialPull = useRef<Promise<CoworkConversationLink | undefined> | null>(null);

  useEffect(() => {
    const bridge = window.electron;
    if (!bridge?.onConversationLink || !bridge.takeConversationLink || !bridge.readLinkedConversation) return;
    let active = true;
    let latest = 0;
    const pull = () => bridge.takeConversationLink().catch(() => undefined);
    const deliver = async (link?: CoworkConversationLink) => {
      if (!active || !link || link.requestId <= latest) return;
      latest = link.requestId;
      const { agentId, conversationId, connectionId } = link;
      const result = await bridge.readLinkedConversation({ userId, organizationId, agentId, conversationId, connectionId })
        .catch(() => ({ error: 'unavailable' } as const));
      if (!active || latest !== link.requestId) return;
      if ('error' in result || !onOpen(result)) {
        onError('error' in result && result.error === 'sign-in'
          ? 'Sign in to the intended Cowork workspace and reopen the link.'
          : 'Could not open this conversation in Cowork. Check the workspace or use CHAT in Zoho.');
      }
    };
    const unsubscribe = bridge.onConversationLink(() => { void pull().then(deliver); });
    // Cold links can arrive before sign-in; React strict mode must not lose the destructive read.
    initialPull.current ??= pull();
    void initialPull.current.then(deliver);
    return () => { active = false; unsubscribe(); };
  }, [userId, organizationId, onOpen, onError]);
}

export function ConversationLinkListener(props: Parameters<typeof useConversationLinks>[0]) {
  useConversationLinks(props);
  return null;
}
