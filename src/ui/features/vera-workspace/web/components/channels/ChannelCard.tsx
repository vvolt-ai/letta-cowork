import { useState } from 'react';
import { CHANNEL_PROVIDERS } from '../../constants';
import type { Channel, EmailTokenMetadata, LettaAgent, RuntimeStatus } from '../../types';
import { displayChannelAgentName, displayEmailIdentity, getRuntimeDotClass, getRuntimeLabel } from '../../utils';

type ChannelCardProps = {
  channel: Channel;
  runtime?: RuntimeStatus;
  allChannels: Channel[];
  runtimeStatuses: Record<string, RuntimeStatus>;
  emailTokenMetadata: EmailTokenMetadata | null;
  displayedAgents: LettaAgent[];
  saving: boolean;
  onEdit: (channel: Channel) => void;
  onShare: (channel: Channel) => void;
  onDelete: (channel: Channel) => void;
  onStart: (channel: Channel) => void;
  onStop: (channel: Channel) => void;
  onConnectZohoMail: (channel: Channel, mailboxEmail: string) => void;
  onDisconnectZohoMail: (channel: Channel) => void;
  onRefreshZohoMail: () => void;
};

export function ChannelCard({
  channel,
  runtime,
  allChannels,
  runtimeStatuses,
  emailTokenMetadata,
  displayedAgents,
  saving,
  onEdit,
  onShare,
  onDelete,
  onStart,
  onStop,
  onConnectZohoMail,
  onDisconnectZohoMail,
  onRefreshZohoMail,
}: ChannelCardProps) {
  const [mailboxEmail, setMailboxEmail] = useState('');
  const [reconnectingZoho, setReconnectingZoho] = useState(false);
  const provider = CHANNEL_PROVIDERS.find((item) => item.provider === channel.provider);
  const isEmail = channel.provider === 'email';
  const metadataMatchesChannel = emailTokenMetadata?.channelId === channel.id;
  const hasZohoCredentials = Boolean(
    channel.hasCredentials || (metadataMatchesChannel && emailTokenMetadata?.hasCredentials),
  );
  const connectedEmail = displayEmailIdentity(metadataMatchesChannel ? emailTokenMetadata?.email : undefined);
  const connectedAccount = displayEmailIdentity(metadataMatchesChannel ? emailTokenMetadata?.accountId : undefined);
  const agentName = displayChannelAgentName(channel.config, displayedAgents);
  const isWhatsAppRoute = (channel.provider === 'whatsapp' || channel.provider === 'whatsapp_business') && channel.config?.whatsappMode === 'agent_route';
  const isExternalWhatsAppBridge = channel.provider === 'whatsapp' && channel.config?.whatsappMode === 'external_bridge';
  const parentChannelId = typeof channel.config?.parentChannelId === 'string' ? channel.config.parentChannelId : '';
  const parentChannel = parentChannelId ? allChannels.find((candidate) => candidate.id === parentChannelId) : undefined;
  const parentRuntime = parentChannelId ? runtimeStatuses[parentChannelId] : undefined;
  const effectiveRuntime = isWhatsAppRoute ? parentRuntime : runtime;
  const linkedWhatsAppPhone = formatWhatsAppLinkedPhone(parentRuntime?.selfJid || parentChannel?.externalId || parentChannel?.config?.selfJid || parentChannel?.config?.phoneNumber);
  const isOwner = channel.access?.owner !== false;
  const showZohoMailboxForm = isOwner && isEmail && (!hasZohoCredentials || reconnectingZoho);

  return (
    <article className="existingChannel">
      <div className="channelInfo">
        <h4>{provider?.icon || '📡'} {channel.name || provider?.label || channel.provider} <span className="pillBadge">{isOwner ? 'Owned' : 'Shared'}</span></h4>
        <p>
          {provider?.label || channel.provider} · {isEmail ? (hasZohoCredentials ? 'Zoho connected' : 'Zoho not connected') : isWhatsAppRoute ? 'Uses linked account' : channel.hasCredentials ? 'Credentials saved' : 'No credentials'}
          {isEmail ? null : <> · <span className={getRuntimeDotClass(effectiveRuntime)} /> {getRuntimeLabel(effectiveRuntime)}</>}
        </p>
        {isEmail && connectedEmail ? <p>Connected email: {connectedEmail}</p> : null}
        {isEmail && !connectedEmail && connectedAccount ? <p>Connected account: {connectedAccount}</p> : null}
        {isEmail && metadataMatchesChannel && emailTokenMetadata?.updatedAt ? <p>Connected updated: {new Date(emailTokenMetadata.updatedAt).toLocaleString()}</p> : null}
        {showZohoMailboxForm ? (
          <form onSubmit={(event) => {
            event.preventDefault();
            if (!saving && mailboxEmail.trim()) onConnectZohoMail(channel, mailboxEmail.trim());
          }}>
            <label>Primary Zoho mailbox address <input type="email" value={mailboxEmail} onChange={(event) => setMailboxEmail(event.target.value)} maxLength={254} autoComplete="off" required disabled={saving} /></label>
            <button className="primarySmall" type="submit" disabled={saving || !mailboxEmail.trim()}>{hasZohoCredentials ? 'Reconnect Zoho Mail' : 'Connect Zoho Mail'}</button>
            {hasZohoCredentials ? <button className="secondaryButton" type="button" disabled={saving} onClick={() => {
              setReconnectingZoho(false);
              setMailboxEmail('');
            }}>Cancel</button> : null}
          </form>
        ) : null}
        <p>Agent: {agentName}</p>
        {isWhatsAppRoute ? (
          <p>
            Linked {channel.provider === 'whatsapp_business' ? 'Business sender' : 'WhatsApp'}: {parentChannel ? parentChannel.name : parentChannelId ? `Missing account (${parentChannelId})` : 'Not selected'}
            {linkedWhatsAppPhone ? ` · ${linkedWhatsAppPhone}` : ''}
          </p>
        ) : null}
        {channel.provider === 'whatsapp' && runtime?.status === 'qr' ? (
          <div className="qrPanel">
            <p>Scan this QR code with WhatsApp</p>
            {runtime.qrDataUrl ? <img src={runtime.qrDataUrl} alt="WhatsApp QR code" /> : <p className="fieldHint warning">QR is being generated. Click Refresh or wait a moment.</p>}
          </div>
        ) : null}
        {isExternalWhatsAppBridge ? <p className="muted">Status is monitored from the external WhatsApp bridge.</p> : null}
        {runtime?.error && !isEmail ? <p className="errorText">{runtime.error}</p> : null}
      </div>
      <div className="buttonRow">
        {isOwner ? <button className="secondaryButton" onClick={() => onEdit(channel)} disabled={saving}>Edit</button> : null}
        {isOwner ? <button className="secondaryButton" onClick={() => onShare(channel)} disabled={saving}>Share</button> : null}
        {isOwner ? <button className="secondaryButton" onClick={() => onDelete(channel)} disabled={saving}>Delete</button> : null}
        {!isOwner ? <span className="muted">Shared {channel.access?.permission || 'read'} access</span> : null}
        {isOwner && isEmail ? (
          <>
            <button className="secondaryButton" onClick={onRefreshZohoMail} disabled={saving}>Refresh</button>
            {hasZohoCredentials && !reconnectingZoho ? <button className="secondaryButton" type="button" disabled={saving} onClick={() => {
              setMailboxEmail(connectedEmail);
              setReconnectingZoho(true);
            }}>Reconnect…</button> : null}
            {hasZohoCredentials ? <button className="dangerButton" onClick={() => onDisconnectZohoMail(channel)} disabled={saving}>Disconnect</button> : null}
          </>
        ) : isOwner && !isWhatsAppRoute ? (
          <>
            <button className="secondaryButton" onClick={() => onStart(channel)} disabled={saving || runtime?.status === 'connected' || runtime?.status === 'qr'}>Start</button>
            <button className="secondaryButton" onClick={() => onStop(channel)} disabled={saving || !runtime || runtime.status === 'stopped'}>Stop</button>
          </>
        ) : null}
      </div>
    </article>
  );
}

function formatWhatsAppLinkedPhone(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) return '';
  const trimmed = value.trim();
  const digits = trimmed.replace(/@s\.whatsapp\.net$|@lid$/i, '').replace(/\D+/g, '');
  if (digits.length >= 7) return `+${digits}`;
  return trimmed;
}
