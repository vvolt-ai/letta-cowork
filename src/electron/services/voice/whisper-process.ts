import { spawn, type ChildProcessByStdio } from 'node:child_process';

import type { Readable, Writable } from 'node:stream';

const MAX_SAMPLES = 13 * 16_000;
const MAX_REPLY_BYTES = 8192;

/** One model context, one in-flight clip, no files or network carrying audio. */
export class WhisperProcess {
  readonly ready: Promise<string>;
  private readonly child: ChildProcessByStdio<Writable, Readable, null>;
  private pending?: { resolve: (text: string) => void; reject: (error: Error) => void; timer: NodeJS.Timeout };
  private output: Buffer = Buffer.alloc(0);
  private closed = false;

  constructor(helper: string, model: string) {
    this.child = spawn(helper, [model], { stdio: ['pipe', 'pipe', 'ignore'], env: { LANG: 'en_US.UTF-8' } });
    this.ready = this.waitForPacket(45_000).then(text => {
      if (text !== '') { this.close(); throw Error('Invalid whisper.cpp ready receipt.'); }
      return text;
    });
    this.child.on('error', () => this.close());
    this.child.on('exit', () => this.close());
    this.child.stdin.on('error', () => this.close());
    this.child.stdout.on('error', () => this.close());
    this.child.stdout.on('data', (chunk: Buffer) => this.receive(chunk));
  }

  async transcribe(samples: unknown): Promise<string> {
    if (!(samples instanceof Float32Array) || !samples.length || samples.length > MAX_SAMPLES)
      throw Error('Invalid microphone samples.');
    if (this.closed || this.pending) throw Error('whisper.cpp is busy or stopped.');
    const packet = Buffer.allocUnsafe(4 + samples.byteLength);
    packet.writeUInt32LE(samples.length);
    Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength).copy(packet, 4);
    const reply = this.waitForPacket(25_000);
    this.child.stdin.write(packet);
    return reply;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.child.kill('SIGKILL');
    this.output = Buffer.alloc(0);
    const pending = this.takePending();
    pending?.reject(Error('whisper.cpp stopped or failed.'));
  }

  private takePending() {
    const pending = this.pending;
    this.pending = undefined;
    if (pending) clearTimeout(pending.timer);
    return pending;
  }

  private waitForPacket(timeout: number) {
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => this.close(), timeout);
      this.pending = { resolve, reject, timer };
    });
  }

  private receive(chunk: Buffer) {
    if (this.closed) return;
    if (!this.pending || this.output.length + chunk.length > MAX_REPLY_BYTES + 4) { this.close(); return; }
    this.output = Buffer.concat([this.output, chunk]);
    if (this.output.length < 4) return;
    const length = this.output.readUInt32LE();
    if (length > MAX_REPLY_BYTES || this.output.length > length + 4) { this.close(); return; }
    if (this.output.length !== length + 4) return;
    const text = this.output.toString('utf8', 4);
    this.output = Buffer.alloc(0);
    this.takePending()?.resolve(text);
  }
}
