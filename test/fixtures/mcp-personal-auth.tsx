import React from 'react';
import { createRoot } from 'react-dom/client';
import { McpSettings } from '../../src/ui/features/settings/components/McpSettings';
import { McpSettingsPage } from '../../../ai-platform/services/cowork-web/src/components/mcp/McpSettingsPage';
import '../../src/ui/index.css';

const server = {
  id: 'fixture-server',
  name: 'Shared read-only MCP',
  slug: 'fixture',
  ownerUserId: null,
  organizationId: 'fixture-org',
  authMode: 'static',
  authHeaderName: 'Authorization',
  transport: 'http',
  url: 'https://example.invalid/mcp',
  enabled: true,
  canManage: false,
  tools: [],
};
const fixture = {
  calls: [] as { method: string; data?: any }[],
  mode: 'ok',
  resolve: undefined as (() => void) | undefined,
};
let status = {
  configured: false,
  active: false,
  canOverride: true,
  authHeaderName: 'Authorization',
  contextId: 'a'.repeat(64),
  targetUrl: server.url,
};
async function personal(method: string, data?: any) {
  fixture.calls.push({ method, data });
  if (method === 'GET') return { ...status, authToken: 'SAVED_SECRET_MUST_NOT_HYDRATE' };
  if (fixture.mode === 'pending')
    await new Promise<void>((resolve) => {
      fixture.resolve = resolve;
    });
  if (fixture.mode === 'fail') throw Error('PRIVATE_FAILURE_MUST_NOT_RENDER');
  status = { ...status, configured: method === 'PUT', active: method === 'PUT' };
  return status;
}
Object.assign(window, {
  personalFixture: fixture,
  electron: {
    apiMcpListServers: async () => ({ success: true, servers: [server] }),
    apiMcpPersonalAuth: async (_: string, method: string, data?: any) => ({
      success: true,
      status: await personal(method, data),
    }),
  },
});
const originalFetch = window.fetch.bind(window);
window.fetch = async (input, options) => {
  const url = String(input);
  if (!url.startsWith('/api/mcp/')) return originalFetch(input, options);
  let result: any;
  if (url.endsWith('/personal-auth')) {
    try {
      result = await personal(
        options?.method ?? 'GET',
        options?.body ? JSON.parse(String(options.body)) : undefined,
      );
    } catch {
      return new Response(JSON.stringify({ message: 'Synthetic failure' }), { status: 500 });
    }
  } else result = url.endsWith('/servers') ? [server] : url.endsWith('/tools') ? [] : server;
  return new Response(JSON.stringify(result), { headers: { 'Content-Type': 'application/json' } });
};
createRoot(document.getElementById('root')!).render(
  new URLSearchParams(location.search).has('web') ? <McpSettingsPage /> : <McpSettings />,
);
