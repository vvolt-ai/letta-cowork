import { useCallback, useEffect, useRef, useState } from 'react';
import { ChannelsPage } from './web/components/channels/ChannelsPage';
import { ChannelSetupModal } from './web/components/channels/ChannelSetupModal';
import { ChannelSharingModal } from './web/components/channels/ChannelSharingModal';
import { useWorkspaceApi } from './web/api';
import { CHANNEL_PROVIDERS } from './web/constants';
import { functionallyActiveUserWithPhone, prettyJson, safeJson } from './web/utils';
import type { AuthUser, Channel, ChannelDraft, ChannelProvider, EmailTokenMetadata, LettaAgent, OrganizationUser, RuntimeStatus, SetupProvider, WhatsappBusinessSender } from './web/types';

const segment = encodeURIComponent;
const emptyDraft = (provider: ChannelProvider): ChannelDraft => ({ name: `${CHANNEL_PROVIDERS.find(item => item.provider === provider)?.label ?? provider} Channel`, config: '{}', credentials: '' });
const routeProvider = (provider: string) => provider === 'whatsapp' || provider === 'whatsapp_business';

export function WorkspaceChannels({ user, agents }: {user: AuthUser; agents: LettaAgent[]}) {
  const { api, connectZoho } = useWorkspaceApi();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [organizationChannels, setOrganizationChannels] = useState<Channel[]>([]);
  const [runtime, setRuntime] = useState<Record<string, RuntimeStatus>>({});
  const [mail, setMail] = useState<Record<string, EmailTokenMetadata>>({});
  const [users, setUsers] = useState<OrganizationUser[]>([]);
  const [senders, setSenders] = useState<WhatsappBusinessSender[]>([]);
  const [organizationUsersLoading, setOrganizationUsersLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const [editing, setEditing] = useState<Channel | null | undefined>(undefined);
  const [sharing, setSharing] = useState<Channel | null>(null);
  const [provider, setProvider] = useState<SetupProvider>('whatsapp');
  const [mode, setMode] = useState<'account' | 'agent_route'>('agent_route');
  const [startAfterCreate, setStartAfterCreate] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [drafts, setDrafts] = useState<Partial<Record<ChannelProvider, ChannelDraft>>>({});
  const loadId = useRef(0), runtimeId = useRef(0), requirementsId = useRef(0), writing = useRef(false);

  const reload = useCallback(async () => {
    const id = ++loadId.current;
    const statusRevision = ++runtimeId.current;
    try {
      const [all, org, status] = await Promise.all([
        api<Channel[]>('/channels/accessible'), api<Channel[]>('/channels/organization').catch(() => []),
        api<{channels: RuntimeStatus[]}>('/channels/runtime/status').catch(() => ({ channels: [] })),
      ]);
      if (loadId.current !== id) return;
      if (runtimeId.current === statusRevision) setRuntime(Object.fromEntries(status.channels.map(item => [item.channelId, item])));
      const mailboxes = all.filter(channel => channel.provider === 'email' && channel.access?.owner !== false && channel.hasCredentials);
      const metadata = await Promise.allSettled(mailboxes.map(async ({ id: channelId }) => {
        const result = await api<EmailTokenMetadata>(`/channels/${segment(channelId)}/credentials`);
        if (result?.channelId !== channelId) throw Error('Mailbox metadata did not match the channel.');
        return [channelId, result] as const;
      }));
      if (loadId.current !== id) return;
      setChannels(all); setOrganizationChannels(org);
      setMail(Object.fromEntries(metadata.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])));
    } finally { if (loadId.current === id) setLoading(false); }
  }, [api]);
  const refresh = useCallback(() => reload().catch(() => setNotice({text: 'Could not load messaging channels.', error: true})), [reload]);
  useEffect(() => {
    void refresh();
    let busy = false;
    const timer = window.setInterval(async () => {
      if (busy || writing.current) return;
      const revision = ++runtimeId.current;
      busy = true;
      try {
        const status = await api<{channels: RuntimeStatus[]}>('/channels/runtime/status');
        if (runtimeId.current === revision) setRuntime(Object.fromEntries(status.channels.map(item => [item.channelId, item])));
      } catch { /* Preserve the last known status while reconnecting. */ }
      finally { busy = false; }
    }, 3000);
    return () => { window.clearInterval(timer); loadId.current++; runtimeId.current++; requirementsId.current++; };
  }, [api, refresh]);

  function open(channel: Channel | null) {
    const selected = CHANNEL_PROVIDERS.find(item => item.provider === channel?.provider)?.provider as SetupProvider | undefined;
    if (channel && (!selected || channel.access?.owner === false)) return;
    const next = selected ?? 'whatsapp';
    setProvider(next); setEditing(channel); setStartAfterCreate(false); setStep(1);
    setMode(channel && channel.config?.whatsappMode !== 'agent_route' ? 'account' : 'agent_route');
    setDrafts(channel ? { [next]: { name: channel.name, config: prettyJson(channel.config ?? {}), credentials: '' } } : {});
    const id = ++requirementsId.current;
    setOrganizationUsersLoading(true);
    void Promise.all([
      api<OrganizationUser[]>('/users/organization').catch(() => []),
      api<WhatsappBusinessSender[]>(`/channels/whatsapp-business/senders${channel?.provider === 'whatsapp_business' ? `?currentChannelId=${segment(channel.id)}` : ''}`).catch(() => []),
    ]).then(([members, available]) => {
      if (requirementsId.current !== id) return;
      setUsers(members); setSenders(available); setOrganizationUsersLoading(false);
    });
  }

  function updateDraft(key: ChannelProvider, patch: Partial<ChannelDraft>) {
    setDrafts(previous => ({ ...previous, [key]: {...(previous[key] ?? emptyDraft(key)), ...patch} }));
  }

  async function write<T>(action: () => Promise<T>): Promise<T> {
    if (writing.current) throw Error('Another channel change is already in progress.');
    writing.current = true; setSaving(true); setNotice(undefined);
    try { return await action(); }
    finally { writing.current = false; setSaving(false); }
  }

  async function change(action: () => Promise<unknown>, success: string) {
    try {
      await write(async () => { await action(); await reload(); });
      setNotice({text: success});
    } catch (error) { setNotice({text: error instanceof Error ? error.message : 'Could not confirm this change.', error: true}); }
  }

  const all = [...organizationChannels, ...channels.filter(item => !organizationChannels.some(org => org.id === item.id))];
  const accountCandidates = all.filter(item => item.provider === provider && routeProvider(item.provider) && item.config?.whatsappMode !== 'agent_route' && item.config?.reusePolicy !== 'private');
  const existingParent = all.find(item => item.id === editing?.config?.parentChannelId);
  const accounts = existingParent && !accountCandidates.some(item => item.id === existingParent.id) ? [existingParent, ...accountCandidates] : accountCandidates;

  async function save(key: SetupProvider, persistedId?: string, onPersisted?: (id: string) => void) {
    return write(async () => {
      const draft = drafts[key] ?? emptyDraft(key);
      const definition = CHANNEL_PROVIDERS.find(item => item.provider === key);
      const raw = safeJson(draft.config);
      const config = routeProvider(key) ? {
        ...raw, whatsappMode: mode,
        ...(mode === 'account' ? { reusePolicy: raw.reusePolicy === 'private' ? 'private' : 'public', phoneNumber: raw.phoneNumber } : { autoStart: false, typingIndicator: false }),
      } : raw;
      if (key === 'whatsapp' && mode === 'account' && !String(config.phoneNumber || config.bridgeId || '').trim()) throw Error('Select or enter a WhatsApp bridge phone number first.');
      const id = editing?.id ?? persistedId;
      const body = {
        name: draft.name.trim() || emptyDraft(key).name, config,
        ...(key === 'whatsapp' ? { phoneNumber: String(config.phoneNumber || ''), bridgeId: String(config.bridgeId || '') || undefined } : {}),
        ...(!id && key === 'whatsapp_business' ? { externalId: String(config.phoneNumberId || '') || undefined } : {}),
        ...(!id ? { provider: key } : {}),
      };
      const channel = await api<Channel>(id ? `/channels/${segment(id)}` : '/channels', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      onPersisted?.(channel.id); setEditing(channel);
      if (draft.credentials.trim() && definition?.credentialFields.length && !(routeProvider(key) && mode === 'agent_route')) {
        await api(`/channels/${segment(channel.id)}/credentials`, {method: 'PUT', body: JSON.stringify({credentials: safeJson(draft.credentials)})});
        updateDraft(key, {credentials: ''});
      }
      if (!id && key === 'whatsapp_business' && mode !== 'agent_route' && startAfterCreate) await api(`/channels/${segment(channel.id)}/start`, {method: 'POST'});
      await reload();
      setNotice({text: `${definition?.label ?? key} channel ${id ? 'updated' : 'saved'}.`});
      return channel.id;
    });
  }

  return <>
    {notice ? <p className={`message${notice.error ? ' error' : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.text}</p> : null}
    {loading ? <p role="status">Loading messaging channels…</p> : <ChannelsPage
      channels={channels} allChannels={all} runtimeStatuses={runtime} emailTokenMetadata={mail} displayedAgents={agents} saving={saving}
      onRefresh={() => void refresh()} onAddChannel={() => open(null)} onEditChannel={open} onShareChannel={setSharing}
      onDeleteChannel={channel => { if (window.confirm(`Delete channel “${channel.name}”? This cannot be undone.`)) void change(() => api(`/channels/${segment(channel.id)}`, {method:'DELETE'}), 'Channel deleted.'); }}
      onStartChannel={channel => void change(() => api(`/channels/${segment(channel.id)}/start`, {method:'POST'}), 'Channel start requested.')}
      onStopChannel={channel => void change(() => api(`/channels/${segment(channel.id)}/stop`, {method:'POST'}), 'Channel stop requested.')}
      onConnectZohoMail={(channel, mailboxEmail) => void change(() => connectZoho(channel.id, mailboxEmail), 'Complete Zoho sign-in in your browser, then click Refresh here.')}
      onDisconnectZohoMail={channel => { if (window.confirm('Disconnect Zoho Mail from this workspace?')) void change(() => api(`/channels/${segment(channel.id)}/credentials`, {method:'DELETE'}), 'Zoho Mail disconnected.'); }}
      onRefreshZohoMail={() => void refresh()}
    />}
    {editing !== undefined ? <ChannelSetupModal
      editingChannel={editing} addChannelStep={step} setAddChannelStep={setStep} activeSetupProvider={provider} setActiveSetupProvider={setProvider}
      activeProviderDefinition={CHANNEL_PROVIDERS.find(item => item.provider === provider) ?? CHANNEL_PROVIDERS[0]}
      activeDraft={drafts[provider] ?? emptyDraft(provider)} user={user} agents={agents} displayedAgents={agents}
      whatsappSetupMode={mode} setWhatsappSetupMode={setMode} startAfterCreate={startAfterCreate} setStartAfterCreate={setStartAfterCreate}
      whatsappAccountChannels={accounts} whatsappBusinessSenders={senders} runtimeStatuses={runtime} isWhatsAppRoute={routeProvider(provider) && mode === 'agent_route'}
      whatsappRouteUsers={users.filter(functionallyActiveUserWithPhone)} organizationUsersLoading={organizationUsersLoading} saving={saving}
      updateChannelDraft={updateDraft} saveChannelFromDialog={save} onClose={() => {setEditing(undefined); setDrafts({});}}
    /> : null}
    {sharing ? <ChannelSharingModal channel={sharing} onClose={() => setSharing(null)} onChanged={refresh} /> : null}
  </>;
}
