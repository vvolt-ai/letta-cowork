import { createHash, randomUUID } from 'node:crypto';
import type { LocalMcpConfig, LocalMcpServer } from '../../../shared/local-mcp.js';
export const LOCAL_MCP_LIST = 'LocalMcpListTools';
export const LOCAL_MCP_CALL = 'LocalMcpCallTool';
export const isLocalMcpTool = (name: string) => name === LOCAL_MCP_LIST || name === LOCAL_MCP_CALL;

type ConfigSnapshot = { scope: string; api: object; revision: number; config: LocalMcpConfig };
export function localMcpConfigView(scope: string, config: LocalMcpConfig): LocalMcpConfig {
  return { ...config, revision: createHash('sha256').update(`${scope}:${config.revision}`).digest('hex') };
}

/** Recheck the exact account, window and settings after any native confirmation. */
export async function editLocalMcpConfig(
  revision: unknown,
  ports: { current(): ConfigSnapshot; checkWindow(): void; persist(scope: string, config: LocalMcpConfig): void },
  edit: (servers: readonly LocalMcpServer[]) => LocalMcpServer[] | undefined | Promise<LocalMcpServer[] | undefined>,
): Promise<LocalMcpConfig> {
  ports.checkWindow();
  const before = ports.current();
  const view = localMcpConfigView(before.scope, before.config);
  if (revision !== view.revision) throw Error('LOCAL_MCP_CONFIGURATION_CHANGED');
  const servers = await edit(before.config.servers);
  ports.checkWindow();
  const after = ports.current();
  if (after.scope !== before.scope || after.api !== before.api || after.revision !== before.revision ||
      after.config.revision !== before.config.revision) throw Error('LOCAL_MCP_CONFIGURATION_CHANGED');
  if (!servers) return view;
  const config = { revision: randomUUID(), servers };
  ports.persist(before.scope, config);
  return localMcpConfigView(before.scope, config);
}

export async function removeLocalMcpEntry(
  servers: readonly LocalMcpServer[], name: unknown, confirm: (name: string) => Promise<boolean>,
): Promise<LocalMcpServer[] | undefined> {
  const selected = servers.find(server => server.name === name);
  if (!selected) throw Error('LOCAL_MCP_SERVER_NOT_FOUND');
  if (!await confirm(selected.name)) return;
  return servers.filter(server => server.name !== selected.name);
}

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
// These fields go to the native process API and the confirmation dialog.
// eslint-disable-next-line no-control-regex
const controlCharacters = /[\x00-\x1f\x7f]/;
export function validateLocalMcpServer(value: unknown): LocalMcpServer {
  if (!object(value) || Object.keys(value).some(k => !['name', 'command', 'args', 'enabled'].includes(k)) ||
      typeof value.name !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(value.name) ||
      typeof value.command !== 'string' || !value.command.trim() || value.command.length > 1024 || controlCharacters.test(value.command) ||
      !Array.isArray(value.args) || value.args.length > 64 || value.args.some(arg => typeof arg !== 'string' || arg.length > 2048 || controlCharacters.test(arg)) ||
      JSON.stringify(value.args).length > 16_384 ||
      typeof value.enabled !== 'boolean') throw Error('Invalid local MCP server: use a name, an executable, and an array of arguments.');
  return { name: value.name, command: value.command.trim(), args: [...value.args], enabled: value.enabled };
}
