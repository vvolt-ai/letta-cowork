import type { LettaRemoteState } from './types.js';

export type LettaRemoteTarget = Readonly<{ owner: string; name: string }>;
export type LettaListenerFailure =
  | 'spawn-failed'
  | 'sign-in-failed'
  | 'cloud-registration-failed'
  | 'cloud-startup-failed'
  | 'cloud-connection-lost';
export type LettaListenerProbe =
  | 'online'
  | 'listener-not-ready'
  | 'listener-log-unavailable'
  | 'credentials-missing'
  | 'credentials-not-private'
  | 'credentials-unreadable'
  | 'cloud-auth-rejected'
  | 'cloud-lease-unconfirmed'
  | 'cloud-check-failed';
export interface OwnedLettaListener {
  exited: Promise<LettaListenerFailure | void>;
  stop(): boolean;
  probe(signal: AbortSignal): Promise<LettaListenerProbe>;
}

export type LettaSignInUpdate = { status: 'pending'; userCode?: string } | { status: 'complete' };
type Launch = (target: LettaRemoteTarget, signal: AbortSignal, signIn: (update: LettaSignInUpdate) => void) => Promise<OwnedLettaListener>;
type Attempt = {
  target: LettaRemoteTarget;
  abort: AbortController;
  ready: Promise<void>;
  listener?: OwnedLettaListener;
  timer?: ReturnType<typeof setTimeout>;
  stopTimer?: ReturnType<typeof setTimeout>;
  startedAt: number;
};

function launchFailureMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.message === 'LETTA_REMOTE_PROFILE_NOT_PRIVATE') return 'Letta Remote requires a private listener profile. Cowork did not change existing permissions.';
    if (error.message === 'LETTA_REMOTE_WINDOWS_ACL_TIMEOUT') return 'Windows did not verify the Letta Remote profile permissions in time. Retry to reconnect.';
    if (error.message === 'LETTA_REMOTE_WINDOWS_ACL_CHECK_FAILED') return 'Windows could not verify the Letta Remote profile permissions. The listener was not started.';
  }
  return 'Could not start the bundled Letta listener.';
}

const listenerFailureMessages: Record<LettaListenerFailure, string> = {
  'spawn-failed': 'Could not launch the bundled Letta listener.',
  'sign-in-failed': 'The Letta listener could not complete sign-in. Reconnect Letta and finish the browser sign-in again.',
  'cloud-registration-failed': 'The Letta listener could not register this computer with Letta Cloud. Check this computer’s network connection and retry.',
  'cloud-startup-failed': 'The Letta listener could not finish starting its connection to Letta Cloud. Reconnect Letta to retry.',
  'cloud-connection-lost': 'The Letta listener lost its connection to Letta Cloud. Reconnect Letta to retry.',
};

const probeMessages: Record<Exclude<LettaListenerProbe, 'online'>, string> = {
  'listener-not-ready': 'The Letta listener has not confirmed a connection to Letta Cloud.',
  'listener-log-unavailable': 'Cowork could not read the Letta listener’s connection status.',
  'credentials-missing': 'Cowork could not find the Letta Cloud sign-in needed to verify this computer. Reconnect Letta to retry.',
  'credentials-not-private': 'Cowork could not use the Letta sign-in file because its permissions are not private.',
  'credentials-unreadable': 'Cowork could not verify the Letta sign-in file. Reconnect Letta to retry.',
  'cloud-auth-rejected': 'Letta Cloud rejected the saved sign-in for this computer.',
  'cloud-lease-unconfirmed': 'Letta Cloud did not confirm this listener’s current connection.',
  'cloud-check-failed': 'Cowork could not check this computer’s status with Letta Cloud. Check the network and retry.',
};

/** Keep ownership until the exact child exits. A UI toggle or kill request is not an exit receipt. */
export class LettaRemoteController {
  private desired?: LettaRemoteTarget;
  private attempt?: Attempt;
  private state: LettaRemoteState = { status: 'disabled' };

  constructor(private launch: Launch, private changed: () => void, private pollMs = 15_000, private stopMs = 4_000) {}

  getState(): LettaRemoteState { return { ...this.state }; }

  setTarget(target?: LettaRemoteTarget, retry = false): void {
    const same = this.desired?.owner === target?.owner && this.desired?.name === target?.name;
    this.desired = target;
    if (same && !retry) return;
    if (this.attempt && !this.attempt.abort.signal.aborted) {
      const attempt = this.attempt;
      attempt.abort.abort();
      clearTimeout(attempt.timer);
      this.update('stopping');
      if (attempt.listener) this.requestStop(attempt);
      return;
    }
    if (!this.attempt) this.startDesired();
  }

  async shutdown(): Promise<void> {
    this.setTarget();
    const attempt = this.attempt;
    if (!attempt) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        attempt.ready.then(() => attempt.listener?.exited),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(Error('LETTA_LISTENER_STOP_UNVERIFIED')), this.stopMs); }),
      ]);
    } finally { clearTimeout(timer); }
  }

  private update(status: LettaRemoteState['status'], message?: string, userCode?: string): void {
    if (this.state.status === status && this.state.message === message && this.state.userCode === userCode) return;
    this.state = { status, ...(message ? { message } : {}), ...(userCode ? { userCode } : {}) };
    this.changed();
  }

  private startDesired(): void {
    if (!this.desired) { this.update('disabled'); return; }
    const attempt: Attempt = { target: this.desired, abort: new AbortController(), ready: Promise.resolve(), startedAt: Date.now() };
    this.attempt = attempt;
    this.update('connecting');
    attempt.ready = Promise.resolve().then(() => this.launch(attempt.target, attempt.abort.signal, update => {
      if (this.attempt !== attempt || attempt.abort.signal.aborted) return;
      if (update.status === 'pending') this.update('sign-in-required', undefined, update.userCode);
      else {
        attempt.startedAt = Date.now();
        this.update('connecting');
      }
    })).then(listener => {
      attempt.listener = listener;
      void listener.exited.then(
        failure => this.finish(attempt, failure ? listenerFailureMessages[failure] : undefined),
        () => this.finish(attempt),
      );
      if (attempt.abort.signal.aborted) { this.requestStop(attempt); return; }
      attempt.timer = setTimeout(() => void this.verify(attempt), Math.min(this.pollMs, 1_000));
    }, error => this.finish(attempt, launchFailureMessage(error)));
  }

  private requestStop(attempt: Attempt): void {
    const signalled = attempt.listener?.stop();
    if (!signalled) this.update('stopping', 'Could not signal the Letta listener. Waiting for it to exit.');
    attempt.stopTimer = setTimeout(() => {
      if (this.attempt === attempt) this.update('stopping', 'Letta listener exit is not confirmed. No replacement started.');
    }, this.stopMs);
  }

  private finish(attempt: Attempt, launchFailure?: string): void {
    if (this.attempt !== attempt) return;
    clearTimeout(attempt.timer);
    clearTimeout(attempt.stopTimer);
    const intentional = attempt.abort.signal.aborted;
    attempt.abort.abort();
    this.attempt = undefined;
    if (intentional) this.startDesired();
    else this.update('error', launchFailure ?? 'The Letta listener exited. Retry to reconnect.');
  }

  private async verify(attempt: Attempt): Promise<void> {
    const signal = attempt.abort.signal;
    if (this.attempt !== attempt || signal.aborted || !attempt.listener) return;
    const result = await attempt.listener.probe(signal).catch(() => 'cloud-check-failed' as const);
    if (this.attempt !== attempt || signal.aborted) return;
    if (result === 'online') this.update('online');
    else if (this.state.status === 'online' || this.state.status === 'offline' ||
      (this.state.status === 'connecting' && Date.now() - attempt.startedAt >= 45_000)) this.update('offline', probeMessages[result]);
    attempt.timer = setTimeout(() => void this.verify(attempt), this.pollMs);
  }
}
