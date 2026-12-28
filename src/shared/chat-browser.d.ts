export type ChatBrowserTarget = { conversationId: string; agentId: string; connectionId?: string };
export type ChatBrowserState = { id: string; url: string; title?: string; loading: boolean; shared: boolean; allowNavigation: boolean; parked: boolean; error?: string; closed?: boolean };
export type ChatBrowserBounds = { x: number; y: number; width: number; height: number };
