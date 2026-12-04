import { useAppStore } from '../../store/useAppStore';

import type { EmailBinding } from '../../../electron/api/endpoints/email-binding';

/** Register an already verified organization-default binding; never send a turn. */
export function openEmailConversation(binding: EmailBinding, title: string): void {
  const state = useAppStore.getState();
  const existing = state.sessions[binding.conversationId];
  if (existing && (existing.agentId !== binding.agentId || existing.lettaConnectionId)) {
    throw Error(
      'This local conversation has a different agent or connection. No session was overwritten.',
    );
  }
  state.openExistingConversation({
    id: binding.conversationId,
    agentId: binding.agentId,
    lettaConnectionId: undefined,
    title: existing?.title || title,
    model: existing?.model,
    createdAt: existing?.createdAt,
    updatedAt: existing?.updatedAt,
  });
}
