import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ApiError, WorkspaceTransportContext } from './web/api';
import { extractAgentList } from './web/utils';
import { SchedulesPage } from './web/components/scheduler/SchedulesPage';
import { WorkspaceChannels } from './WorkspaceChannels';
import { coworkWorkspacePalette } from './workspace-palette';
import type { AuthUser, LettaAgent } from './web/types';

import baseStyles from './web/styles.css?raw';
import webhookStyles from './web/components/scheduler/scheduler-webhook.css?raw';
import publicAccessStyles from './web/components/public-access-fields.css?raw';
import multiSelectStyles from './web/components/SearchableMultiSelect.css?raw';
import coworkStyles from './workspace-theme.css?raw';

const styles = coworkWorkspacePalette([baseStyles, webhookStyles, publicAccessStyles, multiSelectStyles].join('\n')) + '\n' + coworkStyles;

type Mode = 'channels' | 'schedules';
export type VeraWorkspaceIdentity = Omit<AuthUser, 'currentOrganization' | 'memberships'> & {
  currentOrganization?: { organizationId?: string; name?: string | null; role?: string } | null;
  memberships?: Array<{ organizationId?: string; name?: string | null; role?: string }>;
};

export function VeraWorkspace({ mode, user }: {mode: Mode; user: VeraWorkspaceIdentity | null}) {
  const [mount, setMount] = useState<HTMLDivElement | null>(null);
  const hostRef = useCallback((host: HTMLDivElement | null) => {
    if (!host) return;
    const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    const target = document.createElement('div');
    target.className = 'desktopVeraWorkspace';
    const style = document.createElement('style');
    style.textContent = styles;
    shadow.replaceChildren(style, target);
    setMount(target);
  }, []);
  const organizationId = user?.currentOrganization?.organizationId ?? user?.organizationId;
  const normalizedUser: AuthUser | null = user ? {
    ...user,
    currentOrganization: user.currentOrganization ? { ...user.currentOrganization, name: user.currentOrganization.name ?? undefined } : null,
    memberships: user.memberships?.map(membership => ({ ...membership, name: membership.name ?? undefined })),
  } : null;

  return <div ref={hostRef}>{mount ? createPortal(
    normalizedUser && organizationId ? <ScopedWorkspace key={`${mode}:${normalizedUser.id}:${organizationId}`} mode={mode} user={normalizedUser} organizationId={organizationId} portal={mount} />
      : <p role="status">Sign in to your Vera workspace to continue.</p>, mount,
  ) : null}</div>;
}

function ScopedWorkspace({ mode, user, organizationId, portal }: { mode: Mode; user: AuthUser; organizationId: string; portal: HTMLElement }) {
  const [session, setSession] = useState<string>();
  const [scopeError, setScopeError] = useState(false);
  const [agents, setAgents] = useState<LettaAgent[]>([]);
  useEffect(() => {
    let active = true;
    void window.electron.veraWorkspaceScope(user.id, organizationId).then(value => {
      if (active) setSession(value);
    }).catch(() => { if (active) setScopeError(true); });
    return () => { active = false; };
  }, [user.id, organizationId]);

  const transport = useMemo(() => {
    if (!session) return;
    return {
      portal,
      token: () => session,
      connectZoho: (channelId: string, mailboxEmail: string) => window.electron.veraWorkspaceConnectZoho(session, channelId, mailboxEmail),
      async api<T>(path: string, options: RequestInit = {}): Promise<T> {
        options.signal?.throwIfAborted();
        if (options.body !== undefined && typeof options.body !== 'string') throw Error('Expected a JSON request.');
        const result = await window.electron.veraWorkspaceRequest(session, options.method ?? 'GET', path, options.body);
        options.signal?.throwIfAborted();
        if (!result.ok) throw new ApiError(result.message, result.status);
        return result.value as T;
      },
    };
  }, [portal, session]);

  useEffect(() => {
    if (!transport) return;
    const request = new AbortController();
    void transport.api<unknown>('/letta/agents?all=true&limit=100', {signal: request.signal})
      .then(value => { if (!request.signal.aborted) setAgents(extractAgentList(value)); })
      .catch(() => undefined);
    return () => request.abort();
  }, [transport]);

  if (scopeError) return <p role="alert">Could not open this Vera workspace. Verify the selected account and reopen the page.</p>;
  if (!transport) return <p role="status">Opening Vera workspace…</p>;
  return <WorkspaceTransportContext.Provider value={transport}>
    {mode === 'channels' ? <WorkspaceChannels user={user} agents={agents} /> : <SchedulesPage agents={agents} />}
  </WorkspaceTransportContext.Provider>;
}
