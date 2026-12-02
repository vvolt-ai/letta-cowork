/** Native Git uses HTTP Basic, unlike ordinary Letta REST Bearer requests.
 * Accept only the private relay capability, and only for this agent's Git
 * namespace; the selected provider credential never goes to the child. */
export function nativeRelayAuthorization(header: string | undefined, path: string, relayToken: string, providerKey: string, agentId: string, memoryEnabled: boolean): string | undefined {
  const gitRoute = /^\/(?:v1\/)?git(?:\/|$)/.test(path.split('?')[0]);
  const scoped = /^\/(?:v1\/)?git\/([^/]+)(?:\/|$)/.exec(path.split('?')[0]);
  if (gitRoute && (!memoryEnabled || scoped?.[1] !== agentId)) return undefined;
  if (header === `Bearer ${relayToken}`) return `Bearer ${providerKey}`;
  if (!memoryEnabled || !header || !/^Basic [A-Za-z0-9+/]+={0,2}$/.test(header)) return undefined;
  const match = /^\/(?:v1\/)?git\/([^/]+)(?:\/|$)/.exec(path.split('?')[0]);
  if (!match || match[1] !== agentId) return undefined;
  const encoded=header.slice(6), decoded=Buffer.from(encoded,'base64').toString('utf8');
  if (Buffer.from(decoded).toString('base64') !== encoded) return undefined;
  const split=decoded.indexOf(':'); if(split<0)return undefined;
  const name=decoded.slice(0,split),password=decoded.slice(split+1);
  const upstream=password===relayToken?`${name}:${providerKey}`:name===relayToken?`${providerKey}:${password}`:undefined;
  return upstream===undefined?undefined:'Basic '+Buffer.from(upstream).toString('base64');
}
