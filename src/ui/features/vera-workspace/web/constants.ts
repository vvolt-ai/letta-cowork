import type { ChannelProviderDefinition } from './types';

export const TOKEN_KEY = 'coworkWeb.accessToken';
export const REFRESH_TOKEN_KEY = 'coworkWeb.refreshToken';
export const API_BASE = '/api';

export const CHANNEL_PROVIDERS: ChannelProviderDefinition[] = [
  { provider: 'telegram', label: 'Telegram', icon: '📱', help: 'Create a bot with @BotFather and paste the token here.', steps: ['Create a bot with @BotFather', 'Paste the bot token', 'Choose behavior rules', 'Create and start the channel'], configFields: [{ key: 'defaultAgentId', label: 'Default agent ID', placeholder: 'agent-...' }], credentialFields: [{ key: 'botToken', label: 'Bot token', placeholder: '123456:ABC-DEF...', secret: true, required: true }] },
  { provider: 'whatsapp', label: 'WhatsApp', icon: '💬', help: 'Enter a WhatsApp number. Vera silently reuses a matching registered bridge when one exists, otherwise it uses the normal Vera server QR/session setup path.', steps: ['Choose new number or route mode', 'Enter WhatsApp phone number', 'Save and start the channel', 'Scan QR from Linked Devices if prompted'], configFields: [{ key: 'defaultAgentId', label: 'Default agent ID', placeholder: 'agent-...' }], credentialFields: [] },
  {
    provider: 'whatsapp_business',
    label: 'WhatsApp Business',
    icon: '🟢',
    help: 'Official Meta WhatsApp Business Cloud API. Vera uses the active organization’s encrypted Meta credentials first, then the managed server fallback, and can discover the phone number ID from the actual sender number.',
    steps: ['Enter the WhatsApp Business sender number', 'Optionally enter its Meta phone number ID', 'Choose behavior rules', 'Create and start the channel'],
    configFields: [
      { key: 'phoneNumberId', label: 'Phone number ID (optional)', placeholder: 'Automatically discovered from sender number' },
      { key: 'defaultAgentId', label: 'Default agent ID', placeholder: 'agent-...' },
    ],
    credentialFields: [{ key: 'accessToken', label: 'Fallback Meta access token (optional)', placeholder: 'Used only when no company app token is configured', secret: true, required: false }],
  },
  {
    provider: 'wechat',
    label: 'WeChat',
    icon: '💚',
    help: 'Use WeChat iLink bot credentials or QR login flow when backend supports it.',
    steps: ['Generate/fill iLink credentials', 'Save Account ID and bot token', 'Configure behavior', 'Start channel'],
    configFields: [
      { key: 'baseUrl', label: 'Base URL', placeholder: 'https://ilinkai.weixin.qq.com' },
      { key: 'defaultAgentId', label: 'Default agent ID', placeholder: 'agent-...' },
    ],
    credentialFields: [
      { key: 'accountId', label: 'Account ID', placeholder: 'ilink_bot_id...', required: true },
      { key: 'botToken', label: 'Bot token', placeholder: 'WeChat iLink bot token', secret: true, required: true },
      { key: 'baseUrl', label: 'Base URL (optional)', placeholder: 'https://ilinkai.weixin.qq.com' },
    ],
  },
  { provider: 'email', label: 'Zoho Mail', icon: '📡', help: 'Connect Zoho Mail with OAuth. This only manages the inbox connection; no unread auto-sync setting is needed here.', steps: ['Create Zoho Mail channel', 'Connect Zoho OAuth', 'Choose default agent', 'Save channel'], configFields: [{ key: 'defaultAgentId', label: 'Default agent ID', placeholder: 'agent-...' }], credentialFields: [] },
  {
    provider: 'discord',
    label: 'Discord',
    icon: '🎮',
    help: 'Create a bot in Discord Developer Portal and paste the bot token.',
    steps: ['Create Discord application', 'Enable bot and message content intent', 'Paste bot token', 'Invite bot and start channel'],
    configFields: [
      { key: 'dmPolicy', label: 'DM policy', placeholder: 'pairing' },
      { key: 'defaultAgentId', label: 'Default agent ID', placeholder: 'agent-...' },
    ],
    credentialFields: [{ key: 'botToken', label: 'Bot token', placeholder: 'MTk4NjIyNDgzNDc...', secret: true, required: true }],
  },
  {
    provider: 'slack',
    label: 'Slack',
    icon: '💼',
    help: 'Create a Slack app, enable Socket Mode, then paste bot and app tokens.',
    steps: ['Create Slack app', 'Enable Socket Mode', 'Paste xoxb and xapp tokens', 'Start channel'],
    configFields: [{ key: 'defaultAgentId', label: 'Default agent ID', placeholder: 'agent-...' }],
    credentialFields: [
      { key: 'botToken', label: 'Bot token (xoxb-...)', placeholder: 'xoxb-...', secret: true, required: true },
      { key: 'appToken', label: 'App token (xapp-...)', placeholder: 'xapp-...', secret: true, required: true },
    ],
  },
];
