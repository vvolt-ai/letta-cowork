import { normalizeWorkerPacket } from './native-worker-progress.cjs';

import type { OwnedWorkerActivity, WorkerActivityPacket } from '../../../shared/worker-activity.js';

interface Observer {
  agentId: string;
  conversationId: string;
  parentToolCallId: string;
  clientRunId: string;
  lettaConnectionId?: string;
  assertCurrent(): void;
  emit(event: OwnedWorkerActivity): void;
}
interface Registration extends Observer {
  at: number;
  tasks: Map<string, WorkerActivityPacket>;
}
const key = (p: Pick<WorkerActivityPacket, 'agentId' | 'conversationId' | 'parentToolCallId'>) =>
  JSON.stringify([p.agentId, p.conversationId, p.parentToolCallId]);
/** Read-only subscriptions, separate from runtime ownership, Stop authority and pool fences. */
export class WorkerProgressRouter {
  private readonly observers = new Map<string, Registration>();
  private readonly settled = new Map<string, number>();
  private pending: Array<{ packet: WorkerActivityPacket; receivedAt: number }> = [];
  private closed = false;
  constructor(private readonly now = Date.now) {}
  authorize(owner: Observer): void {
    if (
      this.closed ||
      ![owner.clientRunId, owner.agentId, owner.conversationId, owner.parentToolCallId].every(
        (value) => /^[A-Za-z0-9_.:-]{1,180}$/.test(value),
      )
    )
      return;
    owner.assertCurrent();
    this.prune();
    const id = key(owner),
      previous = this.observers.get(id);
    if (previous || this.settled.has(id) || this.observers.size >= 128) return;
    this.observers.set(id, { ...owner, at: this.now(), tasks: new Map() });
    const ready = this.pending.filter((p) => key(p.packet) === id);
    this.pending = this.pending.filter((p) => key(p.packet) !== id);
    for (const { packet } of ready) this.deliver(packet);
  }
  receive(input: unknown): void {
    if (this.closed) return;
    const packet = normalizeWorkerPacket(input);
    if (!packet || packet.at > this.now() + 5000 || packet.at < this.now() - 3600000) return;
    this.prune();
    if (this.settled.has(key(packet))) return;
    if (this.observers.has(key(packet))) this.deliver(packet);
    else {
      if (this.pending.length >= 128) this.pending.shift();
      this.pending.push({ packet, receivedAt: this.now() });
    }
  }
  private deliver(packet: WorkerActivityPacket): void {
    const owner = this.observers.get(key(packet));
    if (!owner) return;
    try {
      owner.assertCurrent();
      const previous = owner.tasks.get(packet.workerId);
      if (
        previous &&
        (packet.seq <= previous.seq ||
          previous.state === 'completed' ||
          previous.state === 'failed')
      )
        return;
      if (owner.tasks.size >= 16 && !previous) return;
      const stored = {
        ...packet,
        ...(previous?.state && packet.kind !== 'state' ? { state: previous.state } : {}),
      };
      owner.tasks.set(packet.workerId, stored);
      owner.at = this.now();
      owner.emit({
        ...packet,
        clientRunId: owner.clientRunId,
        lettaConnectionId: owner.lettaConnectionId,
      });
      if ([...owner.tasks.values()].every((p) => p.state === 'completed' || p.state === 'failed')) {
        this.observers.delete(key(packet));
        this.settled.set(key(packet), this.now());
        if (this.settled.size > 512) {
          const oldest = this.settled.keys().next().value;
          if (oldest) this.settled.delete(oldest);
        }
      }
    } catch {
      this.observers.delete(key(packet));
    }
  }
  private prune(): void {
    const now = this.now();
    this.pending = this.pending.filter((p) => now - p.receivedAt < 30000);
    for (const [id, at] of this.settled) if (now - at > 3600000) this.settled.delete(id);
    for (const [id, owner] of this.observers)
      if (now - owner.at > 3600000) {
        this.unavailable(owner);
        this.observers.delete(id);
      }
  }
  private unavailable(owner: Registration): void {
    for (const packet of owner.tasks.values())
      if (packet.state !== 'completed' && packet.state !== 'failed') {
        try {
          owner.assertCurrent();
          owner.emit({
            ...packet,
            kind: 'channel_closed',
            seq: packet.seq + 1,
            at: this.now(),
            clientRunId: owner.clientRunId,
            lettaConnectionId: owner.lettaConnectionId,
          });
        } catch {
          /* Never disclose after an account switch or revive execution ownership. */
        }
      }
  }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const owner of this.observers.values()) this.unavailable(owner);
    this.observers.clear();
    this.settled.clear();
    this.pending = [];
  }
}

/** A separate owned pipe, never stdout/stderr scraping. Oversized records are discarded. */
export function workerProgressDecoder(emit: (value: unknown) => void) {
  let line = '',
    discard = false;
  return (chunk: Buffer | string) => {
    for (const part of String(chunk).split(/(?<=\n)/)) {
      if (!discard) line += part;
      if (line.length > 4096) {
        line = '';
        discard = true;
      }
      if (part.endsWith('\n')) {
        if (!discard) {
          try {
            const packet = normalizeWorkerPacket(JSON.parse(line));
            if (packet) emit(packet);
          } catch {
            /* Malformed progress has no authority. */
          }
        }
        line = '';
        discard = false;
      }
    }
  };
}
