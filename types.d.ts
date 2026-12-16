type Statistics = {
    cpuUsage: number;
    ramUsage: number;
    storageData: number;
}

type StaticData = {
    totalStorage: number;
    cpuModel: string;
    totalMemoryGB: number;
}

type UnsubscribeFunction = () => void;
type LettaEnvConfig = {
    LETTA_API_KEY: string;
    LETTA_BASE_URL: string;
    LETTA_AGENT_ID: string;
}

type CoworkSettings = {
    showWhatsApp: boolean;
    showTelegram: boolean;
    showSlack: boolean;
    showDiscord: boolean;
    showEmailAutomation: boolean;
    showLettaEnv: boolean;
}

type AutoSyncRoutingRule = {
    fromPattern: string;
    agentId: string;
}

type AutoSyncProcessingMode = "unread_only" | "today_all"

type AutoSyncUnreadConfig = {
    enabled: boolean;
    agentIds: string[];
    routingRules: AutoSyncRoutingRule[];
    sinceDate: string;
    processingMode: AutoSyncProcessingMode;
    markAsReadAfterProcess: boolean;
}

type ProcessedUnreadEmailEntry = {
    id: string;
    processedAt: number;
}

type ProcessedUnreadEmailDebugInfo = {
    mailboxKey: string;
    accountId: string;
    folderId: string;
    count: number;
    retentionDays: number;
    maxEntries: number;
    oldestProcessedAt?: number;
    newestProcessedAt?: number;
    entries: ProcessedUnreadEmailEntry[];
}

type LettaAgent = {
    id: string;
    name: string;
    description?: string | null;
    createdAt?: string | null;
    metadata?: Record<string, unknown> | null;
    tags?: string[];
    model?: string | null;
    models?: string[] | null;
    availableModels?: string[] | null;
    inferenceConfig?: Record<string, unknown> | null;
}

type LettaModel = {
    name: string;
    display_name?: string | null;
    provider_type: string;
    model_type?: string;
}

type WhatsAppBridgeConfig = {
    enabled: boolean;
    selfChatMode: boolean;
    autoStart: boolean;
    respondToGroups: boolean;
    respondOnlyWhenMentioned: boolean;
    sessionPath: string;
    allowedUsers: string[];
    defaultAgentId: string;
    typingIndicator: boolean;
}

type TelegramBridgeConfig = {
    enabled: boolean;
    autoStart: boolean;
    botToken: string;
    respondToGroups: boolean;
    respondOnlyWhenMentioned: boolean;
    allowedUsers: string[];
    defaultAgentId: string;
    typingIndicator: boolean;
}

type PlaceholderChannelConfig = {
    enabled: boolean;
    botName: string;
    defaultAgentId: string;
    webhookUrl: string;
    token: string;
    signingSecret: string;
    extra: string;
}

type DiscordBridgeConfig = {
    enabled: boolean;
    autoStart: boolean;
    botToken: string;
    dmPolicy: "pairing" | "allowlist" | "open";
    respondToGroups: boolean;
    respondOnlyWhenMentioned: boolean;
    allowedUsers: string[];
    defaultAgentId: string;
    typingIndicator: boolean;
    groups: Record<string, { mode: "open" | "listen" | "mention-only" | "disabled"; allowedUsers?: string[] }>;
}

type SlackBridgeConfig = {
    enabled: boolean;
    autoStart: boolean;
    botToken: string;
    appToken: string;
    dmPolicy: "pairing" | "allowlist" | "open";
    respondToChannels: boolean;
    allowedUsers: string[];
    defaultAgentId: string;
    typingIndicator: boolean;
    channels: Record<string, { mode: "open" | "listen" | "mention-only" | "disabled"; allowedUsers?: string[] }>;
}

type ChannelBridgeConfig = {
    whatsapp: WhatsAppBridgeConfig;
    telegram: TelegramBridgeConfig;
    slack: SlackBridgeConfig;
    discord: DiscordBridgeConfig;
}

type WhatsAppBridgeStatus = {
    state: "stopped" | "starting" | "qr" | "connected" | "reconnecting" | "error";
    connected: boolean;
    selfJid: string;
    qrAvailable: boolean;
    qrDataUrl: string;
    message: string;
    lastError: string;
    updatedAt: number;
}

type TelegramBridgeStatus = {
    state: "stopped" | "starting" | "connected" | "reconnecting" | "error";
    connected: boolean;
    botId: number;
    botUsername: string;
    message: string;
    lastError: string;
    updatedAt: number;
}

type DiscordBridgeStatus = {
    state: "stopped" | "starting" | "running" | "error";
    connected: boolean;
    botId: string;
    botUsername: string;
    guildCount: number;
    message: string;
    lastError: string;
    updatedAt: number;
}

type SlackBridgeStatus = {
    state: "stopped" | "starting" | "running" | "error";
    connected: boolean;
    botId: string;
    botUsername: string;
    workspaceName: string;
    message: string;
    lastError: string;
    updatedAt: number;
}

interface EmailListParams {
    folderId: string;
    start?: number;
    limit?: number;
    status?: "read" | "unread" | "all";
    flagid?: number;
    labelid?: string;
    threadId?: string;
    sortBy?: "date" | "messageId" | "size";
    sortOrder?: boolean;
    includeTo?: boolean;
    includeSent?: boolean;
    includeArchive?: boolean;
    attachedMails?: boolean;
    inlinedMails?: boolean;
    flaggedMails?: boolean;
    respondedMails?: boolean;
    threadedMails?: boolean;
}

interface ProjectFileEntry {
    name: string;
    path: string;
    kind: "file" | "directory";
    size?: number;
}

interface ProjectFilePreview {
    path: string;
    content: string;
    size: number;
    truncated: boolean;
}

interface LivePatchProposalView {
    id: string;
    title: string;
    summary: string;
    repoRoot: string;
    patch: string;
    files: string[];
    riskLevel: "low" | "medium" | "high";
    validationPlan: string[];
    status: "pending" | "applied" | "partially_applied" | "rejected" | "undone" | "superseded";
    createdAt: string;
    updatedAt: string;
    rejectionReason?: string;
    appliedPatch?: string;
    appliedFiles?: string[];
    appliedFileIds?: string[];
    appliedHunkIds?: string[];
    appliedAt?: string;
    undoneAt?: string;
    supersedesProposalId?: string;
    supersededByProposalId?: string;
    conflict?: {
        detectedAt: string;
        message: string;
        selectedFileIds: string[];
        selectedHunkIds: string[];
        files: Array<{
            id: string;
            path: string;
            status: "clean" | "partial" | "conflict";
            message?: string;
            currentDiff?: string;
            hunks: Array<{ id: string; header?: string; status: "clean" | "conflict"; message?: string }>;
        }>;
    };
    patchFiles: Array<{
        id: string;
        path: string;
        patch: string;
        hunkSelectable: boolean;
        hunks: Array<{ id: string; header: string; patch: string }>;
    }>;
}

type DesktopUpdateState = import('./src/electron/services/desktop-updates/update-types').DesktopUpdateState;

type EventPayloadMapping = {
    'desktop-updates:get': DesktopUpdateState;
    'desktop-updates:check': DesktopUpdateState;
    'desktop-updates:dismiss': DesktopUpdateState;
    'desktop-updates:download': {opened:boolean};
    'desktop-updates:state': DesktopUpdateState;
    statistics: Statistics;
    getStaticData: StaticData;
    "generate-session-title": string;
    "get-recent-cwds": string[];
    "select-directory": string | null;
    "project-files:list": ProjectFileEntry[];
    "project-files:read": ProjectFilePreview;
    "live-patch:get": LivePatchProposalView;
    "live-patch:apply": { proposal: LivePatchProposalView; output: string };
    "live-patch:undo": { proposal: LivePatchProposalView; output: string };
    "live-patch:reject": LivePatchProposalView;
    "fetch-folders": any;
    "fetch-emails": any;
    "fetch-accounts": any;
    "connect-email": void;
    "disconnect-email": { success: boolean };
    "is-email-already-connected": boolean;
    "fetch-email-by-id": any;
    "upload-email-attachment-to-agent": any;
    "update-messages": any;
    "search-emails": any;
    "get-letta-env": LettaEnvConfig;
    "get-letta-agent": LettaAgent | null;
    "list-letta-agents": LettaAgent[];
    "list-letta-models": LettaModel[];
    "get-run-status": { id: string; agentId?: string; conversationId?: string; status?: "created" | "running" | "completed" | "failed" | "cancelled"; stopReason?: string | null; completedAt?: string | null; createdAt?: string };
    "update-letta-env": { success: boolean };
    "is-admin": boolean;
    "get-channel-bridges-config": ChannelBridgeConfig;
    "update-channel-bridges-config": ChannelBridgeConfig;
    "get-whatsapp-bridge-status": WhatsAppBridgeStatus;
    "start-whatsapp-bridge": WhatsAppBridgeStatus;
    "stop-whatsapp-bridge": WhatsAppBridgeStatus;
    "get-telegram-bridge-status": TelegramBridgeStatus;
    "start-telegram-bridge": TelegramBridgeStatus;
    "stop-telegram-bridge": TelegramBridgeStatus;
    // download one or more skills from GitHub into the global skills directory
    // resolves to an object containing success flag and an array of directories
    "download-skill": { success: boolean; skillDirs: string[] };
    "get-cowork-settings": CoworkSettings;
    "update-cowork-settings": CoworkSettings;
    "reset-cowork-settings": CoworkSettings;
    "get-auto-sync-unread-config": AutoSyncUnreadConfig;
    "update-auto-sync-unread-config": AutoSyncUnreadConfig;
    "reset-auto-sync-unread-config": AutoSyncUnreadConfig;
    "get-processed-unread-email-ids": string[];
    "set-processed-unread-email-ids": string[];
    "clear-processed-unread-email-ids": void;
    "get-processed-unread-email-debug-info": ProcessedUnreadEmailDebugInfo;
}

interface Window {
    electron: {
        subscribeStatistics: (callback: (statistics: Statistics) => void) => UnsubscribeFunction;
        getStaticData: () => Promise<StaticData>;
        getDesktopUpdateState: () => Promise<DesktopUpdateState>;
        checkDesktopUpdates: (manual?:boolean) => Promise<DesktopUpdateState>;
        dismissDesktopUpdate: (version:string) => Promise<DesktopUpdateState>;
        downloadDesktopUpdate: (version:string) => Promise<{opened:boolean}>;
        onDesktopUpdateState: (callback:(state:DesktopUpdateState)=>void) => () => void;
        // Letta Agent IPC APIs
        sendClientEvent: (event: any) => void;
        onServerEvent: (callback: (event: any) => void) => UnsubscribeFunction;
        getRecentCwds: (limit?: number) => Promise<string[]>;
        selectDirectory: () => Promise<string | null>;
        openExternal: (url: string) => Promise<void>;
        fetchEmails: (accountId: string, params?: EmailListParams) => Promise<any>;
        fetchFolders: () => Promise<any>;
        fetchAccounts: () => Promise<any>;
        onEmailConnected: (
            callback: (data: { success: boolean }) => void
        ) => () => void;
        connectEmail: () => Promise<void>;
        disconnectEmail: () => Promise<{ success: boolean }>;
        checkAlreadyConnected: () => Promise<boolean>;
        fetchEmailById: (accountId: string, folderId: string, messageId: string) => Promise<any>;
        fetchEmailDetails: (accountId: string, folderId: string, messageId: string) => Promise<any>;
        uploadEmailAttachmentToAgent: (folderId: string, messageId: string, accountId: string, agentId: string) => Promise<any>;
        downloadEmailAttachment: (folderId: string, messageId: string, accountId: string) => Promise<any>;
        markMessagesAsRead: (accountId: string, messageIds: (number | string)[]) => Promise<any>;
        searchEmails: (accountId: string, params: any) => Promise<any>;
        getLettaEnv: () => Promise<LettaEnvConfig>;
        listLettaAgents: () => Promise<LettaAgent[]>;
        listLettaModels: () => Promise<LettaModel[]>;
        getLettaAgent: (agentId: string) => Promise<LettaAgent | null>;
        recoverPendingApprovals: (sessionId: string, agentId?: string) => Promise<Array<{ runId: string; conversationId?: string; toolUseId: string; toolName: string; input: unknown; requestedAt?: number }>>;
        cancelStuckRun: (runId: string) => Promise<{ success: boolean; runId: string }>;
        getRunStatus: (runId: string) => Promise<{ id: string; agentId?: string; conversationId?: string; status?: "created" | "running" | "completed" | "failed" | "cancelled"; stopReason?: string | null; completedAt?: string | null; createdAt?: string }>;
        listAgentMemoryFiles: () => Promise<Array<{ path: string; description?: string; preview: string; category: "system" | "reference" | "other" }>>;
        updateLettaEnv: (values: LettaEnvConfig) => Promise<{ success: boolean }>;
        isAdmin: () => Promise<boolean>;
        getChannelBridgesConfig: () => Promise<ChannelBridgeConfig>;
        updateChannelBridgesConfig: (values: ChannelBridgeConfig) => Promise<ChannelBridgeConfig>;
        getWhatsAppBridgeStatus: () => Promise<WhatsAppBridgeStatus>;
        startWhatsAppBridge: () => Promise<WhatsAppBridgeStatus>;
        stopWhatsAppBridge: () => Promise<WhatsAppBridgeStatus>;
        getTelegramBridgeStatus: () => Promise<TelegramBridgeStatus>;
        startTelegramBridge: () => Promise<TelegramBridgeStatus>;
        stopTelegramBridge: () => Promise<TelegramBridgeStatus>;
        getDiscordBridgeStatus: () => Promise<DiscordBridgeStatus>;
        startDiscordBridge: () => Promise<DiscordBridgeStatus>;
        stopDiscordBridge: () => Promise<DiscordBridgeStatus>;
        getSlackBridgeStatus: () => Promise<SlackBridgeStatus>;
        startSlackBridge: () => Promise<SlackBridgeStatus>;
        stopSlackBridge: () => Promise<SlackBridgeStatus>;
        downloadSkill: (handles: string | string[], skillName?: string, branch?: string) => Promise<{ success: boolean; skillDirs: string[] }>;
        getCoworkSettings: () => Promise<CoworkSettings>;
        getCodexWorker: () => Promise<import('./src/shared/codex-worker.js').CodexWorkerConfiguration>;
        saveCodexWorker: (scope: string, settings: import('./src/shared/codex-worker.js').CodexWorkerSettings) => Promise<import('./src/shared/codex-worker.js').CodexWorkerConfiguration>;
        probeCodexWorker: (scope: string, settings: import('./src/shared/codex-worker.js').CodexWorkerSettings) => Promise<import('./src/shared/codex-worker.js').CodexWorkerDiagnostic>;
        updateCoworkSettings: (updates: Partial<CoworkSettings>) => Promise<CoworkSettings>;
        resetCoworkSettings: () => Promise<CoworkSettings>;
        getAutoSyncUnreadConfig: () => Promise<AutoSyncUnreadConfig>;
        updateAutoSyncUnreadConfig: (updates: Partial<AutoSyncUnreadConfig>) => Promise<AutoSyncUnreadConfig>;
        resetAutoSyncUnreadConfig: () => Promise<AutoSyncUnreadConfig>;
        getProcessedUnreadEmailIds: (accountId: string, folderId: string) => Promise<string[]>;
        setProcessedUnreadEmailIds: (accountId: string, folderId: string, ids: string[]) => Promise<string[]>;
        clearProcessedUnreadEmailIds: (accountId: string, folderId: string) => Promise<void>;
        getProcessedUnreadEmailDebugInfo: (accountId: string, folderId: string, limit?: number) => Promise<ProcessedUnreadEmailDebugInfo>;

        // ── Letta CLI ────────────────────────────────────────────────────────
        /** Run a letta CLI command (exec-based). Returns when the process exits. */
        runLettaCli: (args: string[]) => Promise<{ stdout: string; stderr: string; exitCode: number }>;
        /** Spawn a letta CLI command (stream-based). Returns processId immediately. */
        startLettaCliStream: (args: string[]) => Promise<{ processId: string }>;
        /** Subscribe to streamed stdout/stderr/end events from a running CLI process. */
        onLettaCliOutput: (
            callback: (payload: {
                processId: string;
                type: "stdout" | "stderr" | "end";
                data?: string;
                exitCode?: number;
            }) => void
        ) => UnsubscribeFunction;
        /** Kill a running CLI stream process by its processId. */
        killLettaCli: (processId: string) => Promise<void>;

        // ── Letta-Code Tools ─────────────────────────────────────────────────
        /** Register all 6 letta-code tools on the Letta server. Pass overwrite=false to skip existing. */
        registerLettaCodeTools: (overwrite?: boolean) => Promise<Array<{ name: string; status: "created" | "updated" | "skipped" | "error"; id?: string; error?: string }>>;
        /** Attach all registered letta-code tools to a specific agent. */
        attachLettaCodeToolsToAgent: (agentId: string) => Promise<{ attached: string[]; failed: string[] }>;
        /** List which letta-code tools are already registered on the server. */
        listLettaCodeTools: () => Promise<Array<{ name: string; id: string; registered: boolean }>>;
    }
}
