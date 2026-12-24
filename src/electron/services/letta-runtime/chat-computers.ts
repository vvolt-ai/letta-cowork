import { LettaAgentClient, type LettaCodeSocketConstructor } from '@letta-ai/letta-agent-sdk';
import WebSocket from 'ws';
import type { ChatComputerCatalog } from '../../../shared/chat-computers.js';
import type { LettaRuntimeConfig } from './index.js';

const cloudOrigin = 'https://api.letta.com';

export function supportsChatComputers(config: LettaRuntimeConfig): boolean {
  return config.source === 'local' && (config.baseURL.replace(/\/+$/, '') === cloudOrigin ||
    config.baseURL.replace(/\/+$/, '') === `${cloudOrigin}/v1`);
}

export function requireChatDeviceId(value: unknown): string {
  if (typeof value !== 'string' || !/^[\w-]{1,160}$/.test(value)) throw Error('Invalid Letta computer ID.');
  return value;
}

export function createChatComputerClient(config: LettaRuntimeConfig, assertCurrent: () => void): LettaAgentClient {
  if (!supportsChatComputers(config)) throw Error('Registered computers require a direct Letta Cloud connection.');
  assertCurrent();
  const socket: LettaCodeSocketConstructor = class extends WebSocket {
    constructor(url: string, options?: { headers?: Record<string, string> }) {
      assertCurrent();
      if (new URL(url).origin !== 'wss://api.letta.com') throw Error('Unexpected Letta Cloud socket endpoint.');
      super(url, { headers: options?.headers, followRedirects: false });
    }
  };
  return new LettaAgentClient({ backend: 'cloud', apiBaseUrl: cloudOrigin, apiKey: config.apiKey, WebSocket: socket,
    webSocketAuth: 'header',
    fetch: async (input, init) => {
      assertCurrent();
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      if (url.origin !== cloudOrigin) throw Error('Unexpected Letta Cloud endpoint.');
      const requestSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
      const timeout = AbortSignal.timeout(10_000);
      const response = await fetch(input, { ...init, signal: requestSignal ? AbortSignal.any([requestSignal, timeout]) : timeout, redirect: 'error' });
      try { assertCurrent(); }
      catch (error) { void response.body?.cancel().catch(() => undefined); throw error; }
      return response;
    },
  });
}

export async function listChatComputers(config: LettaRuntimeConfig, assertCurrent: () => void): Promise<ChatComputerCatalog> {
  if (!supportsChatComputers(config)) return { supported: false, reason: 'Registered computers require a direct Letta Cloud connection.' };
  const client = createChatComputerClient(config, assertCurrent);
  try {
    const computers = new Map<string, { deviceId: string; name: string; status: 'online' | 'offline' }>();
    let after: string | undefined;
    for (let i = 0; i < 10; i++) {
      const page = await client.computers.list({ limit: 100, after });
      assertCurrent();
      for (const entry of page.computers) {
        const deviceId = requireChatDeviceId(entry.deviceId);
        computers.set(deviceId, { deviceId, name: entry.name || deviceId, status: entry.status });
      }
      if (!page.hasNextPage) return { supported: true, computers: [...computers.values()], truncated: false };
      const next = page.computers.at(-1)?.id;
      if (!next || next === after) break;
      after = next;
    }
    return { supported: true, computers: [...computers.values()], truncated: true };
  } finally { await client.close(); }
}
