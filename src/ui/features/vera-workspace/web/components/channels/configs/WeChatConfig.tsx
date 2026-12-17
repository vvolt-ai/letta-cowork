import type { ChannelDraft } from '../../../types';
import { readJsonField, setJsonField } from '../../../utils';
import { FieldLabel } from '../FieldHelp';
import type { UpdateChannelDraft } from '../types';

type WeChatReplyRulesProps = {
  draft: ChannelDraft;
  updateChannelDraft: UpdateChannelDraft;
};

export function WeChatReplyRules({ draft, updateChannelDraft }: WeChatReplyRulesProps) {
  return (
    <label>
      <FieldLabel help="Optional custom iLink API host. Leave blank to use the default WeChat endpoint.">WeChat API base URL</FieldLabel>
      <input placeholder="https://ilinkai.weixin.qq.com" value={readJsonField(draft.config, 'baseUrl')} onChange={(event) => updateChannelDraft('wechat', { config: setJsonField(draft.config, 'baseUrl', event.target.value) })} />
    </label>
  );
}
