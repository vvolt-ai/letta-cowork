import { createSdkSession, resumeSdkSession, type DesktopSdkSessionOptions } from './sdk/index.js';
import { captureDesktopSdkScope } from './sdk/session.js';
import { ProviderDispatchedSession } from './provider-session.js';
import { ComputerSession } from './computer-session.js';
import { getOwnedRuntimeSessions } from './runtime-session-ownership.js';
import {
  DEFAULT_CWD,
  storeSession,
  removeSession,
  getSession,
  getActiveLettaSession,
  setActiveLettaSession,
} from './state.js';
import type { RunnerLettaSession, RunnerSession, RunnerOptions } from './types.js';
import type { CanUseToolResponse } from '@letta-ai/letta-agent-sdk';

const agentsByAccount = new Map<string, string>();
export type SessionOptions = DesktopSdkSessionOptions;
export function isValidLettaId(id: string | undefined): boolean {
  return Boolean(
    id &&
    /^(?:agent-|conv-|conversation-)[a-zA-Z0-9-]+$|^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(
      id,
    ),
  );
}
export function createSessionOptions(
  session: RunnerSession,
  model: string | undefined,
  permissionMode: RunnerOptions['permissionMode'],
  canUseTool: (name: string, input: unknown) => Promise<CanUseToolResponse>,
  lettaConnectionId?: string,
): SessionOptions {
  return {
    cwd: session.cwd ?? DEFAULT_CWD,
    model,
    permissionMode: permissionMode ?? 'unrestricted',
    canUseTool,
    lettaConnectionId,
  };
}
export function createOrResumeSession(
  options: RunnerOptions,
  canUseTool: (name: string, input: unknown) => Promise<CanUseToolResponse>,
): RunnerLettaSession {
  const scope = captureDesktopSdkScope(options.lettaConnectionId);
  const settings = {
    interactiveLocalMcp: options.interactiveLocalMcp === true && options.computerDeviceId == null,
    timing:options.timing,
    chatBrowserGrant: options.computerDeviceId == null ? options.chatBrowserGrant : undefined,
    onWorkerActivity: options.onWorkerActivity,
    allowProjectContextJobs: options.interactiveLocalMcp === true && options.computerDeviceId == null,
    reasoningEffort: options.reasoningEffort,
    ...createSessionOptions(
      options.session,
      options.model,
      options.permissionMode,
      canUseTool,
      options.lettaConnectionId,
    ),
    scope,
  };
  if (options.computerDeviceId != null) {
    return new ComputerSession({ ...settings, deviceId: options.computerDeviceId,
      scope, conversationId: options.resumeConversationId,
      agentId: options.preferredAgentId || options.agentScopeHint || (!options.resumeConversationId
        ? agentsByAccount.get(scope.key) || process.env.LETTA_AGENT_ID?.trim() : undefined),
    });
  }
  if (options.resumeConversationId) {
    if (!isValidLettaId(options.resumeConversationId))
      throw Error('Invalid conversation identity; no agent/account fallback was attempted.');
    if (getOwnedRuntimeSessions(options.resumeConversationId).some(session => session instanceof ComputerSession))
      throw Error('The previous computer turn must settle before switching computers.');
    if(scope.config.source==='vera')return new ProviderDispatchedSession({...settings,conversationId:options.resumeConversationId,agentId:options.preferredAgentId,agentScopeHint:options.agentScopeHint});
    return resumeSdkSession(options.resumeConversationId, {
      ...settings,
      agentId: options.preferredAgentId,
    });
  }
  const agentId =
    options.preferredAgentId?.trim() ||
    agentsByAccount.get(scope.key) ||
    process.env.LETTA_AGENT_ID?.trim();
  if(scope.config.source==='vera'){
    if(!agentId)throw Error('Choose a registered agent before starting a conversation.');
    return new ProviderDispatchedSession({...settings,agentId});
  }
  return createSdkSession(agentId, settings);
}
export async function initializeSession(
  session: RunnerLettaSession,
  _resumeConversationId: string | undefined,
  onSessionUpdate?: (updates: { lettaConversationId?: string;agentId?:string;lettaConnectionId?:string }) => void,
): Promise<{ sessionKey: string; currentSessionId: string }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      session.initialize(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error('SDK_SESSION_INITIALIZATION_TIMEOUT')), 90000);
      }),
    ]);
    if (!result.conversationId || !result.agentId)
      throw Error('Native SDK did not return canonical conversation/agent identity.');
    const key = result.conversationId;
    storeSession(key, session);
    if (session.accountScopeKey) agentsByAccount.set(session.accountScopeKey, result.agentId);
    onSessionUpdate?.({ lettaConversationId: key,agentId:result.agentId,...(session.connectionId?{lettaConnectionId:session.connectionId}:{}) });
    return { sessionKey: key, currentSessionId: key };
  } catch (error) {
    void session.abort().catch(() => undefined);
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
export function cleanupSession(sessionKey: string, session: RunnerLettaSession | null): void {
  // UI bookkeeping is not proof that native execution has stopped. The next
  // send may detach an abandoned local owner without claiming Stop succeeded.
  if (sessionKey && getSession(sessionKey) === session) removeSession(sessionKey);
  if (session && getActiveLettaSession() === session) setActiveLettaSession(null);
  session?.close?.();
}
export { getActiveLettaSession } from './state.js';
