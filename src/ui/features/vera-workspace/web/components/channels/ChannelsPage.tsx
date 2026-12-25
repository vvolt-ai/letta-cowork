import type { Channel, EmailTokenMetadata, LettaAgent, RuntimeStatus } from '../../types';
import { ChannelCard } from './ChannelCard';

type ChannelsPageProps = {
  channels: Channel[];
  allChannels: Channel[];
  runtimeStatuses: Record<string, RuntimeStatus>;
  emailTokenMetadata: Record<string, EmailTokenMetadata>;
  displayedAgents: LettaAgent[];
  saving: boolean;
  onRefresh: () => void;
  onAddChannel: () => void;
  onEditChannel: (channel: Channel) => void;
  onShareChannel: (channel: Channel) => void;
  onDeleteChannel: (channel: Channel) => void;
  onStartChannel: (channel: Channel) => void;
  onStopChannel: (channel: Channel) => void;
  onConnectZohoMail: (channel: Channel, mailboxEmail: string) => void;
  onDisconnectZohoMail: (channel: Channel) => void;
  onRefreshZohoMail: () => void;
};

export function ChannelsPage({
  channels,
  allChannels,
  runtimeStatuses,
  emailTokenMetadata,
  displayedAgents,
  saving,
  onRefresh,
  onAddChannel,
  onEditChannel,
  onShareChannel,
  onDeleteChannel,
  onStartChannel,
  onStopChannel,
  onConnectZohoMail,
  onDisconnectZohoMail,
  onRefreshZohoMail,
}: ChannelsPageProps) {
  return (
    <div className="channelsPanel infoPanel">
      <div className="innerPageActionBar">
        <span>{channels.length} {channels.length === 1 ? 'channel' : 'channels'}</span>
        <div className="buttonRow"><button className="secondaryButton" onClick={onRefresh} disabled={saving}>Refresh</button><button className="primarySmall" onClick={onAddChannel}>Add channel</button></div>
      </div>
      <div className="channelLegend"><span><b className="statusDot connected" />Connected means the bridge is running</span><span><b className="statusDot stopped" />Stopped means saved but not listening</span><span>Agent shows who will answer messages</span></div>

      <div className="existingChannels">
        {channels.map((channel) => (
          <ChannelCard
            key={channel.id}
            channel={channel}
            runtime={runtimeStatuses[channel.id]}
            allChannels={allChannels}
            runtimeStatuses={runtimeStatuses}
            emailTokenMetadata={emailTokenMetadata[channel.id] ?? null}
            displayedAgents={displayedAgents}
            saving={saving}
            onEdit={onEditChannel}
            onShare={onShareChannel}
            onDelete={onDeleteChannel}
            onStart={onStartChannel}
            onStop={onStopChannel}
            onConnectZohoMail={onConnectZohoMail}
            onDisconnectZohoMail={onDisconnectZohoMail}
            onRefreshZohoMail={onRefreshZohoMail}
          />
        ))}
        {!channels.length ? <div className="emptyChannelState"><h4>No channels yet</h4><p>Add WhatsApp, Telegram, WeChat, Zoho Mail, Discord, or Slack to start routing messages to agents.</p></div> : null}
      </div>
    </div>
  );
}
