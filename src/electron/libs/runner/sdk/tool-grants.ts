import { isLocalMcpTool } from '../../../services/local-mcp/config.js';

/** One-level delegation never broadens the parent's exact tool grant. */
export function delegatedToolNames(
  catalog: readonly string[],
  parentAllowed?: readonly string[],
): string[] {
  return [...new Set(catalog)].filter(
    (name) =>
      name !== 'Task' && name !== 'Agent' && !isLocalMcpTool(name) && (!parentAllowed || parentAllowed.includes(name)),
  );
}
