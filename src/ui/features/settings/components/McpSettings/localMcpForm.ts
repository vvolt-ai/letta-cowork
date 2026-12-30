import type { LocalMcpServer } from '@/shared/local-mcp';

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
// Keep pasted process arguments printable in the review UI.
// eslint-disable-next-line no-control-regex
const controlCharacters = /[\x00-\x1f\x7f]/;
export function parseLocalMcpArgs(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 64 || value.some(arg => typeof arg !== 'string' || arg.length > 2048 || controlCharacters.test(arg)))
    throw Error('Arguments must be an array of strings.');
  return value;
}

export function parseLocalMcpImport(text: string): LocalMcpServer {
  if (text.length > 16_384) throw Error('Local MCP configuration is too large.');
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw Error('Local MCP configuration must be valid JSON.'); }
  if (!object(parsed) || !object(parsed.mcpServers)) throw Error('Paste a configuration with an mcpServers object.');
  const entries = Object.entries(parsed.mcpServers);
  if (entries.length !== 1) throw Error('Import one local MCP server at a time.');
  const [[name, config]] = entries;
  if (!object(config) || Object.keys(config).some(key => !['command', 'args', 'type'].includes(key)) ||
      (config.type !== undefined && config.type !== 'stdio')) throw Error('Local MCP supports stdio command and args only.');
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(name) || typeof config.command !== 'string' ||
      !config.command.trim() || config.command.length > 1024 || controlCharacters.test(config.command))
    throw Error('Enter a valid server name and executable.');
  return { name, command: config.command.trim(), args: parseLocalMcpArgs(config.args ?? []), enabled: false };
}
