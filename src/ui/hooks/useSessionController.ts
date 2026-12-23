import { useCallback, useEffect } from "react";

import { useAppStore } from "../store/useAppStore";

import type { CanUseToolResponse, ClientEvent } from "../types";

interface UseSessionControllerArgs {
  connected: boolean;
  sendEvent: (event: ClientEvent) => void;
}

export function useSessionController({ connected, sendEvent }: UseSessionControllerArgs) {
  const activeSessionId = useAppStore((s) => s.activeSessionId);
  const activeSession = useAppStore((s) => (activeSessionId ? s.sessions[activeSessionId] : undefined));
  const setActiveSessionId = useAppStore((s) => s.setActiveSessionId);
  const setIPCSendEvent = useAppStore((s) => s.setIPCSendEvent);
  const globalError = useAppStore((s) => s.globalError);
  const setGlobalError = useAppStore((s) => s.setGlobalError);
  const historyRequested = useAppStore((s) => s.historyRequested);
  const markHistoryRequested = useAppStore((s) => s.markHistoryRequested);
  const resolvePermissionRequest = useAppStore((s) => s.resolvePermissionRequest);
  const pendingStart = useAppStore((s) => s.pendingStart);
  const setSelectedModel = useAppStore((s) => s.setSelectedModel);

  const messages = activeSession?.messages ?? [];
  const permissionRequests = activeSession?.permissionRequests ?? [];

  // Initialize IPC send function and load sessions when connected
  useEffect(() => {
    if (connected && sendEvent) {
      setIPCSendEvent(sendEvent);
      // Load stored sessions from electron-store
      sendEvent({ type: "session.list" });
    }
  }, [connected, sendEvent, setIPCSendEvent]);

  useEffect(() => {
    if (!activeSessionId || !connected || !activeSession) return;
    if (!activeSession.hydrated && !historyRequested.has(activeSessionId)) {
      markHistoryRequested(activeSessionId);
      sendEvent({
        type: "session.history",
        payload: {
          sessionId: activeSessionId,
          lettaConnectionId: activeSession.lettaConnectionId ?? "",
        },
      });
    }
  }, [activeSession, activeSessionId, connected, historyRequested, markHistoryRequested, sendEvent]);

  useEffect(() => {
    if (!activeSessionId || !connected || !activeSession?.agentId) return;
    if (activeSession.permissionRequests.length > 0) return;

    void window.electron.recoverPendingApprovals(activeSessionId, activeSession.agentId)
      .catch((error) => {
        console.warn("Failed to recover pending approvals", { activeSessionId, error });
      });
  }, [activeSession?.agentId, activeSession?.permissionRequests.length, activeSessionId, connected]);

  const handleDeleteSession = useCallback((sessionId: string) => {
    sendEvent({ type: "session.delete", payload: { sessionId } });
  }, [sendEvent]);

  const handlePermissionResult = useCallback((
    toolUseId: string,
    result: CanUseToolResponse,
    scope: "once" | "tool" | "session" = "once"
  ) => {
    if (!activeSessionId || !activeSession) return;
    // Recovered runs are now auto-approved on resume; this path should rarely be reached.
    // If it does (race condition), let the normal permission response flow handle it.
    sendEvent({
      type: "permission.response",
      payload: { sessionId: activeSessionId, toolUseId, result, scope },
    });

    const selectedRequest = activeSession.permissionRequests.find(
      (request) => request.toolUseId === toolUseId
    );
    const resolvedRequests = result.behavior !== "allow" || scope === "once"
      ? activeSession.permissionRequests.filter((request) => request.toolUseId === toolUseId)
      : scope === "session"
        ? activeSession.permissionRequests.filter((request) => request.toolName !== "AskUserQuestion")
        : activeSession.permissionRequests.filter(
          (request) => request.toolName === selectedRequest?.toolName
        );

    for (const request of resolvedRequests) {
      resolvePermissionRequest(activeSessionId, request.toolUseId);
    }
  }, [activeSession, activeSessionId, resolvePermissionRequest, sendEvent]);

  // Check if Letta environment is configured
  const isLettaEnvConfigured = useCallback(async (agentIdOverride?: string) => {
    try {
      if (await window.electron.isVeraAuthenticated()) return true;
      const env = await window.electron.getLettaEnv();
      const baseUrl = env.LETTA_BASE_URL.trim();
      const apiKey = env.LETTA_API_KEY.trim();
      const agentId = agentIdOverride?.trim() || env.LETTA_AGENT_ID.trim();
      return baseUrl.length > 0 && apiKey.length > 0 && agentId.length > 0;
    } catch {
      return false;
    }
  }, []);

  // Handle opening a fresh conversation context - checks config first.
  // The first message sent from the main composer will create the session.
  const handleStartSessionClick = useCallback(async (setLettaEnvOpen?: (open: boolean) => void, agentId?: string) => {
    const trimmedAgentId = agentId?.trim();
    const configured = await isLettaEnvConfigured(trimmedAgentId);
    if (!configured) {
      if (setLettaEnvOpen) {
        setLettaEnvOpen(true);
      }
      return;
    }

    if (trimmedAgentId) {
      useAppStore.getState().setNewConversationAgentId(trimmedAgentId);
      try {
        const currentEnv = await window.electron.getLettaEnv();
        if (currentEnv.LETTA_AGENT_ID !== trimmedAgentId) {
          await window.electron.updateLettaEnv({
            ...currentEnv,
            LETTA_AGENT_ID: trimmedAgentId,
          });
        }
      } catch (err) {
        console.error("Failed to update agent in env:", err);
      }
    }

    setSelectedModel("");
    setActiveSessionId(null, false);
  }, [isLettaEnvConfigured, setActiveSessionId, setSelectedModel]);

  return {
    activeSessionId,
    globalError,
    setGlobalError,
    pendingStart,
    activeSession,
    messages,
    permissionRequests,
    handleDeleteSession,
    handlePermissionResult,
    isLettaEnvConfigured,
    handleStartSessionClick,
  };
}
