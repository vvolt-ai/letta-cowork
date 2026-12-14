import { broadcast } from './utils.js';

/** Additive UI receipt only; never substitutes for SDK ownership or permissions. */
export function emitSendProgress(
  options: { clientRequestId?: string; sessionId?: string },
  phase: 'preparing' | 'failed',
) {
  if (!options.clientRequestId) return;
  try {
    broadcast({
      type: 'session.sendProgress',
      payload: { clientRequestId: options.clientRequestId, sessionId: options.sessionId, phase },
    });
  } catch {
    // Losing a renderer cannot prevent an otherwise authorized request.
  }
}
