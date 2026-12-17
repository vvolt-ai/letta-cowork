import type { LettaAgent, OrganizationUser, RuntimeStatus, UnknownRecord } from './types';

export function createId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function safeJson(value: string, fallback: Record<string, unknown> = {}) {
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  return JSON.parse(trimmed) as Record<string, unknown>;
}

export function prettyJson(value: unknown) {
  return JSON.stringify(value || {}, null, 2);
}

export function readJsonField(json: string, key: string) {
  try {
    const parsed = safeJson(json);
    const value = parsed[key];
    return typeof value === 'string' ? value : value == null ? '' : String(value);
  } catch {
    return '';
  }
}

export function setJsonField(json: string, key: string, value: string) {
  let parsed: Record<string, unknown> = {};
  try {
    parsed = safeJson(json);
  } catch {
    parsed = {};
  }
  if (value.trim()) parsed[key] = value.trim();
  else delete parsed[key];
  return prettyJson(parsed);
}

export function setJsonValue(json: string, key: string, value: unknown) {
  let parsed: Record<string, unknown> = {};
  try {
    parsed = safeJson(json);
  } catch {
    parsed = {};
  }
  if (value === '' || value === undefined || value === null) delete parsed[key];
  else parsed[key] = value;
  return prettyJson(parsed);
}

export function readJsonBool(json: string, key: string, fallback = false) {
  try {
    const value = safeJson(json)[key];
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') return value === 'true';
    return fallback;
  } catch {
    return fallback;
  }
}

export function getAgentDisplayName(value: UnknownRecord, id: string) {
  const candidates = [
    value.name,
    value.display_name,
    value.displayName,
    value.label,
    value.metadata?.name,
    value.metadata?.display_name,
    value.metadata?.displayName,
    value.agent_state?.name,
    value.agentState?.name,
    value.state?.name,
    value.config?.name,
    value.agent?.name,
    value.agent?.display_name,
    value.agent?.displayName,
  ];
  const name = candidates.find((candidate) => typeof candidate === 'string' && candidate.trim() && candidate !== id);
  return typeof name === 'string' ? name.trim() : id;
}

export function extractAgentList(response: any): LettaAgent[] {
  const agents = new Map<string, LettaAgent>();
  const visit = (value: any) => {
    if (!value) return;
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (typeof value !== 'object') return;
    const record = value as UnknownRecord;
    const id = typeof record.agent_id === 'string' && record.agent_id.startsWith('agent-')
      ? record.agent_id
      : typeof record.id === 'string'
        ? record.id
        : typeof record.agent_id === 'string'
          ? record.agent_id
          : '';
    if (id.startsWith('agent-')) {
      const candidate = { id, name: getAgentDisplayName(record, id) };
      const existing = agents.get(id);
      if (!existing || isUnresolvedAgentName(existing)) agents.set(id, candidate);
    }
    for (const key of ['agent', 'agents', 'data', 'items', 'results', 'records']) visit(record[key]);
  };
  visit(response);
  return Array.from(agents.values());
}

export function getUserLabel(user: OrganizationUser) {
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
  return `${fullName || user.email || user.id}${user.phoneNumber ? ` (${user.phoneNumber})` : ''}`;
}

export function isUnresolvedAgentName(agent?: LettaAgent) {
  if (!agent) return true;
  const name = agent.name?.trim();
  return !name || name === agent.id || name.startsWith('Unknown agent');
}

export function displayAgentName(agent?: LettaAgent, fallbackId?: string) {
  if (!isUnresolvedAgentName(agent)) return agent!.name!;
  return fallbackId && !fallbackId.startsWith('agent-') ? fallbackId : 'Unknown agent';
}

export function displayChannelAgentName(channelConfig: UnknownRecord | null | undefined, agents: LettaAgent[]) {
  const agentId = typeof channelConfig?.defaultAgentId === 'string' ? channelConfig.defaultAgentId.trim() : '';
  const savedName = [channelConfig?.defaultAgentName, channelConfig?.agentName, channelConfig?.defaultAgentLabel]
    .find((value) => typeof value === 'string' && value.trim() && value !== agentId);
  if (typeof savedName === 'string') return savedName.trim();
  if (!agentId) return 'Not selected';
  return displayAgentName(agents.find((agent) => agent.id === agentId), agentId);
}

export function displayEmailIdentity(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '[object Object]' ? '' : trimmed;
  }
  if (Array.isArray(value)) {
    const primary = value.find(
      (entry) => entry && typeof entry === 'object' && (entry as UnknownRecord).isPrimary === true,
    );
    const ordered = primary ? [primary, ...value.filter((entry) => entry !== primary)] : value;
    for (const entry of ordered) {
      const identity = displayEmailIdentity(entry);
      if (identity) return identity;
    }
    return '';
  }
  if (typeof value !== 'object') return String(value);
  const record = value as UnknownRecord;
  for (const candidate of [
    record.primaryEmailAddress,
    record.mailboxAddress,
    record.mailId,
    record.email,
    record.emailAddress,
    record.mail,
    record.address,
    record.fromAddress,
    record.userName,
  ]) {
    const identity = displayEmailIdentity(candidate);
    if (identity) return identity;
  }
  return '';
}

export function getRuntimeLabel(runtime?: RuntimeStatus) {
  if (!runtime) return 'Stopped';
  if (runtime.connected || runtime.status === 'connected') return 'Connected';
  if (runtime.status === 'qr') return 'Waiting for QR scan';
  if (runtime.status === 'starting') return 'Starting';
  if (runtime.status === 'reconnecting') return 'Reconnecting';
  if (runtime.status === 'error') return 'Error';
  return 'Stopped';
}

export function getRuntimeDotClass(runtime?: RuntimeStatus) {
  if (runtime?.connected || runtime?.status === 'connected') return 'statusDot connected';
  if (runtime?.status === 'qr' || runtime?.status === 'starting' || runtime?.status === 'reconnecting') return 'statusDot pending';
  if (runtime?.status === 'error') return 'statusDot error';
  return 'statusDot stopped';
}

export function functionallyActiveUserWithPhone(user: OrganizationUser) {
  return user.isActive !== false && Boolean(user.phoneNumber?.trim());
}

export function readJsonArrayText(json: string, key: string) {
  try {
    const value = safeJson(json)[key];
    return Array.isArray(value) ? value.join(', ') : '';
  } catch {
    return '';
  }
}

export function setJsonArrayFromText(json: string, key: string, value: string) {
  const items = value.split(',').map((item) => item.trim()).filter(Boolean);
  return setJsonValue(json, key, items.length ? items : undefined);
}
