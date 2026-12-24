const key = (scope: string, id: string) => `cowork.conversation-name.v1:${JSON.stringify([scope, id])}`;

export function readConversationName(scope: string | undefined, id: string): string | undefined {
  if (!scope || scope === ':') return;
  try {
    const name = localStorage.getItem(key(scope, id))?.trim();
    if (name && name.length <= 160) return name;
  } catch { /* The current session name stays available without local storage. */ }
}

export function writeConversationName(scope: string, id: string, name: string): void {
  if (!scope || scope === ':') return;
  try { localStorage.setItem(key(scope, id), name); }
  catch { /* Nonfatal: retain the in-memory title for this session. */ }
}
