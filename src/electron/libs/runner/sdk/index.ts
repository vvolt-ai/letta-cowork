import { closeIdleDesktopSdkSessions, DesktopSdkSession, type DesktopSdkSessionOptions } from './session.js';
import {desktopAppServers} from '../../../services/letta-runtime/desktop-app-server-pool.js';
export { DesktopSdkSession, getOwnedDesktopSdkSessions } from './session.js';
export type { DesktopSdkSessionOptions } from './session.js';
export function createSdkSession(agentId: string | undefined, options: DesktopSdkSessionOptions) {
  return new DesktopSdkSession({ ...options, agentId: agentId ?? options.agentId });
}
export function resumeSdkSession(conversationId: string, options: DesktopSdkSessionOptions) {
  return new DesktopSdkSession({ ...options, conversationId });
}
export async function shutdownDesktopSdkSessions(): Promise<void> {
  const { getOwnedDesktopSdkSessions } = await import('./session.js');
  desktopAppServers.suspendAdmission();
  const results = await Promise.allSettled(
    [closeIdleDesktopSdkSessions(), ...getOwnedDesktopSdkSessions().map((session) => session.detachLocal())],
  );
  const failed = results.filter(
    (result): result is PromiseRejectedResult => result.status === 'rejected',
  );
  await desktopAppServers.shutdown();
  if (failed.length) {
    throw new AggregateError(
      failed.map((result) => result.reason),
      'Some local SDK transports could not be closed.',
    );
  }
}
