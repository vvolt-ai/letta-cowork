export type CoworkConversationTarget = {
  agentId: string;
  conversationId: string;
  connectionId?: string;
};

export type CoworkConversationLink = CoworkConversationTarget & { requestId: number };

export type LinkedConversationRead = CoworkConversationTarget & {
  userId: string;
  organizationId: string;
};

export type VerifiedLinkedConversation = {
  id: string;
  agentId: string;
  lettaConnectionId: string;
  title: string;
  model?: string;
};

export type LinkedConversationError = 'sign-in' | 'unavailable';

export type LinkedConversationResult = VerifiedLinkedConversation | { error: LinkedConversationError };
