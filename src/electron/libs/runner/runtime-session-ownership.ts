import { getOwnedDesktopSdkSessions } from './sdk/session.js';
import type { RunnerLettaSession } from './types.js';

const aliases = new WeakMap<object, RunnerLettaSession>();
const serverSessions = new Set<RunnerLettaSession>();
/** Preserve one public controller identity when asynchronous dispatch wraps a
 * native session; do not mistake its internal delegate for another owner. */
export function bindRuntimeSessionOwner(native: object, owner: RunnerLettaSession): void {
  aliases.set(native, owner);
}
export function registerServerSession(session: RunnerLettaSession): void {
  serverSessions.add(session);
}
export function releaseServerSession(session: RunnerLettaSession): void {
  serverSessions.delete(session);
}
export function getOwnedRuntimeSessions(conversationId?: string): RunnerLettaSession[] {
  const native = getOwnedDesktopSdkSessions(conversationId).map((s) => aliases.get(s) || s);
  return [
    ...new Set([
      ...native,
      ...[...serverSessions]
        .filter((s) => !conversationId || s.conversationId === conversationId)
        .map((s) => aliases.get(s) || s),
    ]),
  ];
}
