import type { getVeraCoworkApiClient } from '../../../api/index.js';
import { CHAT_BROWSER_TOOLS } from '../../../services/chat-browser-policy.js';
import { isLocalMcpTool } from '../../../services/local-mcp/config.js';

export type ChildVeraApi = Pick<ReturnType<typeof getVeraCoworkApiClient>,
  'isAuthenticated' | 'mcpFetchVisibleTools' | 'mcpInvokeVisibleTool'>;

export const veraGateways = new Set(['VeraMcpListTools', 'VeraMcpCallTool']);
const ownerOnly = new Set([
  ...CHAT_BROWSER_TOOLS,
  'Agent', 'Task', 'TaskOutput', 'TaskStop', 'Dispatch', 'Handoff', 'SendAgentMessage',
  'AgentMemory', 'SetWorkingDirectory', 'Wake', 'AskUserQuestion',
  // These start arbitrary subprocesses in Electron's ambient environment.
  // Delegate a scoped native operation or a credential broker instead.
  'Bash', 'exec_command', 'ProjectRunScript', 'TestRunRelated', 'TestRunByName',
  'CodeDiagnostics', 'CodeFormatFiles', 'CodeOrganizeImports', 'Git',
]);
export function isDelegableDesktopTool(name: string) {
  return !ownerOnly.has(name) && !isLocalMcpTool(name) && !/^(?:agent|task|dispatch|handoff|sendagentmessage)$/i.test(name);
}

export function isDelegableVeraTool(name: string) {
  const leaf = (name.split('__').at(-1) ?? '').toLowerCase();
  return Boolean(leaf) && !/^(?:agent|task|dispatch|handoff|sendagentmessage)$/.test(leaf) &&
    !/(?:^|_)(?:send|queue|schedule|delete)_email$/.test(leaf) &&
    !/^vera_(?:respond$|execute_agent_|send_(?:channel_message|agent_message|message_to_organization_agent)$|delegate_to_agent$|run_remote_tool$|sandbox_|(?:create|update|revoke)_profile_share|(?:share|revoke)_channel|(?:create|update|delete|start|stop)_channel|(?:create|update|delete|toggle)_schedule|(?:create|rotate)_.*webhook)/.test(leaf);
}

type Definition = { name?: string; toolName?: string; serverSlug?: string };
const denied = (code: string) => ({ isError: true, output: JSON.stringify({ code, executed: false }) });

export function filterDelegatedVeraCatalog(result: { isError: boolean; output: string },
  admit: (name: string) => boolean = () => true) {
  if (result.isError) return result;
  const payload = JSON.parse(result.output) as { tools?: Definition[]; server?: { slug: string }; serverSlug?: string };
  if (!Array.isArray(payload?.tools)) return result;
  const tools = payload.tools.flatMap(tool => {
    const slug = tool?.serverSlug ?? payload.server?.slug ?? payload.serverSlug;
    const rawName = tool?.toolName ?? tool?.name;
    if (typeof rawName !== 'string' || !slug) return [];
    const exact = ['vera_native', 'vera_graph'].includes(slug) || rawName.startsWith(`${slug}__`) ? rawName : `${slug}__${rawName}`;
    if (!isDelegableVeraTool(exact) || !admit(exact)) return [];
    return [{ ...tool, name: exact, toolName: exact, serverSlug: slug }];
  });
  // Preserve upstream offsets: a filtered page may be empty and still have
  // more results. Never grant a tool from suggestions or an alternate slug.
  return { isError: false, output: JSON.stringify({ ...payload, tools, returned: tools.length }) };
}

/** The local model provider is independent of Vera. Use the same signed-in
 * Vera catalog and resource checks as the parent, never a provider fallback.
 * Discovery and invocation share this child's exact, bounded allowlist. */
export function localChildVeraGateway(api: ChildVeraApi, assertCurrent: () => void) {
  const discovered = new Set<string>();
  return async (name: string, args: Record<string, unknown>, signal: AbortSignal) => {
    const active = () => { signal.throwIfAborted(); assertCurrent(); };
    active();
    if (name === 'VeraMcpCallTool') {
      const target = args.toolName;
      if (typeof target !== 'string' || !isDelegableVeraTool(target) || !discovered.has(target))
        return denied('SDK_CHILD_VERA_TOOL_NOT_GRANTED');
      const result = await api.mcpInvokeVisibleTool(target, (args.args ?? {}) as Record<string, unknown>, signal);
      active();
      return result;
    }
    if (name !== 'VeraMcpListTools') return denied('SDK_CHILD_VERA_TOOL_NOT_GRANTED');
    const result = await api.mcpFetchVisibleTools(args as Parameters<ChildVeraApi['mcpFetchVisibleTools']>[0], signal);
    active();
    return filterDelegatedVeraCatalog(result, exact => {
      if (!discovered.has(exact) && discovered.size >= 2048) return false;
      discovered.add(exact);
      return true;
    });
  };
}
