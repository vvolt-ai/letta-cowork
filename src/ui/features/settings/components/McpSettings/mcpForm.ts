import type { CreateMcpServerInput, McpAuthMode, McpServer, McpTransport } from './types';

/** Matches cowork-web's normal MCP editor; public-access administration is separate. */
export interface McpDraft {
  name: string;
  description: string;
  transport: McpTransport;
  url: string;
  authMode: McpAuthMode;
  oauthScopes: string;
  oauthClientId: string;
  oauthClientSecret: string;
  authHeaderName: string;
  authToken: string;
  customHeaders: string;
  env: string;
  shareOrgWide: boolean;
  enabled: boolean;
  pastedConfig: string;
}

export function createMcpDraft(server?: McpServer | null): McpDraft {
  return {
    name: server?.name ?? '',
    description: server?.description ?? '',
    transport: server?.transport ?? 'http',
    url: server?.url ?? '',
    authMode: server?.authMode ?? (server?.hasAuth ? 'static' : 'none'),
    oauthScopes: server?.oauthScopes?.join(' ') ?? '',
    oauthClientId: '',
    oauthClientSecret: '',
    authHeaderName: server?.authHeaderName ?? '',
    authToken: '',
    // Responses are sanitized. Never resubmit masked/unknown secret maps.
    customHeaders: server ? '' : '{}',
    env: server ? '' : '{}',
    shareOrgWide: server ? server.ownerUserId === null : true,
    enabled: server?.enabled ?? true,
    pastedConfig: '',
  };
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const headerName = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

function parseMap(text: string, label: string, env = false): Record<string, string> | undefined {
  if (!text.trim()) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw Error(`${label} must be a valid JSON object.`);
  }
  if (!record(parsed)) throw Error(`${label} must be a valid JSON object.`);
  for (const [key, value] of Object.entries(parsed)) {
    if (env ? !/^[A-Z_][A-Z0-9_]*$/.test(key) : !headerName.test(key)) {
      throw Error(
        env
          ? 'Environment variable names must use uppercase letters, numbers, and underscores.'
          : 'Custom headers contain an invalid HTTP header name.',
      );
    }
    if (typeof value !== 'string')
      throw Error(
        `Every ${env ? 'environment variable' : 'custom header'} value must be a string.`,
      );
  }
  return parsed as Record<string, string>;
}

/** Parse is explicit; pasted text is never silently re-applied on Save. */
export function parsePastedMcpConfig(text: string): Partial<McpDraft> {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    throw Error('MCP config must be valid JSON.');
  }
  if (!record(input)) throw Error('MCP config must be a JSON object.');
  let cfg = input,
    keyName = '';
  if (input.mcpServers !== undefined) {
    if (!record(input.mcpServers)) throw Error('mcpServers must be a JSON object.');
    const entries = Object.entries(input.mcpServers);
    if (entries.length !== 1 || !record(entries[0][1]))
      throw Error('Paste exactly one MCP server to review and save.');
    [keyName, cfg] = entries[0] as [string, Record<string, unknown>];
  }
  if (cfg.command !== undefined || cfg.args !== undefined)
    throw Error('Stdio command/args are not supported here. Use an HTTP/SSE MCP URL.');
  const first = (...values: unknown[]) =>
    values
      .find((value): value is string => typeof value === 'string' && Boolean(value.trim()))
      ?.trim() ?? '';
  const url = first(cfg.url, cfg.endpoint, cfg.serverUrl, cfg.mcpUrl, input.url);
  let inferred = 'MCP Server';
  try {
    inferred = new URL(url).hostname.replace(/^mcp\./, '').split('.')[0] || inferred;
  } catch {
    /* Validation below reports an invalid URL. */
  }
  if (!url) throw Error('MCP config must include a server URL.');
  const rawHeaders = cfg.headers ?? cfg.customHeaders;
  if (rawHeaders !== undefined && !record(rawHeaders))
    throw Error('Custom headers must be a JSON object.');
  if (cfg.env !== undefined && !record(cfg.env))
    throw Error('Environment variables must be a JSON object.');
  const headers = parseMap(JSON.stringify(rawHeaders ?? {}), 'Custom headers') ?? {};
  const env = parseMap(JSON.stringify(cfg.env ?? {}), 'Environment variables', true) ?? {};
  const customHeaders: Record<string, string> = {};
  let authHeaderName = first(cfg.authHeaderName),
    authToken = typeof cfg.authToken === 'string' ? cfg.authToken : '';
  for (const [key, value] of Object.entries(headers)) {
    if (!authToken && /^(authorization|x-api-key|api-key)$/i.test(key)) {
      authHeaderName = key;
      authToken = value;
    } else customHeaders[key] = value;
  }
  const authMode = cfg.authMode;
  const transport = first(cfg.transport, input.transport).toLowerCase();
  return {
    name: first(cfg.name, input.name, keyName, inferred),
    ...(typeof cfg.description === 'string' || typeof input.description === 'string'
      ? { description: first(cfg.description, input.description) }
      : {}),
    url,
    transport: transport === 'sse' ? 'sse' : 'http',
    ...(authMode === 'none' || authMode === 'static' || authMode === 'oauth'
      ? { authMode }
      : authToken || Object.keys(headers).length
        ? { authMode: 'static' }
        : {}),
    ...(authHeaderName || authToken ? { authHeaderName, authToken } : {}),
    ...(rawHeaders !== undefined ? { customHeaders: JSON.stringify(customHeaders, null, 2) } : {}),
    ...(cfg.env !== undefined ? { env: JSON.stringify(env, null, 2) } : {}),
  };
}

export function buildMcpPayload(draft: McpDraft): {
  errors: string[];
  payload?: CreateMcpServerInput;
} {
  const errors: string[] = [];
  if (!draft.name.trim()) errors.push('Server name is required.');
  else if (draft.name.trim().length > 120)
    errors.push('Server name must be 120 characters or fewer.');
  if (!draft.url.trim()) errors.push('Server URL is required.');
  else {
    try {
      const url = new URL(draft.url.trim());
      if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) throw Error();
    } catch {
      errors.push('Server URL must be a valid http:// or https:// URL.');
    }
    if (draft.url.trim().length > 512) errors.push('Server URL must be 512 characters or fewer.');
  }
  if (draft.description.length > 1000)
    errors.push('Agent description must be 1,000 characters or fewer.');
  if (draft.authHeaderName.trim().length > 64)
    errors.push('Auth header name must be 64 characters or fewer.');
  else if (draft.authHeaderName.trim() && !headerName.test(draft.authHeaderName.trim()))
    errors.push('Auth header name contains invalid characters.');
  if (draft.authToken.length > 4096) errors.push('Auth token must be 4,096 characters or fewer.');
  if (draft.authMode === 'oauth' && draft.transport !== 'http')
    errors.push('OAuth/OpenID MCP connections require HTTP transport.');
  if (draft.oauthClientId.length > 2048)
    errors.push('OAuth client ID must be 2,048 characters or fewer.');
  if (draft.oauthClientSecret.length > 4096)
    errors.push('OAuth client secret must be 4,096 characters or fewer.');
  const oauthScopes = [...new Set(draft.oauthScopes.split(/\s+/).filter(Boolean))];
  if (oauthScopes.length > 30) errors.push('OAuth supports at most 30 scopes.');
  if (oauthScopes.some((scope) => scope.length > 200))
    errors.push('Each OAuth scope must be 200 characters or fewer.');
  let customHeaders: Record<string, string> | undefined, env: Record<string, string> | undefined;
  try {
    customHeaders = parseMap(draft.customHeaders, 'Custom headers');
  } catch (error) {
    errors.push((error as Error).message);
  }
  try {
    env = parseMap(draft.env, 'Environment variables', true);
  } catch (error) {
    errors.push((error as Error).message);
  }
  if (errors.length) return { errors };
  const auth = {
    ...(draft.authHeaderName.trim() ? { authHeaderName: draft.authHeaderName.trim() } : {}),
    ...(draft.authToken ? { authToken: draft.authToken } : {}),
    ...(customHeaders !== undefined ? { customHeaders } : {}),
    ...(env !== undefined ? { env } : {}),
    ...(draft.oauthClientId.trim() ? { oauthClientId: draft.oauthClientId.trim() } : {}),
    ...(draft.oauthClientSecret ? { oauthClientSecret: draft.oauthClientSecret } : {}),
  };
  return {
    errors,
    payload: {
      name: draft.name.trim(),
      description: draft.description.trim(),
      transport: draft.transport,
      url: draft.url.trim(),
      authMode: draft.authMode,
      oauthScopes,
      shareOrgWide: draft.shareOrgWide,
      enabled: draft.enabled,
      ...(Object.keys(auth).length ? { auth } : {}),
    },
  };
}
