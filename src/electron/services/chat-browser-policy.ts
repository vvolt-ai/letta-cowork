import type { ChatBrowserTarget } from '../../shared/chat-browser.js';

export const CHAT_BROWSER_TOOLS = ['ChatBrowserInspect', 'ChatBrowserClick', 'ChatBrowserFill', 'ChatBrowserSelect', 'ChatBrowserNavigate', 'ChatBrowserScroll'] as const;
export type ChatBrowserTool = typeof CHAT_BROWSER_TOOLS[number];

export function chatBrowserUrl(input: unknown): URL {
  const message = 'Enter an HTTPS website URL without credentials or a custom port.';
  if (typeof input !== 'string' || !input.trim() || input.length > 2048) throw Error(message);
  const value = input.trim();
  let url: URL;
  try { url = new URL(/^[a-z][a-z\d+.-]*:/i.test(value) ? value : `https://${value}`); }
  catch { throw Error(message); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !/^[a-z\d-]+(?:\.[a-z\d-]+)+$/i.test(url.hostname) ||
      !/\.[a-z][a-z\d-]*$/i.test(url.hostname) ||
      /\.(localhost|local|internal|test|onion|invalid|example)$/i.test(url.hostname)) throw Error(message);
  return url;
}

export function chatBrowserTargetKey(target: ChatBrowserTarget): string {
  return JSON.stringify([target.agentId, target.conversationId, target.connectionId?.trim() || 'organization-default']);
}

// Only reviewed navigation is eligible. HTML labels, roles, and GET alone do
// not establish that an arbitrary website control is read-only.
const VERA_ORIGIN = 'https://app-vera.ngrok.app';
const veraRoutes = new Set(['/overview', '/workspace/channels', '/workspace/schedules', '/access-sharing']);
const sidebarLabels = new Set(['Home', 'Messaging channels', 'Automations', 'Access sharing']);
const scheduleTabs = new Set(['Recurring', 'One-off', 'Inbound webhook']);

export function isKnownChatBrowserRoute(url: URL): boolean {
  return url.origin === VERA_ORIGIN && !url.search && !url.hash && veraRoutes.has(url.pathname);
}

export function isKnownChatBrowserClick(url: URL, entry: { tag: string; type: string; href: string; label: string; placement: string }): boolean {
  if (!isKnownChatBrowserRoute(url) || entry.tag !== 'button' || entry.href || !['', 'button'].includes(entry.type)) return false;
  return (entry.placement === 'vera-sidebar' && entry.type === 'button' && sidebarLabels.has(entry.label)) ||
    (entry.placement === 'vera-sidebar-toggle' && entry.type === 'button' && ['Expand sidebar', 'Collapse sidebar'].includes(entry.label)) ||
    (url.pathname === '/workspace/schedules' && (
      (entry.placement === 'vera-schedule-tab' && scheduleTabs.has(entry.label)) ||
      (entry.placement === 'vera-run-history-close' && entry.label === 'Close run history')
    ));
}
