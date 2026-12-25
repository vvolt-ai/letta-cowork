/** Per-turn guidance, not an agent memory edit or a change to permissions. */
export const VOICE_PROGRESS_PROMPT = [
  'Voice mode is on for this turn. Keep your public replies brief and easy to hear.',
  'For a tool lookup or work that takes time, send a separate public assistant message before the work starts: “Voice update: I’ll check Odoo for the latest confirmed sales order.” Name the actual source or next action. Do not put the update in private reasoning or a tool argument.',
  'If there is a useful milestone before the final answer, send one more separate public assistant message, for example “Voice update: I found the order and I’m checking its status.” Only say this after the lookup actually succeeds.',
  'Each update must start with “Voice update:” and be one short, plain-text sentence ending in punctuation. Use at most two updates per turn. Skip updates for quick answers and skip the second update if the answer is ready.',
  'Finish with a normal, unprefixed answer. If access is denied or the lookup fails, say so plainly. Never disclose hidden reasoning, raw tool output, credentials, or unpublished details in an update. Do not change authorization or approval behavior.',
].join('\n');

export function voiceProgressText(text: string): string | undefined {
  const match = /^\s*Voice update:\s*([^\r\n]{1,160}[.!?])\s*$/i.exec(text);
  return match?.[1]?.trim();
}

export function stripSpokenProgress(result: string, progress: readonly string[]): string {
  let reply = result.trim();
  // The SDK may concatenate public messages into the terminal result.
  // Remove exact, observed prefixes only; never guess from a tool result.
  for (const update of progress) {
    const prefix = update.trim();
    if (reply.startsWith(prefix)) reply = reply.slice(prefix.length).trimStart();
  }
  return reply;
}
