import type { AgentMemorySnapshot } from './scoped-memory.js';

/** Brief per-request status, not a sync/publication or compiled-memory receipt.
 * Full paths/revisions remain available through the unchanged AgentMemory tool. */
export function formatMemoryNotice(snapshot: AgentMemorySnapshot): string {
  const status = `Local memory: ${snapshot.state}; shared discovery: ${snapshot.sharedDiscovery}; repositories: ${snapshot.repositories.length}.`;
  if (snapshot.state === 'disabled') {
    return `<agent_memory>\n${status}\nMemory access is disabled; do not sync/push. Existing files are not deleted. Server prompt memory is separate.\n</agent_memory>`;
  }
  return `<agent_memory>\n${status}\nNo auto-refresh or Git actions. AgentMemory status gives details; sync explicitly before local reads. Preserve changes. Local/cached state is not proof of fresh or compiled context. Push only committed own-primary memory with confirm=true and exact expectedRevision; no shared/read-only push. Never put credentials in shell commands.\n</agent_memory>`;
}

export const UNAVAILABLE_MEMORY_NOTICE =
  '<agent_memory>Local memory status not reported. Use AgentMemory status; no auto sync/Git or scope bypass. Local files do not prove fresh/compiled context; server memory is separate.</agent_memory>';
