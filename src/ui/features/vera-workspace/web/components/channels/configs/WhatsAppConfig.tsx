import { useEffect } from 'react';
import type { AuthUser, Channel, ChannelDraft, OrganizationUser, RuntimeStatus, SetupProvider } from '../../../types';
import { getUserLabel, readJsonArrayText, readJsonBool, readJsonField, setJsonArrayFromText, setJsonField, setJsonValue } from '../../../utils';
import { FieldLabel, HelpTooltip } from '../FieldHelp';
import type { UpdateChannelDraft } from '../types';

type WhatsAppMode = 'account' | 'agent_route';

type WhatsAppModeSelectorProps = {
  draft: ChannelDraft;
  provider: Extract<SetupProvider, 'whatsapp' | 'whatsapp_business'>;
  mode: WhatsAppMode;
  accountChannels: Channel[];
  runtimeStatuses: Record<string, RuntimeStatus>;
  setMode: (mode: WhatsAppMode) => void;
  setStartAfterCreate: (value: boolean) => void;
  updateChannelDraft: UpdateChannelDraft;
};

export function WhatsAppModeSelector({
  draft,
  provider,
  mode,
  accountChannels,
  runtimeStatuses,
  setMode,
  setStartAfterCreate,
  updateChannelDraft,
}: WhatsAppModeSelectorProps) {
  return (
    <div className="optionPanel">
      <div className="optionTitleRow"><div className="optionTitle">WhatsApp number</div><HelpTooltip content="Choose whether this channel adds a new connected number or routes messages through an existing number." label="About WhatsApp number mode" /></div>
      <div className="choiceGrid">
        <label className={mode === 'agent_route' ? 'choiceCard selectedChoice' : 'choiceCard'}>
          <input
            type="radio"
            name="whatsappSetupMode"
            checked={mode === 'agent_route'}
            onChange={() => {
              setMode('agent_route');
              setStartAfterCreate(false);
              updateChannelDraft(provider, {
                config: setJsonValue(
                  setJsonValue(
                    setJsonValue(draft.config, 'whatsappMode', 'agent_route'),
                    'routeType',
                    'dm_server',
                  ),
                  'replyAllowed',
                  true,
                ),
              });
            }}
          />
          <span className="choiceCardTitle"><strong>Use existing number</strong><HelpTooltip content={`Create a separate agent route while reusing an already connected ${provider === 'whatsapp_business' ? 'WhatsApp Business sender' : 'WhatsApp session'}.`} label="About using an existing number" /></span>
        </label>
        <label className={mode === 'account' ? 'choiceCard selectedChoice' : 'choiceCard'}>
          <input
            type="radio"
            name="whatsappSetupMode"
            checked={mode === 'account'}
            onChange={() => {
              setMode('account');
              setStartAfterCreate(false);
              updateChannelDraft(provider, {
                config: setJsonValue(
                  setJsonValue(
                    setJsonValue(
                      setJsonValue(draft.config, 'whatsappMode', 'account'),
                      'parentChannelId',
                      undefined,
                    ),
                    'routeType',
                    undefined,
                  ),
                  'reusePolicy',
                  readJsonField(draft.config, 'reusePolicy') === 'private' ? 'private' : 'public',
                ),
              });
            }}
          />
          <span className="choiceCardTitle"><strong>{provider === 'whatsapp_business' ? 'Use new sender' : 'Add new number'}</strong><HelpTooltip content={provider === 'whatsapp_business' ? 'Assign an available company-managed Meta sender to this channel.' : 'Connect a phone number. Vera reuses a matching bridge when available or starts QR setup.'} label="About adding a WhatsApp number" /></span>
        </label>
      </div>

      {mode === 'agent_route' ? (
        <label>
          <FieldLabel help={`The connected ${provider === 'whatsapp_business' ? 'WhatsApp Business sender' : 'WhatsApp account'} whose runtime this route will reuse.`}>{`Existing ${provider === 'whatsapp_business' ? 'WhatsApp Business sender' : 'WhatsApp account'}`}</FieldLabel>
          <select
            value={readJsonField(draft.config, 'parentChannelId')}
            onChange={(event) => updateChannelDraft(provider, {
              config: setJsonField(draft.config, 'parentChannelId', event.target.value),
            })}
          >
            <option value="">Select {provider === 'whatsapp_business' ? 'WhatsApp Business sender' : 'WhatsApp account'}...</option>
            {accountChannels.map((channel) => <option key={channel.id} value={channel.id}>{formatWhatsAppAccountLabel(channel, runtimeStatuses[channel.id])}</option>)}
          </select>
          {!accountChannels.length ? <span className="fieldHint warning">No reusable {provider === 'whatsapp_business' ? 'WhatsApp Business sender channels' : 'WhatsApp account channels'} found. Add one first.</span> : null}
        </label>
      ) : null}
    </div>
  );
}

type WhatsAppConnectConfigProps = {
  draft: ChannelDraft;
  isRoute: boolean;
  startAfterCreate: boolean;
  setStartAfterCreate: (value: boolean) => void;
  updateChannelDraft: UpdateChannelDraft;
};

export function WhatsAppConnectConfig({ draft, isRoute, startAfterCreate, setStartAfterCreate, updateChannelDraft }: WhatsAppConnectConfigProps) {
  const phoneNumber = readJsonField(draft.config, 'phoneNumber');
  return (
    <div className="optionPanel greenPanel">
      {isRoute ? (
        <div className="compactInfoRow"><strong>Uses linked account</strong><HelpTooltip content="No QR scan is needed. The linked account owns the WhatsApp session while this route sends matching messages to its selected agent." label="About linked account routing" /></div>
      ) : (
        <>
          <label>
            <FieldLabel help="The WhatsApp number owned by this channel user. Vera saves it for admin ownership lookup, reuses a matching bridge, or starts QR setup when needed.">WhatsApp phone number</FieldLabel>
            <input
              type="tel"
              placeholder="+918849286808"
              maxLength={32}
              value={phoneNumber}
              onChange={(event) => {
                updateChannelDraft('whatsapp', {
                  config: setJsonValue(
                    setJsonValue(setJsonField(draft.config, 'phoneNumber', event.target.value), 'bridgeId', undefined),
                    'bridgeName',
                    undefined,
                  ),
                });
              }}
            />
          </label>
          <label className="checkboxLabel">
            <input type="checkbox" checked={startAfterCreate} onChange={(event) => setStartAfterCreate(event.target.checked)} />
            <FieldLabel help="Start the matched bridge or QR/session runtime immediately after saving.">Start after save</FieldLabel>
          </label>
        </>
      )}
    </div>
  );
}


type WhatsAppRouteRulesProps = {
  draft: ChannelDraft;
  routeUsers: OrganizationUser[];
  currentUser: AuthUser | null;
  provider: Extract<SetupProvider, 'whatsapp' | 'whatsapp_business'>;
  organizationUsersLoading: boolean;
  updateChannelDraft: UpdateChannelDraft;
};

export function WhatsAppRouteRules({ draft, routeUsers, currentUser, provider, organizationUsersLoading, updateChannelDraft }: WhatsAppRouteRulesProps) {
  const routeType = readJsonField(draft.config, 'routeType') || 'dm_server';

  useEffect(() => {
    if (organizationUsersLoading || !currentUser) return;

    const currentRouteType = readJsonField(draft.config, 'routeType');
    const currentRouteUserId = readJsonField(draft.config, 'routeUserId');
    const loggedInRouteUser = routeUsers.find((routeUser) =>
      routeUser.id === currentUser.id ||
      (!!routeUser.email && !!currentUser.email && routeUser.email.toLowerCase() === currentUser.email.toLowerCase()),
    );
    const defaultRouteUserId = loggedInRouteUser?.id || currentUser.id;
    const defaultSenderJid = loggedInRouteUser?.phoneNumber || currentUser.phoneNumber || undefined;

    if (currentRouteType && currentRouteUserId) return;

    let nextConfig = draft.config;
    if (!currentRouteType) nextConfig = setJsonField(nextConfig, 'routeType', 'dm_server');
    if (!currentRouteUserId) {
      nextConfig = setJsonValue(
        setJsonField(nextConfig, 'routeUserId', defaultRouteUserId),
        'senderJid',
        defaultSenderJid,
      );
    }

    if (nextConfig !== draft.config) {
      updateChannelDraft(provider, { config: nextConfig });
    }
  }, [currentUser, draft.config, organizationUsersLoading, provider, routeUsers, updateChannelDraft]);

  return (
    <div className="optionPanel">
      <div className="optionTitleRow"><div className="optionTitle">WhatsApp route</div><HelpTooltip content="Defines which WhatsApp messages go to this route and whether its agent may reply." label="About WhatsApp routes" /></div>
      {routeType !== 'mention' && routeType !== 'fallback' ? (
        <label>
          <FieldLabel help="The Vera profile whose phone number must match the incoming WhatsApp sender.">Sender Vera profile</FieldLabel>
          <select
            value={readJsonField(draft.config, 'routeUserId')}
            onChange={(event) => {
              const selectedUser = routeUsers.find((user) => user.id === event.target.value);
              updateChannelDraft(provider, {
                config: setJsonValue(
                  setJsonField(draft.config, 'routeUserId', selectedUser?.id || ''),
                  'senderJid',
                  selectedUser?.phoneNumber || undefined,
                ),
              });
            }}
          >
            <option value="">{organizationUsersLoading ? 'Loading profiles...' : 'Select registered Vera profile'}</option>
            {routeUsers.map((user) => <option key={user.id} value={user.id}>{getUserLabel(user)}</option>)}
          </select>
          {routeUsers.length === 0 && !organizationUsersLoading ? (
            <span className="fieldHint warning">No active organization profiles with phone numbers found. Add a phone number to the Vera profile first.</span>
          ) : null}
        </label>
      ) : null}

      {routeType === 'group_sender' || routeType === 'fallback' ? (
        <label>
          <FieldLabel help="Optional WhatsApp group identifier used to limit this route to one group.">Group JID</FieldLabel>
          <input placeholder="120363...@g.us" value={readJsonField(draft.config, 'groupJid')} onChange={(event) => updateChannelDraft(provider, { config: setJsonField(draft.config, 'groupJid', event.target.value) })} />
        </label>
      ) : null}

      {routeType === 'mention' ? (
        <label>
          <FieldLabel help="Comma-separated names that trigger this route when mentioned. Do not include @.">Mention aliases</FieldLabel>
          <input placeholder="shelly, bhavy" value={readJsonArrayText(draft.config, 'mentionAliases')} onChange={(event) => updateChannelDraft(provider, { config: setJsonArrayFromText(draft.config, 'mentionAliases', event.target.value.replace(/@/g, '')) })} />
        </label>
      ) : null}

      <label className="checkboxLabel">
        <input type="checkbox" checked={readJsonBool(draft.config, 'replyAllowed', true)} onChange={(event) => updateChannelDraft(provider, { config: setJsonValue(draft.config, 'replyAllowed', event.target.checked) })} />
        <FieldLabel help="Allow the selected agent to send replies through the linked WhatsApp account.">Allow this route's agent to reply</FieldLabel>
      </label>
    </div>
  );
}

type WhatsAppAccountRulesProps = {
  draft: ChannelDraft;
  provider: Extract<SetupProvider, 'whatsapp' | 'whatsapp_business'>;
  updateChannelDraft: UpdateChannelDraft;
};

export function WhatsAppAccountRules({ draft, provider, updateChannelDraft }: WhatsAppAccountRulesProps) {
  const reusePolicy = readJsonField(draft.config, 'reusePolicy') === 'private' ? 'private' : 'public';
  return (
    <div className="optionPanel">
      <div className="optionTitleRow"><div className="optionTitle">Account access</div><HelpTooltip content="Controls inbound sender access and whether agent routes can select this connected number. Unregistered senders and users outside the organization are always blocked. Credentials are never shared." label="About WhatsApp account access" /></div>
      <div className="choiceGrid">
        <label className={reusePolicy === 'public' ? 'choiceCard selectedChoice' : 'choiceCard'}>
          <input type="radio" name="whatsappReusePolicy" checked={reusePolicy === 'public'} onChange={() => updateChannelDraft(provider, { config: setJsonField(draft.config, 'reusePolicy', 'public') })} />
          <span className="choiceCardTitle"><strong>Reusable</strong><HelpTooltip content="Allow verified active members of this Vera organization and show this number so agent routes can reuse its session. Non-members are dropped before the agent." label="About reusable WhatsApp accounts" /></span>
        </label>
        <label className={reusePolicy === 'private' ? 'choiceCard selectedChoice' : 'choiceCard'}>
          <input type="radio" name="whatsappReusePolicy" checked={reusePolicy === 'private'} onChange={() => updateChannelDraft(provider, { config: setJsonField(draft.config, 'reusePolicy', 'private') })} />
          <span className="choiceCardTitle"><strong>Private</strong><HelpTooltip content="Only the channel owner and explicitly shared Vera users whose profile phone matches the sender are processed. Other senders are dropped before the agent and receive no response. This number is also hidden from new routes." label="About private WhatsApp accounts" /></span>
        </label>
      </div>
      {provider === 'whatsapp' ? (
        <>
          <label className="checkboxLabel"><input type="checkbox" checked={readJsonBool(draft.config, 'selfChatMode')} onChange={(event) => updateChannelDraft(provider, { config: setJsonValue(draft.config, 'selfChatMode', event.target.checked) })} /><FieldLabel help="Allow the agent to respond to messages sent by the connected WhatsApp account itself.">Self chat mode</FieldLabel></label>
          <label className="checkboxLabel"><input type="checkbox" checked={readJsonBool(draft.config, 'respondToGroups')} onChange={(event) => updateChannelDraft(provider, { config: setJsonValue(draft.config, 'respondToGroups', event.target.checked) })} /><FieldLabel help="Allow the agent to process messages posted in WhatsApp groups.">Respond to group messages</FieldLabel></label>
          <label className="checkboxLabel"><input type="checkbox" checked={readJsonBool(draft.config, 'respondOnlyWhenMentioned')} onChange={(event) => updateChannelDraft(provider, { config: setJsonValue(draft.config, 'respondOnlyWhenMentioned', event.target.checked) })} /><FieldLabel help="In groups, reply only when a message directly mentions the connected account or an alias.">Respond only when mentioned</FieldLabel></label>
        </>
      ) : null}
    </div>
  );
}

function formatWhatsAppAccountLabel(channel: Channel, runtime?: RuntimeStatus) {
  const phone = formatWhatsAppAccountPhone(channel, runtime);
  return phone ? `${channel.name} (${phone})` : channel.name;
}

function formatWhatsAppAccountPhone(channel?: Channel, runtime?: RuntimeStatus) {
  const value = runtime?.selfJid || channel?.externalId || channel?.config?.selfJid || channel?.config?.phoneNumber;
  if (typeof value !== 'string' || !value.trim()) return '';
  const trimmed = value.trim();
  const digits = trimmed.replace(/@s\.whatsapp\.net$|@lid$/i, '').replace(/\D+/g, '');
  if (digits.length >= 7) return `+${digits}`;
  return trimmed;
}
