export interface ConversationUsage {
  limit: number;
  runsRead: number;
  incomplete: boolean;
  rows: { model: string; inputTokens: number | null; outputTokens: number | null; steps: number }[];
}
