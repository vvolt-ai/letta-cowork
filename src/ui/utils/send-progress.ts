import { useSyncExternalStore } from 'react';

import type { ServerEvent } from '../types';

export type SendProgress = {
  id: string;
  scope: string;
  sessionId?: string;
  phase: 'sending' | 'preparing' | 'queued' | 'unconfirmed' | 'failed';
  accepted: boolean;
};
type Entry = {
  progress: SendProgress;
  resolve: (sessionId?: string) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

/** Local intent is not SDK execution. No prompt bodies or credentials are stored. */
export class SendProgressTracker {
  constructor(private readonly waitingMs = 30000) {}
  private entries = new Map<string, Entry>();
  private listeners = new Set<() => void>();
  private newStarts = new Set<string>();
  epoch = 0;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  get = (scope: string) => this.entries.get(scope)?.progress;
  private notify() {
    for (const listener of this.listeners) listener();
  }
  hasNewStart() {
    return this.newStarts.size > 0;
  }
  release(id: string) {
    this.newStarts.delete(id);
  }
  locked(scope: string) {
    const value = this.get(scope);
    return Boolean(value && !['queued', 'failed'].includes(value.phase));
  }
  begin(scope: string, sessionId?: string) {
    if (this.locked(scope)) throw new Error('This message is still awaiting acknowledgment.');
    const previous = this.entries.get(scope);
    if (previous) clearTimeout(previous.timer);
    const id = crypto.randomUUID();
    if (!sessionId) this.newStarts.add(id);
    let resolve!: Entry['resolve'], reject!: Entry['reject'];
    const accepted = new Promise<string | undefined>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    const progress: SendProgress = { id, scope, sessionId, phase: 'sending', accepted: false };
    const timer = setTimeout(() => {
      const current = this.entries.get(scope);
      if (current?.progress.id !== id || current.progress.phase === 'queued') return;
      current.progress = { ...current.progress, phase: 'unconfirmed' };
      this.notify();
    }, this.waitingMs);
    // Node test fixtures must not stay alive solely for UI uncertainty timers.
    (timer as unknown as { unref?: () => void }).unref?.();
    this.entries.set(scope, { progress, resolve, reject, timer });
    this.notify();
    return { id, accepted, epoch: this.epoch };
  }
  fail(id: string) {
    this.transition(id, 'failed');
  }
  private transition(
    id: string,
    phase: 'preparing' | 'queued' | 'accepted' | 'failed',
    sessionId?: string,
  ) {
    const found = [...this.entries].find(([, entry]) => entry.progress.id === id);
    if (!found) return;
    const [scope, entry] = found;
    if (sessionId && entry.progress.sessionId && sessionId !== entry.progress.sessionId) return;
    if (phase === 'failed' || phase === 'accepted') {
      clearTimeout(entry.timer);
      if (phase === 'accepted') this.entries.delete(scope);
      else entry.progress = { ...entry.progress, phase: 'failed' };
      if (phase === 'accepted') entry.resolve(sessionId);
      else entry.reject(new Error('Message was not accepted. Your draft was kept.'));
    } else {
      entry.progress = {
        ...entry.progress,
        sessionId: sessionId ?? entry.progress.sessionId,
        phase,
        accepted: entry.progress.accepted || phase === 'queued',
      };
      if (phase === 'queued') entry.resolve(sessionId);
    }
    this.notify();
  }
  observe(event: ServerEvent) {
    if (event.type === 'session.sendProgress')
      this.transition(event.payload.clientRequestId, event.payload.phase, event.payload.sessionId);
    if (event.type === 'session.messageAdmission' && event.payload.clientRequestId && event.payload.state !== 'edited')
      this.transition(
        event.payload.clientRequestId,
        event.payload.state === 'queued'
          ? 'queued'
          : event.payload.state === 'dispatched'
            ? 'preparing'
            : event.payload.state === 'removed' ? 'accepted' : 'failed',
        event.payload.sessionId,
      );
    if (event.type === 'stream.user_prompt' && event.payload.clientRequestId)
      this.transition(event.payload.clientRequestId, 'accepted', event.payload.sessionId);
  }
  reset() {
    this.epoch++;
    for (const entry of this.entries.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('Conversation scope changed.'));
    }
    this.entries.clear();
    this.newStarts.clear();
    this.notify();
  }
}
export const sendProgress = new SendProgressTracker();
export function useSendProgress(scope: string) {
  return useSyncExternalStore(
    sendProgress.subscribe,
    () => sendProgress.get(scope),
    () => undefined,
  );
}
export function sendProgressLabel(value: SendProgress): string {
  if (value.phase === 'failed') return value.accepted
    ? 'Accepted request could not start. Review the outcome before retrying.'
    : 'Message was not accepted. Your draft was kept.';
  if (value.phase === 'queued') return 'Message accepted and queued…';
  if (value.phase === 'preparing') return 'Preparing your request…';
  if (value.phase === 'unconfirmed')
    return value.accepted
      ? 'Request accepted; still preparing…'
      : 'Still waiting for acknowledgment. Delivery is not confirmed; do not resend.';
  return 'Sending your message…';
}
