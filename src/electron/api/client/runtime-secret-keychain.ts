import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapshotNativeRuntimeEnv } from '../../services/letta-runtime/native-runtime-env.js';
import { logRuntimeSecretEvent } from './runtime-secret-cache.js';

type Scope = { server: string; userId: string; organizationId: string };
type KeychainOperation = 'store' | 'remove';
type KeychainWriter = (operation: KeychainOperation, account: string, bytes?: Buffer) => Promise<void>;
type Job = { env?: Readonly<Record<string, string>>; isCurrent?: () => boolean };

function accountFor({ server, userId, organizationId }: Scope): string | undefined {
  try {
    const url = new URL(server);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !userId || !organizationId) return;
    return createHash('sha256')
      .update(JSON.stringify([url.href.replace(/\/+$/, ''), userId, organizationId])).digest('hex');
  } catch { return undefined; }
}

function writeMacKeychain(operation: KeychainOperation, account: string, bytes?: Buffer): Promise<void> {
  const helper = fileURLToPath(new URL('../../native/cowork-runtime-keychain', import.meta.url))
    .replace(`${sep}app.asar${sep}`, `${sep}app.asar.unpacked${sep}`);
  return new Promise((resolve, reject) => {
    const child = spawn(helper, [operation, account], {
      env: {}, stdio: ['pipe', 'ignore', 'ignore'], timeout: 5_000, killSignal: 'SIGKILL',
    });
    let failed = false;
    child.on('error', () => { failed = true; });
    child.stdin.on('error', () => { failed = true; });
    child.once('close', code => {
      if (!failed && code === 0) resolve();
      else reject(Error('RUNTIME_KEYCHAIN_OPERATION_FAILED'));
    });
    child.stdin.end(bytes);
  });
}

/** Write-only replica. No runtime reads, fallback, renderer access, or handoff
 * to the listener. Serialize writes/removals so an in-flight write cannot
 * recreate an entry after logout; only the newest pending snapshot is kept. */
export class RuntimeSecretKeychain {
  private readonly jobs = new Map<string, { pending?: Job }>();

  constructor(private readonly write: KeychainWriter | undefined = process.platform === 'darwin' ? writeMacKeychain : undefined) {}

  store(scope: Scope, env: Record<string, string>, isCurrent: () => boolean): void {
    if (!this.write) return;
    const account = accountFor(scope);
    if (!account) return;
    try {
      if (!isCurrent()) return;
      if (!env || typeof env !== 'object' || Array.isArray(env) || Object.values(env).some(value => typeof value !== 'string')) {
        throw Error('RUNTIME_SECRET_ENV_INVALID');
      }
      this.enqueue(account, { env: snapshotNativeRuntimeEnv(env), isCurrent });
    } catch { logRuntimeSecretEvent('keychain_store_failed'); }
  }

  invalidate(scope: Scope): void {
    if (!this.write) return;
    const account = accountFor(scope);
    if (account) this.enqueue(account, {});
  }

  private enqueue(account: string, job: Job): void {
    const existing = this.jobs.get(account);
    if (existing) { existing.pending = job; return; }
    const entry = { pending: job };
    this.jobs.set(account, entry);
    void this.drain(account, entry);
  }

  private async drain(account: string, entry: { pending?: Job }): Promise<void> {
    try {
      while (entry.pending) {
        const { env, isCurrent } = entry.pending;
        entry.pending = undefined;
        let bytes: Buffer | undefined;
        let operation: KeychainOperation = 'remove';
        try {
          if (isCurrent && !isCurrent()) continue;
          if (env && Object.keys(env).length) {
            operation = 'store';
            bytes = Buffer.from(JSON.stringify(env), 'utf8');
            if (bytes.length > 128 * 1024) throw Error('RUNTIME_KEYCHAIN_SNAPSHOT_TOO_LARGE');
          }
          await this.write!(operation, account, bytes);
          logRuntimeSecretEvent(operation === 'store' ? 'keychain_stored' : 'keychain_removed');
        } catch {
          logRuntimeSecretEvent(operation === 'store' ? 'keychain_store_failed' : 'keychain_remove_failed');
        } finally { bytes?.fill(0); }
      }
    } finally { this.jobs.delete(account); }
  }
}
