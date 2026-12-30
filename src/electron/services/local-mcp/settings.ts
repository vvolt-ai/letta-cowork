import Store from 'electron-store';
import { getVeraCoworkApiClient } from '../../api/index.js';
import { codexConfigurationScope } from '../letta-runtime/codex-configuration.js';
import type { LocalMcpConfig } from '../../../shared/local-mcp.js';
import { editLocalMcpConfig, localMcpConfigView, removeLocalMcpEntry, validateLocalMcpServer } from './config.js';

const store = new Store<{ accounts: Record<string, LocalMcpConfig> }>({ name: 'local-mcp', defaults: { accounts: {} } });
const changes = new Map<string, Set<() => void>>();
function current() {
  const scope = codexConfigurationScope(); // The existing local app account/workspace boundary.
  const api = getVeraCoworkApiClient();
  const revision = api.authContextRevision;
  const saved = store.get('accounts')[scope];
  return { scope, api, revision, config: saved ?? { revision: 'new', servers: [] } };
}
export function getLocalMcpConfig(): LocalMcpConfig {
  const { scope, config } = current();
  return localMcpConfigView(scope, config);
}

function persist(scope: string, config: LocalMcpConfig) {
  store.set('accounts', { ...store.get('accounts'), [scope]: config });
  for (const listener of changes.get(scope) ?? []) listener();
}

export function changeLocalMcpConfig(revision: unknown, input: unknown, confirm: (command: string, args: string[]) => Promise<boolean>, checkWindow: () => void) {
  return editLocalMcpConfig(revision, { current, persist, checkWindow }, async servers => {
    const server = validateLocalMcpServer(input);
    const previous = servers.find(item => item.name === server.name);
    if (!previous && servers.length >= 12) throw Error('LOCAL_MCP_SERVER_LIMIT');
    if (server.enabled && JSON.stringify(previous) !== JSON.stringify(server) && !await confirm(server.command, server.args)) return;
    return [...servers.filter(item => item.name !== server.name), server];
  });
}

export function removeLocalMcpConfig(revision: unknown, name: unknown, confirm: (name: string) => Promise<boolean>, checkWindow: () => void) {
  return editLocalMcpConfig(revision, { current, persist, checkWindow }, servers => removeLocalMcpEntry(servers, name, confirm));
}

export function captureLocalMcp() {
  const before = current();
  const servers = before.config.servers.filter(server => server.enabled).map(validateLocalMcpServer);
  return {
    servers,
    assertCurrent() {
      const now = current();
      if (before.scope !== now.scope || before.api !== now.api ||
          before.config.revision !== now.config.revision) throw Error('LOCAL_MCP_SCOPE_CHANGED');
    },
    onChange(listener: () => void) {
      let handlers = changes.get(before.scope);
      if (!handlers) changes.set(before.scope, handlers = new Set());
      handlers.add(listener);
      return () => {
        handlers.delete(listener);
        if (handlers.size === 0 && changes.get(before.scope) === handlers) changes.delete(before.scope);
      };
    },
  };
}
