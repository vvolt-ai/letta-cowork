import type { ChannelDraft, ChannelProvider } from '../../types';

export type UpdateChannelDraft = (
  provider: ChannelProvider,
  patch: Partial<ChannelDraft>,
) => void;
