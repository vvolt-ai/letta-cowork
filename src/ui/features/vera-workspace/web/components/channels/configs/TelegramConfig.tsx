import type { ChannelDraft } from '../../../types';
import { readJsonBool, setJsonValue } from '../../../utils';
import { FieldLabel } from '../FieldHelp';
import type { UpdateChannelDraft } from '../types';

type TelegramReplyRulesProps = {
  draft: ChannelDraft;
  updateChannelDraft: UpdateChannelDraft;
};

export function TelegramReplyRules({ draft, updateChannelDraft }: TelegramReplyRulesProps) {
  return (
    <div className="optionPanel">
      <label className="checkboxLabel">
        <input type="checkbox" checked={readJsonBool(draft.config, 'respondToGroups')} onChange={(event) => updateChannelDraft('telegram', { config: setJsonValue(draft.config, 'respondToGroups', event.target.checked) })} />
        <FieldLabel help="Allow the agent to process messages posted in Telegram groups.">Respond to group messages</FieldLabel>
      </label>
      <label className="checkboxLabel">
        <input type="checkbox" checked={readJsonBool(draft.config, 'respondOnlyWhenMentioned')} onChange={(event) => updateChannelDraft('telegram', { config: setJsonValue(draft.config, 'respondOnlyWhenMentioned', event.target.checked) })} />
        <FieldLabel help="In groups, reply only when a message directly mentions the bot.">Respond only when mentioned</FieldLabel>
      </label>
    </div>
  );
}
