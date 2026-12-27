import { SESSION_CAPABILITIES_HEADING } from '../../../electron/libs/runner/session-capabilities';
import { VOICE_PROGRESS_PROMPT } from '../../../electron/libs/runner/voice-progress';

import type { TimelineEntry } from './types';
import type { UserPromptMessage } from '../../types';

const runtimeOrigins = new Set(['task_notification', 'cron', 'subagent', 'system']);

// Same generated-header signatures as Vera's conversation display boundary.
// These are presentation hints only, never sender identity or authorization.
const generatedReminder =
  /^(?:Vera execution budget for this request only:|Vera runtime tool context \(internal display metadata\):|This is an automated message providing (?:context about the user's environment|information about you|execution environment details)|Referenced (?:scoped|channel) environment names \(values hidden\):|Use direct Vera tools for normal reads\.)/;

/** Strip only complete, leading generated blocks. Preserve real/quoted text,
 * malformed wrappers and the stored transcript; the technical toggle is raw. */
export function displayUserPrompt(prompt: string): string {
  let rest = prompt;
  while (rest.trimStart().startsWith('<system-reminder>')) {
    const value = rest.trimStart();
    let depth = 0,
      end = -1,
      close = -1;
    for (const token of value.matchAll(/<\/?system-reminder>/g)) {
      depth += token[0] === '<system-reminder>' ? 1 : -1;
      if (depth === 0) {
        close = token.index;
        end = close + token[0].length;
        break;
      }
    }
    const body = value.slice('<system-reminder>'.length, close).trim();
    if (end < 0 || (!generatedReminder.test(body) && body !== VOICE_PROGRESS_PROMPT &&
        !body.startsWith(`${SESSION_CAPABILITIES_HEADING}\nExecution target: `)))
      break;
    rest = value.slice(end).trimStart();
  }
  return rest;
}

/** Display classification only, never trust/authorization. Legacy whole-record
 * wrappers can be hidden reversibly, but mixed prose, attachments and explicitly
 * user-origin messages must not disappear because they contain XML or JSON. */
export function isTechnicalMessage(message: UserPromptMessage): boolean {
  const prompt = message.prompt ?? '';
  const display = displayUserPrompt(prompt);
  // API user-role history can contain injected runtime reminders. Do not infer
  // human provenance from that role, or hide genuine prose after the prefix.
  if (display !== prompt && !display.trim() && !message.attachments?.length) return true;
  if (message.origin === 'user' || message.origin === 'channel') return false;
  if (message.origin && runtimeOrigins.has(message.origin)) return true;
  if (message.attachments?.length) return false;
  const text = message.prompt?.trim() ?? '';
  const wrapper = text.match(
    /^<(task-notification|system-alert|system-reminder|agent_memory)>[\s\S]*<\/\1>$/,
  );
  if (wrapper) {
    const close = `</${wrapper[1]}>`;
    if (text.indexOf(close) === text.length - close.length) return true;
  }
  if (!text.startsWith('{')) return false;
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const record = value as Record<string, unknown>;
    return (
      (record.type === 'system_alert' || record.type === 'heartbeat') &&
      typeof record.message === 'string' &&
      Object.keys(record).every((key) => ['type', 'message', 'time'].includes(key))
    );
  } catch {
    return false;
  }
}

export function isTechnicalHistoryEntry(entry: TimelineEntry): boolean {
  if (entry.kind === 'user') {
    const message = entry.message as UserPromptMessage;
    return (
      isTechnicalMessage(message) ||
      displayUserPrompt(message.prompt ?? '') !== (message.prompt ?? '')
    );
  }
  return entry.kind === 'activity_group' && !entry.isLive;
}

export function visibleChatEntries(
  entries: TimelineEntry[],
  showTechnical: boolean,
): TimelineEntry[] {
  if (showTechnical) return entries;
  return entries.flatMap((entry): TimelineEntry[] => {
    if (entry.kind !== 'user') return isTechnicalHistoryEntry(entry) ? [] : [entry];
    const message = entry.message as UserPromptMessage;
    if (isTechnicalMessage(message)) return [];
    const prompt = displayUserPrompt(message.prompt ?? '');
    return prompt === message.prompt ? [entry] : [{ ...entry, message: { ...message, prompt } }];
  });
}
