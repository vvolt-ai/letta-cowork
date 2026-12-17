import type { ChannelDraft } from '../../../types';
import { readJsonBool, readJsonField, setJsonField, setJsonValue } from '../../../utils';
import { FieldLabel } from '../FieldHelp';
import type { UpdateChannelDraft } from '../types';

type DiscordReplyRulesProps = {
  draft: ChannelDraft;
  updateChannelDraft: UpdateChannelDraft;
};

export function DiscordSetupPrerequisites() {
  return (
    <section className="discordSetupGuide optionPanel" aria-labelledby="discordSetupGuideTitle">
      <div className="discordSetupGuideHeader">
        <div>
          <span className="discordSetupGuideEyebrow">Before you continue</span>
          <strong id="discordSetupGuideTitle">Create and invite a Discord bot</strong>
        </div>
        <a
          className="secondaryButton discordSetupGuideLink"
          href="https://discord.com/developers/applications"
          target="_blank"
          rel="noreferrer"
        >
          Open Developer Portal ↗
        </a>
      </div>

      <p>Complete these Discord steps first. Vera uses a bot token and the Discord Gateway: no bot code, separate webhook, or <strong>Interactions Endpoint URL</strong> is needed. You will paste the token privately in <strong>Setup &amp; rules</strong>.</p>

      <ol>
        <li>
          Open the <strong>Discord Developer Portal</strong>. Select your existing application, or click <strong>New Application</strong> to create one. New applications normally already include a bot user.
        </li>
        <li>
          Open <strong>Bot → Privileged Gateway Intents</strong>, enable <strong>Message Content Intent</strong>, and save changes if prompted.
        </li>
        <li>
          Under <strong>Bot → Token</strong>, obtain the bot token for a new bot using <strong>Reset Token</strong>. For an existing bot, reuse its authorized saved token; reset only if necessary, because this invalidates the previous token. Token formats vary. Never share it in chat or screenshots, and do not use the Application ID, Public Key, or Client Secret instead.
        </li>
        <li>
          Open <strong>Installation</strong> and enable <strong>Guild Install</strong>. <strong>User Install</strong> alone is not sufficient for this message-based bot connection.
        </li>
        <li>
          Under <strong>Install Link</strong>, select <strong>Discord Provided Link</strong>. In <strong>Default Install Settings → Guild Install</strong>, include the <code>bot</code> scope. <code>applications.commands</code> is optional for this connection; ordinary Vera messages do not require slash-command registration.
        </li>
        <li>
          Grant <strong>View Channels</strong>, <strong>Send Messages</strong>, and <strong>Read Message History</strong> for basic chat. Add <strong>Attach Files</strong>, <strong>Send Messages in Threads</strong>, <strong>Create Public Threads</strong>, or <strong>Add Reactions</strong> only for the workflows you need. Do not grant <strong>Administrator</strong> as a shortcut.
        </li>
        <li>
          Copy the install link, open it, choose <strong>Add to server</strong>, select the intended server, and click <strong>Authorize</strong>. You need permission to manage/install apps in that server. Confirm the bot appears in its member list; it may remain offline until Vera starts the connection.
        </li>
        <li>
          In Discord, restrict the bot’s effective <strong>View Channel</strong> permissions to the intended channels/categories. Then continue in Vera, enter the token in <strong>Setup &amp; rules → Bot token</strong>, save the channel, and click <strong>Start</strong> if it is stopped.
        </li>
      </ol>
      <p><strong>Alternative invite route:</strong> If you use <strong>OAuth2 → URL Generator</strong>, select <code>bot</code> and the same minimal permissions, then open the generated URL to authorize your server. You do not need both installation routes.</p>
    </section>
  );
}

export function DiscordReplyRules({ draft, updateChannelDraft }: DiscordReplyRulesProps) {
  return (
    <div className="optionPanel">
      <label>
        <FieldLabel help="Controls who can start a direct-message conversation with the bot.">DM policy</FieldLabel>
        <select value={readJsonField(draft.config, 'dmPolicy') || 'pairing'} onChange={(event) => updateChannelDraft('discord', { config: setJsonField(draft.config, 'dmPolicy', event.target.value) })}>
          <option value="pairing">Pairing (require explicit pairing)</option>
          <option value="allowlist">Allowlist (only allowed users)</option>
          <option value="open">Open (respond to all DMs)</option>
        </select>
      </label>
      <label className="checkboxLabel">
        <input type="checkbox" checked={readJsonBool(draft.config, 'respondToGroups')} onChange={(event) => updateChannelDraft('discord', { config: setJsonValue(draft.config, 'respondToGroups', event.target.checked) })} />
        <FieldLabel help="Allow the agent to process messages posted in Discord server channels.">Respond to group messages</FieldLabel>
      </label>
      <label className="checkboxLabel">
        <input type="checkbox" checked={readJsonBool(draft.config, 'respondOnlyWhenMentioned')} onChange={(event) => updateChannelDraft('discord', { config: setJsonValue(draft.config, 'respondOnlyWhenMentioned', event.target.checked) })} />
        <FieldLabel help="In server channels, reply only when a message directly mentions the bot.">Respond only when mentioned</FieldLabel>
      </label>
    </div>
  );
}
