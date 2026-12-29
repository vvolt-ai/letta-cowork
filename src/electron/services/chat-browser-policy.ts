import type { ChatBrowserTarget } from '../../shared/chat-browser.js';

export const CHAT_BROWSER_TOOLS = ['ChatBrowserInspect', 'ChatBrowserClick', 'ChatBrowserFill', 'ChatBrowserSelect', 'ChatBrowserNavigate', 'ChatBrowserScroll'] as const;
export type ChatBrowserTool = typeof CHAT_BROWSER_TOOLS[number];

const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
const localAddress = /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|\[::1\])(?=[:/?#]|$)/i;

export function chatBrowserUrl(input: unknown): URL {
  const message = 'Enter an HTTPS website URL or a local preview URL such as http://localhost:5173, without credentials. Only local previews may use a custom port.';
  if (typeof input !== 'string' || !input.trim() || input.length > 2048) throw Error(message);
  const value = input.trim();
  // Check the entered host as well as the URL parser's normalized result:
  // numeric aliases like 127.1 must not expand the allowed local targets.
  const local = localAddress.test(value);
  const hasScheme = local ? /^https?:\/\//i.test(value) : /^[a-z][a-z\d+.-]*:/i.test(value);
  let url: URL;
  try { url = new URL(hasScheme ? value : `${local ? 'http' : 'https'}://${value}`); }
  catch { throw Error(message); }
  if (url.username || url.password) throw Error(message);
  if (local && loopbackHosts.has(url.hostname) && ['http:', 'https:'].includes(url.protocol)) return url;
  if (url.protocol !== 'https:' || url.port ||
      !/^[a-z\d-]+(?:\.[a-z\d-]+)+$/i.test(url.hostname) ||
      !/\.[a-z][a-z\d-]*$/i.test(url.hostname) ||
      /\.(localhost|local|internal|test|onion|invalid|example)$/i.test(url.hostname)) throw Error(message);
  return url;
}

export function isAllowedChatBrowserRequest(destination: URL, opened: URL, mainFrame: boolean): boolean {
  const sameOrigin = destination.protocol === opened.protocol && destination.origin === opened.origin;
  if (mainFrame) return sameOrigin && !destination.username && !destination.password;
  if (!loopbackHosts.has(opened.hostname)) return ['https:', 'wss:'].includes(destination.protocol);
  if (destination.username || destination.password) return false;
  // Dev servers use a same-host/port WebSocket for hot reload. Do not allow
  // another origin's assets, frames, APIs or sockets in a local preview.
  const socketProtocol = opened.protocol === 'https:' ? 'wss:' : 'ws:';
  return sameOrigin || (destination.protocol === socketProtocol && destination.host === opened.host);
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
