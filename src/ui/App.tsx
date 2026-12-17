import { useCallback, useEffect, useRef, useState } from "react";

import { ActivityPanel } from "./features/activity/components/ActivityPanel";
import { SuperAdminPanel } from "./features/admin/SuperAdminPanel";
import { LoginScreen } from "./features/auth/components/LoginScreen";
import { ChatWorkspace } from "./features/chat/components/ChatWorkspace";
import { ProjectExplorerPanel } from "./features/chat/components/ProjectExplorerPanel";
import { StartSessionModal } from "./features/chat/components/StartSessionModal";
import { InnerPageLayout } from "./features/layout/components/InnerPageLayout";
import { WorkspaceLayout } from "./features/layout/components/WorkspaceLayout";
import { Sidebar } from "./features/sidebar/components/Sidebar";
import { useAutoRecoverStuckRuns } from "./hooks/useAutoRecoverStuckRuns";
import { useIPC } from "./hooks/useIPC";
import { useMessageWindow } from "./hooks/useMessageWindow";
import { useZohoEmail } from "./hooks/useZohoEmail";
import { useAppStore } from "./store/useAppStore";
import type { ServerEvent } from "./types";
import { useEmailAsInput } from "./hooks/useEmailAsInput";
import { useEmailSelection } from "./hooks/useEmailSelection";
import { ConfigurationTab } from "./features/sidebar/components/ConfigurationTab";
import { SkillsPanel } from "./features/skills/SkillsPanel";
import { VeraWorkspace } from './features/vera-workspace/VeraWorkspace';
import { DashboardWorkspace } from "./features/dashboard/DashboardWorkspace";
import { RunsDebuggerPanel } from "./features/runs-debugger";
import { SkillDownloadDialog } from "./features/settings/components/SkillDownloadDialog";
import { useDownloadSkill } from "./hooks/useDownloadSkill";
import { GlobalErrorToast } from "./features/system/components/GlobalErrorToast";
import { EmailDetailsDialog } from "./features/email/components/EmailDetailsDialog";
import { MemoryDialog } from "./features/settings/components/MemoryDialog";
import { McpSettings } from "./features/settings/components/McpSettings";
import { SecretManager } from "./features/settings/components/SecretManager/SecretManager";
import { EnvironmentSettings } from "./features/settings/components/EnvironmentSettings";
import { ChangeEnv } from "./features/settings/components/ChangeEnv";
import { useSessionController } from "./hooks/useSessionController";
import { useCoworkSettings } from "./hooks/useCoworkSettings";
import { useProcessEmailToAgent } from "./hooks/useProcessEmailToAgent";
import { useAuth } from "./hooks/useAuth";
import { SessionNotifications } from "./features/system/components/SessionNotifications";
import {AppUpdateNotice,AppUpdatesPanel} from './features/updates/DesktopUpdates';
import { SettingsWorkspace, type SettingsSection } from "./features/settings/components/SettingsWorkspace";
import { CodexWorkerPanel } from './features/settings/components/CodexWorkerPanel';

import { IS_REMOTE_APP_ONLY } from './app-mode';
import { RemoteOnlyApp } from './features/remote-only/RemoteOnlyApp';

const SCROLL_THRESHOLD = 50;
const SESSION_CHANGE_SCROLL_DELAY_MS = 100;
const LOAD_EARLIER_SCROLL_THRESHOLD_PX = 240;
const SIDEBAR_WIDTH_STORAGE_KEY = "sidebar_width_px";
const DEFAULT_SIDEBAR_WIDTH = 336;
const MIN_SIDEBAR_WIDTH = 220;
const MAX_SIDEBAR_WIDTH = 420;

const clampSidebarWidth = (value: number) => Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, value));

const isNearBottom = (container: HTMLDivElement) => {
  const { scrollTop, scrollHeight, clientHeight } = container;
  return scrollTop + clientHeight >= scrollHeight - SCROLL_THRESHOLD;
};
function App() {
  return IS_REMOTE_APP_ONLY ? <RemoteOnlyApp /> : <FullApp />;
}

function FullApp() {
  // Authentication
  const { isAuthenticated, isLoading: isAuthLoading, checkAuth, user, switchOrganization, logout } = useAuth();

  // Refs
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const prevMessagesLengthRef = useRef(0);
  const pendingHistoryLoadRef = useRef<{ prevScrollHeight: number; prevScrollTop: number; } | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const scrollBehaviorRef = useRef<ScrollBehavior>("auto");

  // Local UI state
  const [shouldAutoScroll, setShouldAutoScroll] = useState(true);
  const [hasNewMessages, setHasNewMessages] = useState(false);
  const [lettaEnvOpen, setLettaEnvOpen] = useState(false);
  const [isActivityOpen, setIsActivityOpen] = useState(false);
  const [isProjectOpen, setIsProjectOpen] = useState(false);
  const [showConfiguration, setShowConfiguration] = useState(false);
  const [showSkills, setShowSkills] = useState(false);
  const [showSchedules, setShowSchedules] = useState(false);
  const [showDashboard, setShowDashboard] = useState(false);
  const [showRuns, setShowRuns] = useState(false);
  const [showSuperAdmin, setShowSuperAdmin] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("profile");
  const [runsPresetConversationId, setRunsPresetConversationId] = useState<string | undefined>(undefined);
  const [skillDownloadOpen, setSkillDownloadOpen] = useState(false);
  const [isSwitchingOrganization, setIsSwitchingOrganization] = useState(false);
  const [organizationSwitchError, setOrganizationSwitchError] = useState<string | null>(null);

  const {
    skillUrl,
    setSkillUrl,
    skillName,
    setSkillName,
    skillDownloading,
    skillDownloadSuccess,
    skillDownloadError,
    handleDownloadSkill,
    resetForm: resetSkillForm,
  } = useDownloadSkill();
  const [isMemoryOpen, setIsMemoryOpen] = useState(false);
  const navigationScope = `${user?.id??''}:${user?.organizationId??''}`;
  const [navigationAgentName, setNavigationAgentName] = useState<string | undefined>();
  const [navigationAgentOwner, setNavigationAgentOwner] = useState('');
  const [memoryTarget, setMemoryTarget] = useState<{agentId?:string;connectionId?:string;scope?:string}>({});
  const handleNavigationAgent = useCallback((_id: string, name?: string) => { setNavigationAgentName(name); setNavigationAgentOwner(navigationScope); }, [navigationScope]);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    if (typeof window === "undefined") {
      return DEFAULT_SIDEBAR_WIDTH;
    }
    const savedWidth = localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
    const stored = savedWidth === null ? NaN : Number(savedWidth);
    return Number.isFinite(stored) ? clampSidebarWidth(stored) : DEFAULT_SIDEBAR_WIDTH;
  });
  const handleServerEvent = useAppStore((s) => s.handleServerEvent);
  const { coworkSettings, updateCoworkSettings } = useCoworkSettings();

  // Email APIs
  const {
    accountId,
    folderId,
    emails: zohoEmailsResponse,
    fetchEmailById: loadEmailById,
    markMessagesAsRead,
    isMailConnected,
    isFetchingEmailContent,
    refetchEmails,
    refreshEmailsForFolder,
    connectEmail,
    disconnectEmail,
    fetchMoreEmails,
    hasMoreEmails,
    isLoadingMoreEmails,
  } = useZohoEmail();

  // State to track newly created conversations for email modal
  const [newlyCreatedConversations, setNewlyCreatedConversations] = useState<Map<string, { conversationId: string; agentId?: string; }>>(new Map());

  // Debug: log when state changes
  useEffect(() => {
    console.log(`[App] newlyCreatedConversations updated, size: ${newlyCreatedConversations.size}`);
    newlyCreatedConversations.forEach((value, key) => {
      console.log(`[App]   - ${key}: ${value.conversationId}`);
    });
  }, [newlyCreatedConversations]);

  const { processEmailToAgent, processingEmailId, awaitingConversationEmailId, errorEmailId } = useProcessEmailToAgent(
    useCallback((emailKey: string, conversationId: string, agentId?: string) => {
      console.log(`[App] Conversation created callback for email ${emailKey}: ${conversationId}`);
      setNewlyCreatedConversations(prev => {
        const newMap = new Map(prev);
        newMap.set(emailKey, { conversationId, agentId });
        console.log(`[App] Updated newlyCreatedConversations, new size: ${newMap.size}`);
        return newMap;
      });
    }, [])
  );

  const { setEmailAsInput, isLoading: isProcessingEmailInput } = useEmailAsInput();
  const {
    isEmailDetailsOpen,
    isEmailDetailsLoading,
    emailDetailsError,
    viewingEmail,
    emailDetails,
    setIsEmailDetailsOpen,
    handleViewEmail: _handleViewEmail,
  } = useEmailSelection({
    fetchEmailById: loadEmailById,
    markMessagesAsRead,
    refreshEmailsForFolder,
  });
  const emails = zohoEmailsResponse?.data ?? [];
  // Handler for loading more emails
  const handleLoadMoreEmails = useCallback(() => {
    if (folderId && hasMoreEmails && !isLoadingMoreEmails) {
      fetchMoreEmails(folderId);
    }
  }, [folderId, hasMoreEmails, isLoadingMoreEmails, fetchMoreEmails]);

  // Store handlePartialMessages in a ref so it can be used in onEvent before useMessageWindow is called
  const handlePartialMessagesRef = useRef<((event: ServerEvent) => void) | null>(null);

  // Define onEvent early - it will read handlePartialMessages from ref
  const onEvent = useCallback((event: ServerEvent) => {
    handleServerEvent(event);
    if (handlePartialMessagesRef.current) {
      handlePartialMessagesRef.current(event);
    }
  }, [handleServerEvent]);

  const { connected, sendEvent } = useIPC(onEvent);

  // Session controller - provides activeSessionId and session management
  const {
    activeSessionId,
    showStartModal,
    setShowStartModal,
    globalError,
    setGlobalError,
    prompt,
    setPrompt,
    cwd,
    setCwd,
    pendingStart,
    activeSession,
    messages,
    permissionRequests,
    handleDeleteSession,
    handlePermissionResult,
    isLettaEnvConfigured,
    handleStartSessionClick,
    handleStartWithAgent,
  } = useSessionController({ connected, sendEvent });

  // Message window hook - must be called after useSessionController to get activeSessionId
  const scheduleScrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    scrollBehaviorRef.current = behavior;

    if (scrollRafRef.current !== null) {
      window.cancelAnimationFrame(scrollRafRef.current);
    }

    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const container = scrollContainerRef.current;
      const currentBehavior = scrollBehaviorRef.current;

      if (container) {
        try {
          if (currentBehavior === "smooth" && typeof container.scrollTo === "function") {
            container.scrollTo({ top: container.scrollHeight, behavior: currentBehavior });
          } else {
            container.scrollTop = container.scrollHeight;
          }
        } catch {
          container.scrollTop = container.scrollHeight;
        }
        return;
      }

      // Fall back to the sentinel only when the scroll container is unavailable.
      // Doing both forced two layout/scroll passes for every streaming update.
      const endNode = messagesEndRef.current;
      if (endNode) {
        try {
          endNode.scrollIntoView({ behavior: currentBehavior });
        } catch {
          endNode.scrollIntoView();
        }
      }
    });
  }, []);

  const notifyNewMessage = useCallback(() => setHasNewMessages(true), []);
  const {
    visibleMessages,
    hasMoreHistory,
    partialMessage,
    showPartialMessage,
    partialReasoning,
    handlePartialMessages,
    loadMoreHistory,
  } = useMessageWindow(
    messages,
    activeSessionId,
    messagesEndRef,
    shouldAutoScroll,
    notifyNewMessage,
    scheduleScrollToBottom
  );

  // Update the ref with handlePartialMessages after useMessageWindow is called
  useEffect(() => {
    handlePartialMessagesRef.current = handlePartialMessages;
  }, [handlePartialMessages]);

  // Close Configuration / Skills / Schedules / Runs panel when the user selects a conversation
  useEffect(() => {
    if (activeSessionId) {
      setShowDashboard(false);
      setShowConfiguration(false);
      setShowSkills(false);
      setShowSchedules(false);
      setShowRuns(false);
    }
  }, [activeSessionId]);

  // Auto-recover stuck tool approvals when the active session goes terminal.
  // If the runner died while Letta was waiting on an approval decision, its
  // in-memory Promise resolver is gone and any approval click would silently
  // fail. This hook asks the electron side to query Letta for stuck runs and
  // auto-approve them so the conversation can proceed on the next turn.
  useAutoRecoverStuckRuns({
    sessionId: activeSessionId,
    status: activeSession?.status,
    agentId: activeSession?.agentId,
  });

  // Wrapped handleStartSessionClick for Sidebar - opens a fresh composer directly.
  const handleStartSessionClickWithEnv = useCallback((agentId?: string) => {
    setShowDashboard(false);
    setShowConfiguration(false);
    setShowSkills(false);
    setShowSchedules(false);
    setShowRuns(false);
    setShowSuperAdmin(false);
    void handleStartSessionClick(setLettaEnvOpen, agentId);
  }, [handleStartSessionClick, setLettaEnvOpen]);

  // Wrapped handleStartWithAgent for StartSessionModal - just updates env and lets the modal close
  // The session.start event is already sent by handleStartWithAgent
  const handleStartWithAgentAndStart = useCallback(async (
    agentId: string,
    model?: string,
    conversationId?: string,
    lettaConnectionId?: string,
  ) => {
    await handleStartWithAgent(agentId, model, conversationId, lettaConnectionId);
    // Don't call handleStartFromModal - handleStartWithAgent already sends session.start
    setShowStartModal(false);
  }, [handleStartWithAgent, setShowStartModal]);

  useEffect(() => {
    if (!showStartModal) return;
    let cancelled = false;
    isLettaEnvConfigured().then((configured) => {
      if (cancelled || configured) return;
      setShowStartModal(false);
      setLettaEnvOpen(true);
    });
    return () => {
      cancelled = true;
    };
  }, [isLettaEnvConfigured, setShowStartModal, showStartModal]);

  // Listen for auth-expired event from main process
  useEffect(() => {
    const unsubscribe = window.electron?.onAuthExpired?.(() => {
      console.log('[App] Auth expired event received, logging out');
      logout();
    }) ?? (() => { });
    return unsubscribe;
  }, [logout]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(sidebarWidth));
  }, [sidebarWidth]);

  // Load cowork settings on mount
  useEffect(() => {
    const loadSettings = async () => {
      try {
        if (!window.electron?.getCoworkSettings) return;
        const settings = await window.electron.getCoworkSettings();
        updateCoworkSettings(settings);
      } catch (err) {
        console.error("Failed to load cowork settings:", err);
      }
    };
    loadSettings();
  }, [updateCoworkSettings]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const handleLoadMoreHistory = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container || pendingHistoryLoadRef.current || activeSession?.isLoadingHistory) return;

    const hasLocalHistory = hasMoreHistory;
    const hasServerHistory = Boolean(activeSession?.hasMoreHistory);
    if (!hasLocalHistory && !hasServerHistory) return;

    pendingHistoryLoadRef.current = {
      prevScrollHeight: container.scrollHeight,
      prevScrollTop: container.scrollTop,
    };

    // Expand before requesting another server page so those older records enter
    // the visible window immediately instead of requiring a second click.
    loadMoreHistory();

    if (!hasLocalHistory && hasServerHistory && activeSessionId) {
      useAppStore.getState().fetchSessionHistory(activeSessionId, 50);
    }
  }, [activeSession?.hasMoreHistory, activeSession?.isLoadingHistory, activeSessionId, hasMoreHistory, loadMoreHistory]);

  const handleScroll = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const atBottom = isNearBottom(container);

    if (atBottom !== shouldAutoScroll) {
      setShouldAutoScroll(atBottom);
      if (atBottom) {
        setHasNewMessages(false);
      }
    }

    if (container.scrollTop <= LOAD_EARLIER_SCROLL_THRESHOLD_PX) {
      handleLoadMoreHistory();
    }
  }, [handleLoadMoreHistory, shouldAutoScroll]);

  const handleToggleActivityPanel = useCallback(() => {
    setIsActivityOpen((prev) => {
      const next = !prev;
      if (next) setIsProjectOpen(false);
      return next;
    });
  }, []);

  const handleToggleProjectPanel = useCallback(() => {
    setIsProjectOpen((prev) => {
      const next = !prev;
      if (next) setIsActivityOpen(false);
      return next;
    });
  }, []);

  const handleSidebarWidthChange = useCallback((nextWidth: number) => {
    setSidebarWidth((prev) => {
      const clamped = clampSidebarWidth(nextWidth);
      return clamped === prev ? prev : clamped;
    });
  }, []);

  // Reset scroll behavior on session switch
  useEffect(() => {
    setShouldAutoScroll(true);
    setHasNewMessages(false);
    prevMessagesLengthRef.current = 0;
    pendingHistoryLoadRef.current = null;
    const timer = window.setTimeout(() => {
      scheduleScrollToBottom("auto");
    }, SESSION_CHANGE_SCROLL_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [activeSessionId, scheduleScrollToBottom]);

  useEffect(() => {
    if (!scrollContainerRef.current) {
      prevMessagesLengthRef.current = messages.length;
      return;
    }

    const container = scrollContainerRef.current;

    if (pendingHistoryLoadRef.current) {
      const { prevScrollHeight, prevScrollTop } = pendingHistoryLoadRef.current;
      const heightDelta = container.scrollHeight - prevScrollHeight;
      container.scrollTop = Math.max(prevScrollTop + heightDelta, 0);
      pendingHistoryLoadRef.current = null;
    } else if (shouldAutoScroll) {
      scheduleScrollToBottom("auto");
    } else if (messages.length > prevMessagesLengthRef.current && prevMessagesLengthRef.current > 0) {
      setHasNewMessages(true);
    }

    prevMessagesLengthRef.current = messages.length;
  }, [messages, scheduleScrollToBottom, shouldAutoScroll, visibleMessages.length]);

  const scrollToBottom = useCallback(() => {
    setShouldAutoScroll(true);
    setHasNewMessages(false);
    scheduleScrollToBottom("smooth");
  }, [scheduleScrollToBottom]);

  const handleSendMessage = useCallback(() => {
    setShouldAutoScroll(true);
    setHasNewMessages(false);
    scheduleScrollToBottom("smooth");
  }, [scheduleScrollToBottom]);

  const agentStatus = activeSession?.ephemeral.status ?? "idle";
  const ephemeralState = activeSession?.ephemeral;
  const reasoningSteps = ephemeralState?.reasoning ?? [];
  const toolExecutions = ephemeralState?.tools ?? [];

  // When agent completes, scroll to the last user message so the user can
  // see the full response from the beginning instead of being stuck at the
  // very bottom (past tool outputs and the end of the assistant reply).
  const prevAgentStatusRef = useRef(agentStatus);
  useEffect(() => {
    const prevStatus = prevAgentStatusRef.current;
    prevAgentStatusRef.current = agentStatus;

    if (agentStatus === "completed" && prevStatus !== "completed") {
      // Find the last user message element in the scroll container
      const container = scrollContainerRef.current;
      if (!container) return;

      // Use requestAnimationFrame to ensure DOM is updated with final messages
      requestAnimationFrame(() => {
        const userMessages = container.querySelectorAll('[data-message-type="user"]');
        if (userMessages.length > 0) {
          const lastUserMsg = userMessages[userMessages.length - 1] as HTMLElement;
          // Scroll so the last user message is near the top of the viewport
          const containerRect = container.getBoundingClientRect();
          const msgRect = lastUserMsg.getBoundingClientRect();
          const offset = msgRect.top - containerRect.top + container.scrollTop;
          container.scrollTo({
            top: Math.max(0, offset - 20), // 20px padding above the user message
            behavior: "smooth",
          });
        }
      });
    }
  }, [agentStatus]);

  const handleOrganizationChange = async (organizationId: string) => {
    if (!organizationId || organizationId === user?.organizationId || isSwitchingOrganization) {
      return;
    }

    const hasActiveRun = Object.values(useAppStore.getState().sessions).some((session) =>
      ["thinking", "running_tool", "waiting_approval", "generating"].includes(
        session.ephemeral.status,
      ),
    );
    if (hasActiveRun) {
      setOrganizationSwitchError("Finish or cancel active agent runs before switching workspace.");
      return;
    }

    setIsSwitchingOrganization(true);
    setOrganizationSwitchError(null);
    const result = await switchOrganization(organizationId);
    if (!result.success) {
      setOrganizationSwitchError(result.error || "Could not switch organization");
      setIsSwitchingOrganization(false);
      return;
    }

    useAppStore.getState().resetOrganizationState();
    window.location.reload();
  };

  // Show loading while checking auth
  if (isAuthLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <svg className="h-8 w-8 animate-spin text-blue-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle className="opacity-25" cx="12" cy="12" r="10" />
            <path className="opacity-75" d="M4 12a8 8 0 018-8" />
          </svg>
          <p className="text-sm text-slate-600">Loading...</p>
        </div>
      </div>
    );
  }

  // Show login screen if not authenticated
  if (!isAuthenticated) {
    return <LoginScreen onLoginSuccess={checkAuth} />;
  }

  return (
    <>
      <WorkspaceLayout
        sidebarWidth={sidebarWidth}
        activityWidthClassName={isProjectOpen ? "lg:w-[400px] xl:w-[480px]" : undefined}
        minSidebarWidth={MIN_SIDEBAR_WIDTH}
        maxSidebarWidth={MAX_SIDEBAR_WIDTH}
        onSidebarWidthChange={handleSidebarWidthChange}
        sidebar={
          <Sidebar
            key={`${user?.id??''}:${user?.organizationId??''}`}
            connected={connected}
            onAgentSelection={handleNavigationAgent}
            onShowChat={() => { setShowDashboard(false); setShowSettings(false); setShowConfiguration(false); setShowSkills(false); setShowSchedules(false); setShowRuns(false); setShowSuperAdmin(false); }}
            onOpenDashboard={() => { setShowSettings(false); setShowConfiguration(false); setShowSkills(false); setShowSchedules(false); setShowRuns(false); setShowSuperAdmin(false); setShowDashboard(true); }}
            onOpenMemory={(agentId) => { setMemoryTarget({agentId,connectionId:activeSession?.agentId===agentId?activeSession.lettaConnectionId:undefined,scope:navigationScope}); setIsMemoryOpen(true); }}
            onOpenSchedules={() => { setShowDashboard(false); setShowSettings(false); setShowConfiguration(false); setShowSkills(false); setShowRuns(false); setShowSuperAdmin(false); setShowSchedules(true); }}
            onOpenRemoteAccess={() => { setSettingsSection('remote-access'); setShowSettings(true); }}
            onNewSession={handleStartSessionClickWithEnv}
            lettaEnvOpen={lettaEnvOpen}
            onLettaEnvOpenChange={setLettaEnvOpen}
            onDeleteSession={handleDeleteSession}
            onConnectEmail={connectEmail}
            onDisconnectEmail={disconnectEmail}
            isEmailConnected={isMailConnected}
            refetchEmails={refetchEmails}
            emails={emails}
            onUseEmailAsInput={setEmailAsInput}
            isProcessingEmailInput={isProcessingEmailInput}
            isFetchingEmails={isFetchingEmailContent}
            accountId={accountId}
            folderId={folderId}
            onProcessEmailToAgent={processEmailToAgent}
            processingEmailId={processingEmailId}
            awaitingConversationEmailId={awaitingConversationEmailId}
            errorEmailId={errorEmailId}
            newlyCreatedConversations={newlyCreatedConversations}
            onOpenSettings={() => {
              setSettingsSection("profile");
              setShowSettings(true);
              setIsActivityOpen(false);
            }}
            hasMoreEmails={hasMoreEmails}
            isLoadingMoreEmails={isLoadingMoreEmails}
            onLoadMoreEmails={handleLoadMoreEmails}
            userEmail={user?.email}
            organizations={(user?.memberships ?? []).map((membership) => ({
              id: membership.organizationId,
              name: membership.name ?? membership.organization?.name ?? "Organization",
              role: membership.role,
            }))}
            currentOrganizationId={user?.organizationId}
            isSwitchingOrganization={isSwitchingOrganization}
            organizationSwitchError={organizationSwitchError}
            onOrganizationChange={handleOrganizationChange}
            onLogout={logout}
          />
        }
        chat={
          showRuns ? (
            <RunsDebuggerPanel
              defaultAgentId={activeSession?.agentId}
              defaultConversationId={runsPresetConversationId}
              onClose={() => {
                setShowRuns(false);
                setRunsPresetConversationId(undefined);
              }}
            />
          ) : showSuperAdmin ? (
            <SuperAdminPanel onClose={() => setShowSuperAdmin(false)} />
          ) : showDashboard ? (
            <DashboardWorkspace key={navigationScope} identityScope={navigationScope} onClose={() => setShowDashboard(false)} />
          ) : showSchedules ? (
            <InnerPageLayout title="Automations" description="Create and monitor recurring, one-time or inbound webhook agent tasks." onClose={() => setShowSchedules(false)} contentWidthClassName="max-w-none">
              <VeraWorkspace mode="schedules" user={user} />
            </InnerPageLayout>
          ) : showSkills ? (
            <SkillsPanel onClose={() => setShowSkills(false)} />
          ) : showConfiguration ? (
            <InnerPageLayout
              title="Configuration"
              description="Manage integrations, tools, and workspace behavior."
              onClose={() => setShowConfiguration(false)}
              contentWidthClassName="max-w-5xl"
            >
              <ConfigurationTab
                coworkSettings={coworkSettings}
                lettaEnvOpen={lettaEnvOpen}
                onLettaEnvOpenChange={setLettaEnvOpen}
                workspaceUser={user}
                onOpenSkillDownload={() => setSkillDownloadOpen(true)}
                onOpenLettaCli={() => { }}
                onOpenMcpServers={() => { }}
                onOpenSuperAdmin={() => {
                  setShowSuperAdmin(true);
                  setShowConfiguration(false);
                  setShowSchedules(false);
                  setShowSkills(false);
                  setShowRuns(false);
                }}
                isEmailConnected={isMailConnected}
                unreadLabel={""}
                onConnectEmail={connectEmail}
                onDisconnectEmail={disconnectEmail}
                onOpenEmailView={() => setShowConfiguration(false)}
                onRefreshEmails={refetchEmails}
              />
            </InnerPageLayout>
          ) : (
            <ChatWorkspace
              title={activeSession?.title}
              agentName={activeSession ? activeSession.agentName : navigationAgentOwner===navigationScope?navigationAgentName:undefined}
              agentId={activeSession?.agentId}
              activeSessionId={activeSessionId}
              visibleMessages={visibleMessages}
              hasNewMessages={hasNewMessages}
              shouldAutoScroll={shouldAutoScroll}
              agentStatus={agentStatus}
              partialMessage={partialMessage}
              showPartialMessage={showPartialMessage}
              partialReasoning={partialReasoning}
              isHistoryLoading={Boolean(activeSession?.isLoadingHistory)}
              hasMoreHistory={hasMoreHistory || Boolean(activeSession?.hasMoreHistory)}
              reasoningSteps={reasoningSteps}
              toolExecutions={toolExecutions}
              cliResults={ephemeralState?.cliResults ?? []}
              permissionRequests={permissionRequests}
              onPermissionResult={handlePermissionResult}
              onScroll={handleScroll}
              onScrollToBottom={scrollToBottom}
              onSendMessage={handleSendMessage}
              onLoadMoreHistory={handleLoadMoreHistory}
              sendEvent={sendEvent}
              scrollContainerRef={scrollContainerRef}
              messagesEndRef={messagesEndRef}
              activityOpen={isActivityOpen}
              projectOpen={isProjectOpen}
              onToggleActivity={handleToggleActivityPanel}
              onToggleProject={activeSession?.cwd ? handleToggleProjectPanel : undefined}
              onOpenMemory={() => { setMemoryTarget({agentId:activeSession?.agentId,connectionId:activeSession?.lettaConnectionId,scope:navigationScope}); setIsMemoryOpen(true); }}
              onViewRuns={activeSessionId ? () => {
                setRunsPresetConversationId(activeSessionId);
                setShowRuns(true);
                setShowSchedules(false);
                setShowSkills(false);
                setShowConfiguration(false);
                setShowSuperAdmin(false);
              } : undefined}
            />
          )
        }
        activity={
          isProjectOpen && activeSession?.cwd ? (
            <ProjectExplorerPanel rootPath={activeSession.cwd} onClose={() => setIsProjectOpen(false)} />
          ) : isActivityOpen ? (
            <ActivityPanel
              status={agentStatus}
              ephemeral={ephemeralState}
              permissionRequests={permissionRequests}
              coworkSettings={coworkSettings}
              isEmailConnected={isMailConnected}
              onPermissionResult={handlePermissionResult}
            />
          ) : null
        }
      />

      {showSettings ? (
        <SettingsWorkspace
          activeSection={settingsSection}
          onSectionChange={setSettingsSection}
          onClose={() => setShowSettings(false)}
        >
          {settingsSection === 'app-updates' ? (
            <InnerPageLayout title="App updates" description="Check for approved Vera Cowork releases." onClose={() => setShowSettings(false)} contentWidthClassName="max-w-4xl">
              <AppUpdatesPanel key={`${user?.id??''}:${user?.organizationId??''}`} />
            </InnerPageLayout>
          ) : settingsSection === 'codex-worker' ? (
            <InnerPageLayout title="Codex worker" description="Configure a local Codex executable and authorized profile without changing Cowork's home." onClose={() => setShowSettings(false)} contentWidthClassName="max-w-4xl">
              <CodexWorkerPanel key={`${user?.id ?? ''}:${user?.organizationId ?? ''}`} />
            </InnerPageLayout>
          ) : settingsSection === "skills" ? (
            <SkillsPanel onClose={() => setShowSettings(false)} />
          ) : settingsSection === "schedules" ? (
            <InnerPageLayout title="Automations" description="Create and monitor recurring, one-time or inbound webhook agent tasks." onClose={() => setShowSettings(false)} contentWidthClassName="max-w-none">
              <VeraWorkspace mode="schedules" user={user} />
            </InnerPageLayout>
          ) : settingsSection === "communication" ? (
            <InnerPageLayout title="Messaging channels" description="Connect and manage the channels your agents use to receive and answer messages." onClose={() => setShowSettings(false)} contentWidthClassName="max-w-none">
              <VeraWorkspace mode="channels" user={user} />
            </InnerPageLayout>
          ) : settingsSection === "administration" ? (
            <SuperAdminPanel onClose={() => setShowSettings(false)} />
          ) : settingsSection === "mcp-servers" ? (
            <InnerPageLayout title="MCP servers" description="Connect and manage external tool providers." onClose={() => setShowSettings(false)} contentWidthClassName="max-w-6xl">
              <McpSettings />
            </InnerPageLayout>
          ) : settingsSection === "runtime-secrets" ? (
            <InnerPageLayout title="Runtime secrets" description="Manage encrypted values available to your agent tools." onClose={() => setShowSettings(false)} contentWidthClassName="max-w-5xl">
              <SecretManager />
            </InnerPageLayout>
          ) : settingsSection === "vera-environment" ? (
            <InnerPageLayout title="Vera Environment" description="Configure the runtime connection used by Cowork." onClose={() => setShowSettings(false)} contentWidthClassName="max-w-4xl">
              <EnvironmentSettings />
            </InnerPageLayout>
          ) : (
            <InnerPageLayout
              title={{
                profile: "Profile",
                "remote-access": "Remote access",
              }[settingsSection] ?? "Settings"}
              description={{
                profile: "Manage your Cowork identity and contact information.",
                "remote-access": "Control the desktop tool runner used by remote agents.",
              }[settingsSection] ?? "Manage Cowork."}
              onClose={() => setShowSettings(false)}
              contentWidthClassName="max-w-5xl"
            >
              <ConfigurationTab
                section={settingsSection}
                coworkSettings={coworkSettings}
                lettaEnvOpen={lettaEnvOpen}
                onLettaEnvOpenChange={setLettaEnvOpen}
                workspaceUser={user}
                onOpenSkillDownload={() => setSkillDownloadOpen(true)}
                onOpenLettaCli={() => { }}
                onOpenMcpServers={() => { }}
                onOpenSuperAdmin={() => setSettingsSection("administration")}
                isEmailConnected={isMailConnected}
                unreadLabel=""
                onConnectEmail={connectEmail}
                onDisconnectEmail={disconnectEmail}
                onOpenEmailView={() => setShowSettings(false)}
                onRefreshEmails={refetchEmails}
              />
            </InnerPageLayout>
          )}
        </SettingsWorkspace>
      ) : null}

      {pendingStart ? (
        <div className="fixed inset-0 z-[999] flex items-center justify-center bg-ink-900/20 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-ink-900/10 bg-surface px-6 py-5 shadow-elevated">
            <svg className="h-6 w-6 animate-spin text-[var(--color-accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <circle className="opacity-20" cx="12" cy="12" r="10" />
              <path d="M4 12a8 8 0 018-8" />
            </svg>
            <div className="text-sm font-medium text-ink-800">Starting session…</div>
            <p className="text-xs text-muted text-center max-w-xs">Hang tight while we spin up your agent and connect the workspace.</p>
          </div>
        </div>
      ) : null}

      {showStartModal && (
        <StartSessionModal
          cwd={cwd}
          prompt={prompt}
          pendingStart={pendingStart}
          onCwdChange={setCwd}
          onPromptChange={setPrompt}
          onStart={handleStartWithAgentAndStart}
          onClose={() => setShowStartModal(false)}
        />
      )}

      {globalError && (
        <GlobalErrorToast message={globalError} onClose={() => setGlobalError(null)} />
      )}
      <SessionNotifications />
      <AppUpdateNotice key={`${user?.id??''}:${user?.organizationId??''}`} />
      <ChangeEnv open={lettaEnvOpen} onOpenChange={setLettaEnvOpen} className="hidden" />
      <MemoryDialog key={`${user?.id ?? ''}:${user?.organizationId ?? ''}:${memoryTarget.agentId ?? ''}:${memoryTarget.connectionId ?? ''}`} open={isMemoryOpen && memoryTarget.scope===navigationScope} onOpenChange={setIsMemoryOpen} agentId={memoryTarget.agentId} lettaConnectionId={memoryTarget.connectionId} />

      {/* Skill Download Dialog */}
      <SkillDownloadDialog
        open={skillDownloadOpen}
        onOpenChange={(open) => {
          setSkillDownloadOpen(open);
          if (!open) resetSkillForm();
        }}
        skillUrl={skillUrl}
        onSkillUrlChange={setSkillUrl}
        skillName={skillName}
        onSkillNameChange={setSkillName}
        skillDownloading={skillDownloading}
        skillDownloadError={skillDownloadError}
        skillDownloadSuccess={skillDownloadSuccess}
        onDownload={handleDownloadSkill}
        onReset={resetSkillForm}
      />

      <EmailDetailsDialog
        open={isEmailDetailsOpen}
        onOpenChange={setIsEmailDetailsOpen}
        email={viewingEmail}
        details={emailDetails}
        loading={isEmailDetailsLoading}
        error={emailDetailsError}
      />
    </>
  );
}

export default App;
