import { setTimeout as delay } from 'node:timers/promises';

const maxWaitMs = 2_000;

function isGitRead(method: string, url: URL): boolean {
  if (method === 'GET' && url.pathname.endsWith('/info/refs')) {
    return url.search === '?service=git-upload-pack';
  }
  return method === 'POST' && url.pathname.endsWith('/git-upload-pack') && !url.search;
}

function retryWaitMs(value: string | null): number | undefined {
  if (value === null) return 1_000;
  if (!/^\d+$|^[a-z]{3,9}[, ]/i.test(value)) return undefined;
  const ms = /^\d+$/.test(value) ? Number(value) * 1_000 : Date.parse(value) - Date.now();
  if (!Number.isFinite(ms) || ms > maxWaitMs) return undefined;
  return Math.max(0, ms);
}

/** Clone/fetch negotiation is read-only even when Git uses POST. Never replay
 * receive-pack, normal API calls, or a request after its scope has ended. */
export async function fetchNativeGit(
  url: URL,
  method: string,
  signal: AbortSignal,
  request: () => Promise<Response>,
): Promise<Response> {
  const first = await request();
  if (first.status !== 429 || !isGitRead(method, url)) return first;
  const ms = retryWaitMs(first.headers.get('retry-after'));
  if (ms === undefined) return first;

  await first.body?.cancel().catch(() => undefined);
  if (ms > 0) await delay(ms, undefined, { signal });
  signal.throwIfAborted();
  return request();
}
