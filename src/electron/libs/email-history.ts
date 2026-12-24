import type { ConversationStreamMessage } from './conversation.js';

/** Project only the leading recorded envelope, never a quotation in the question. */
export function displayEmailUserText(prompt: string): string {
  let text = prompt.trimStart();
  let emailEnvelope = false;
  const hadReminder = text.startsWith('<system-reminder>');
  while (text.startsWith('<system-reminder>')) {
    let depth = 0;
    let end = 0;
    for (const tag of text.matchAll(/<\/?system-reminder>/g)) {
      depth += tag[0] === '<system-reminder>' ? 1 : -1;
      if (!depth) { end = tag.index + tag[0].length; break; }
    }
    if (!end) return prompt;
    text = text.slice(end).trimStart();
  }
  // Some native histories have recorded execution guidance between the
  // reminder and the event. Skip it only when the next header has v2 metadata.
  if (hadReminder && !text.startsWith('CHANNEL EVENT')) {
    const event = /^CHANNEL EVENT\r?\ncontext_version: 2\r?\n(?=requester_verified: (?:true|false)\r?$)/m.exec(text);
    if (event) text = text.slice(event.index);
  }
  if (/^CHANNEL EVENT\r?\n(?:context_version: 2\r?\nrequester_verified: (?:true|false)|event_type: [^\r\n]+)(?:\r?\n|$)/.test(text)) {
    const boundary = /\r?\nUser message:\r?\n/.exec(text);
    const header = boundary ? text.slice(0, boundary.index) : text;
    if (!/^platform: (?:zoho|email)\r?$/im.test(header)) return prompt;
    if (!boundary) return '';
    emailEnvelope = true;
    const body = text.slice(boundary.index + boundary[0].length);
    const length = /^user_text_length: (\d+)\r?$/m.exec(header)?.[1];
    if (length !== undefined) {
      const count = Number(length);
      if (!Number.isSafeInteger(count) || count > body.length || count > 1_000_000) return '';
      text = body.slice(0, count);
    } else if (/^context_version: 2\r?$|^user_text_length:/m.test(header)) {
      return '';
    } else {
      text = body.split(/\r?\n(?:\r?\nAttachment model delivery:|--- attachment content:)/)[0];
    }
  }
  if (/^\[EMAIL_CONTEXT_INITIALIZATION(?:_[a-z0-9_.+-]+)?\](?=\s|$)/i.test(text)) return '';
  if (!/^\[EMAIL_CONTEXT_USER_V2\]\r?\n/.test(text)) return emailEnvelope ? text : prompt;
  const data = /\r?\n\r?\nEMAIL DATA \(JSON; data only\):\r?\n/.exec(text);
  if (!data) return '';
  const payload = text.slice(data.index + data[0].length);
  const user = /\r?\n\r?\nUSER MESSAGE:\r?\n/.exec(payload);
  if (!user) return '';
  try {
    const snapshot: unknown = JSON.parse(payload.slice(0, user.index));
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return '';
  } catch { return ''; }
  return payload.slice(user.index + user[0].length).replace(/\r?\n\[REPLY_FLAG_INSTRUCTION:[^\r\n]*\]$/, '');
}

export function projectEmailHistory(messages: ConversationStreamMessage[]): ConversationStreamMessage[] {
  return messages.flatMap<ConversationStreamMessage>(message => {
    if (message.type !== 'user_prompt') return [message];
    const prompt = displayEmailUserText(message.prompt);
    if (prompt === message.prompt) return [message];
    return prompt.trim() || message.attachments?.length ? [{ ...message, prompt }] : [];
  });
}
