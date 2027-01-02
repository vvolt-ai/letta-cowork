import { executeAgentMemory } from './agent-memory-access.js';
import { nativeMemoryAccess } from '../letta-runtime/native-memory.js';
import { readWithDeadline } from '../letta-runtime/read-deadline.js';

type Checkout = { directory: string; authorize(signal: AbortSignal): Promise<void> };
const checkouts = new Map<string, Checkout>();
const key = (scope: string, agentId: string) => JSON.stringify([scope, agentId]);

/** Only runtime-verified paths enter this process-local index. It does not keep
 * file copies, scan previous native homes, launch a turn, or synchronize Git. */
export function rememberNativeMemory(
  scope: string,
  agentId: string,
  directory: string,
  authorize: Checkout['authorize'],
) {
  const id = key(scope, agentId);
  checkouts.delete(id);
  checkouts.set(id, { directory, authorize });
  const oldest = checkouts.keys().next().value;
  if (checkouts.size > 64 && oldest !== undefined) checkouts.delete(oldest);
}

export async function readNativeMemoryPanel(
  scope: string,
  agentId: string,
  assertCurrent: () => void,
) {
  const id = key(scope, agentId);
  const checkout = checkouts.get(id);
  if (!checkout) throw Error('NATIVE_MEMORY_PANEL_UNAVAILABLE');
  const guard = () => {
    assertCurrent();
    if (checkouts.get(id) !== checkout) throw Error('NATIVE_MEMORY_PANEL_SCOPE_CHANGED');
  };
  guard();
  await readWithDeadline(
    checkout.authorize,
    new AbortController().signal,
    10_000,
    'NATIVE_MEMORY_PANEL_AUTH_TIMEOUT',
  );
  guard();
  const access = nativeMemoryAccess(agentId, checkout.directory, guard);
  const listing = (await executeAgentMemory({ action: 'list', limit: 100 }, access, agentId)) as {
    files: Array<{ path: string; description?: string }>; truncated: boolean;
  };
  const files: Array<{
    path: string;
    description?: string;
    preview: string;
    category: 'system' | 'reference' | 'other';
  }> = [];
  for (const file of listing.files) {
    const read = (await executeAgentMemory(
      { action: 'read', path: file.path },
      access,
      agentId,
    )) as { content: string };
    files.push({
      path: `memory/${file.path}`,
      description: file.description,
      preview: read.content
        .replace(/^---[\s\S]*?---\s*/m, '')
        .trim()
        .slice(0, 280),
      category: file.path.startsWith('system/')
        ? 'system'
        : file.path.startsWith('reference/')
          ? 'reference'
          : 'other',
    });
  }
  guard();
  return { files, truncated: listing.truncated };
}
