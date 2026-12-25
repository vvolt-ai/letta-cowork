import { sendProgress } from './send-progress';
import { composerDraftKey, useAppStore } from '../store/useAppStore';

import type { ClientEvent } from '../types';

type PromptEvent = Extract<
  ClientEvent,
  { type: 'session.start' | 'session.continue' | 'session.stopAndContinue' }
>;
/** Await admission, not an entire agent turn. A timeout is never a retry receipt. */
export async function sendPrompt(
  send: (event: ClientEvent) => void,
  event: PromptEvent,
  scope = composerDraftKey(useAppStore.getState()),
  options?: { preserveDraft?: boolean; onRequest?: (id: string) => void },
) {
  const state = useAppStore.getState();
  const draft =
    scope === composerDraftKey(state) ? state.prompt : (state.composerDrafts[scope] ?? '');
  const revision = state.composerDraftRevisions[scope] ?? 0;
  const sessionId = event.type === 'session.start' ? undefined : event.payload.sessionId;
  const request = sendProgress.begin(scope, sessionId);
  try {
    options?.onRequest?.(request.id);
    send({ ...event, payload: { ...event.payload, clientRequestId: request.id } } as PromptEvent);
  } catch {
    sendProgress.fail(request.id);
  }
  try {
    const acceptedSessionId = await request.accepted;
    if (request.epoch !== sendProgress.epoch) throw new Error('Conversation scope changed.');
    if (!options?.preserveDraft || event.type === 'session.start') useAppStore
      .getState()
      .acknowledgeComposer(
        scope,
        options?.preserveDraft ? -1 : revision,
        draft,
        event.type === 'session.start' ? acceptedSessionId : undefined,
      );
  } catch (error) {
    if (request.epoch === sendProgress.epoch && composerDraftKey(useAppStore.getState()) === scope)
      useAppStore.getState().setGlobalError('Message was not accepted. Your draft was kept.');
    if (request.epoch === sendProgress.epoch && event.type === 'session.start')
      useAppStore.getState().setPendingStart(false);
    throw error;
  } finally {
    sendProgress.release(request.id);
  }
}
