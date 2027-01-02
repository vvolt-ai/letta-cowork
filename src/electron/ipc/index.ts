/**
 * IPC Handler Registration
 * Central point for registering all IPC handlers
 */

import { spawn, type ChildProcess } from "child_process";
import { randomUUID } from "crypto";
import path from "path";
import { ipcMain, dialog, shell } from "electron";
import { getCoworkSettings, updateCoworkSettings, resetCoworkSettings } from "../services/settings/index.js";
import {
    listLettaConnections,
    listLettaAgents,
    listLettaModels,
    listLettaConversations,
    getLettaAgent,
    retrieveAgentRunById,
} from "../services/agents/index.js";
import { readNativeMemoryPanel } from "../services/memfs/native-memory-panel.js";
import { getAgentProfilePicture } from '../services/agents/profile-picture.js';
import { getConversationUsage } from '../services/agents/conversation-usage.js';
import { captureDesktopSdkScope } from '../libs/runner/sdk/session.js';
import { listChatComputers } from '../services/letta-runtime/chat-computers.js';
import {  ipcMainHandle } from "../utils/index.js";

// Import individual handler registrators
import { registerSchedulerHandlers } from "./handlers/scheduler-handlers.js";
import { registerVeraWorkspaceHandlers } from './handlers/vera-workspace-handlers.js';
import { registerPersonalDashboardHandlers } from "./handlers/personal-dashboard-handlers.js";
import { registerChatBrowserHandlers } from './handlers/chat-browser-handlers.js';
import { registerVoicePlaybackHandlers } from './handlers/voice-playback-handlers.js';
import { registerVoiceTranscriptionHandlers } from './handlers/voice-transcription-handlers.js';
import { registerCodexWorkerHandlers } from './handlers/codex-worker-handlers.js';
import { registerLocalMcpHandlers } from './handlers/local-mcp-handlers.js';
import { registerSkillSyncHandlers } from "./handlers/skill-sync-handlers.js";
import { registerAgentMigrationHandlers } from "./handlers/agent-migration-handlers.js";
import { getLettaEnvConfig, updateLettaEnvConfig, type LettaEnvConfig } from "../services/env/index.js";
import { registerLivePatchHandlers } from "./handlers/live-patch-handlers.js";
import { registerProjectFilesHandlers } from "./handlers/project-files-handlers.js";
import { registerDesktopUpdateHandlers } from './handlers/desktop-update-handlers.js';
import { registerLettaCodeTools, attachLettaCodeToolsToAgent, listRegisteredLettaCodeTools } from "../services/tools/index.js";
import { downloadSkillsFromGitHub } from "../services/skills/index.js";
import { handleSessionEvent, recoverPendingApprovalsForSession, cancelRecoveredRun, cleanupAllSessions } from "./handlers/session/index.js";
import { emit } from './handlers/session/session-creation.js';
import { mutateQueuedPrompt } from './handlers/session/queued-prompts.js';
import { isStartupSender } from '../main/startup-state.js';
import { getMainWindow } from '../main/window.js';
import { REMOTE_APP_ONLY } from '../app-mode.js';
import { readLinkedConversation } from '../services/agents/linked-conversation.js';
import type { LinkedConversationRead } from '../../shared/cowork-conversation-link.js';
import type { QueuedPromptMutation } from '../../shared/chat-message-queue.js';
import { getVeraCoworkApiClient } from "../api/index.js";
import { getStaticData, pollResources } from "../utils/test-helper.js";

import type { ClientEvent } from "../types.js";
import {observeClientEvent,safeClientEventFailure} from './observe-client-event.js';
import type { BrowserWindow } from "electron";

// Re-export session handlers for backward compatibility
export { handleClientEvent, recoverPendingApprovalsForSession, cancelRecoveredRun, cleanupAllSessions };

// Get Letta CLI path
const isDevelopment = !process.env.NODE_ENV || process.env.NODE_ENV !== "production";
let localCli = "";
if (isDevelopment) {
    localCli = path.join(
        process.cwd(),
        "node_modules",
        "@letta-ai",
        "letta-code",
        "letta.js"
    );
} else {
    localCli = path.join(
        process.resourcesPath,
        "app.asar.unpacked",
        "node_modules",
        "@letta-ai",
        "letta-code",
        "letta.js"
    );
}

// Letta CLI process registry
const lettaCliProcesses = new Map<string, ChildProcess>();

/**
 * Handle all client events (session, permission, etc.)
 * This is the main entry point for IPC event handling
 */
async function handleClientEvent(event: ClientEvent, fromWorkspace = false): Promise<void> {
    return handleSessionEvent(event, fromWorkspace);
}

/**
 * Register all IPC handlers
 * @param mainWindow - The main browser window instance
 */
export function registerAllIpcHandlers(mainWindow: BrowserWindow): void {
    ipcMain.handle('cowork-conversation-link:read', (event, input: LinkedConversationRead) => {
        const contents = event.sender;
        // The main workspace window can be recreated after being closed to the tray.
        const current = getMainWindow();
        if (REMOTE_APP_ONLY || !current || current.isDestroyed() ||
            !isStartupSender(contents, event.senderFrame, current.webContents)) {
            throw new Error('Linked chat view is not available in this window.');
        }
        return readLinkedConversation(input);
    });
    // Register session handlers via ipcMain.on for client events
    ipcMain.on("client-event", (ipcEvent: Electron.IpcMainEvent, event: ClientEvent) => {
        void observeClientEvent(event, async request => {
            const current = getMainWindow();
            const fromWorkspace = !REMOTE_APP_ONLY && !!current && !current.isDestroyed() && isStartupSender(ipcEvent.sender, ipcEvent.senderFrame, current.webContents);
            if ((request.type === 'session.start' || request.type === 'session.continue' || request.type === 'session.stopAndContinue') && request.payload.computerDeviceId != null) {
                if (!fromWorkspace) throw Error('Computer routing unavailable.');
            }
            await handleClientEvent(request, fromWorkspace);
        }, (error, failedEvent) => {
            const operation = failedEvent.type === 'session.stop' || failedEvent.type === 'session.stopAndContinue' ? failedEvent.type : 'client-event';
            console.warn('[ipc] client-event rejected', {operation, code:safeClientEventFailure(error)});
        });
    });
    ipcMain.handle('session:mutate-queued-prompt', (event, input: QueuedPromptMutation) => {
        if (event.sender !== mainWindow.webContents) return 'invalid';
        const { result, preview, clientRequestId } = mutateQueuedPrompt(input);
        if (result === 'ok') {
            emit({ type: 'session.messageAdmission', payload: {
                sessionId: input.sessionId,
                requestId: input.requestId,
                clientRequestId,
                state: input.action === 'edit' ? 'edited' : 'removed',
                queuedPrompt: preview,
            } });
        }
        return result;
    });

    // Static data handler
    ipcMainHandle("getStaticData", () => {
        return getStaticData();
    });

    // Recent working directories
    ipcMainHandle("get-recent-cwds", () => {
        return [process.cwd()];
    });

    // External URL handler
    ipcMain.handle("open-external", async (_event, url: string) => {
        if (typeof url !== "string") {
            throw new Error("Invalid URL");
        }
        const normalized = url.trim();
        if (!/^https?:\/\//i.test(normalized)) {
            throw new Error("Only http(s) URLs are allowed");
        }
        await shell.openExternal(normalized);
    });

    // Letta environment handlers
    ipcMain.handle("get-letta-env", () => {
        return getLettaEnvConfig();
    });

    ipcMain.handle("is-admin", () => {
        return process.env.IS_ADMIN === "true";
    });

    ipcMain.handle("is-vera-authenticated", () => {
        return getVeraCoworkApiClient().isAuthenticated();
    });

    // Agent handlers
    ipcMain.handle('get-agent-profile-picture', async (event, agentId: string) => {
        const current = getMainWindow();
        if (REMOTE_APP_ONLY || !current || current.isDestroyed() || !isStartupSender(event.sender, event.senderFrame, current.webContents)) return null;
        return getAgentProfilePicture(agentId).catch(() => null);
    });
    ipcMain.handle('get-conversation-usage', (event, conversationId: string, agentId: string, connectionId?: string) => {
        const current = getMainWindow();
        if (REMOTE_APP_ONLY || !current || current.isDestroyed() || !isStartupSender(event.sender, event.senderFrame, current.webContents)) throw Error('Conversation usage unavailable');
        return getConversationUsage(conversationId, agentId, connectionId);
    });
    ipcMain.handle('list-letta-computers', (event, connectionId?: string) => {
        const current = getMainWindow();
        if (REMOTE_APP_ONLY || !current || current.isDestroyed() || !isStartupSender(event.sender, event.senderFrame, current.webContents)) throw Error('Computer picker unavailable.');
        if (connectionId !== undefined && (typeof connectionId !== 'string' || connectionId.length > 160)) throw Error('Invalid Letta connection.');
        const scope = captureDesktopSdkScope(connectionId);
        return listChatComputers(scope.config, scope.assertCurrent).catch(() => { throw Error('Could not list Letta computers.'); });
    });
    ipcMain.handle("list-letta-connections", async () => {
        try {
            return await listLettaConnections();
        } catch (error) {
            console.error("Failed to list Letta connections:", error);
            throw error;
        }
    });

    ipcMain.handle("list-letta-agents", async (_event, queryText?: string, connectionId?: string, favoritesOnly?: boolean) => {
        try {
            return await listLettaAgents(queryText, connectionId, favoritesOnly);
        } catch (error) {
            console.error("Failed to list agents:", error);
            throw error;
        }
    });

    ipcMain.handle("list-letta-models", async (_event, connectionId?: string) => {
        try {
            return await listLettaModels(connectionId);
        } catch (error) {
            console.error("Failed to list models:", error);
            throw error;
        }
    });

    ipcMain.handle("get-letta-agent", async (_, agentId: string, connectionId?: string) => {
        try {
            return await getLettaAgent(agentId, connectionId);
        } catch (error) {
            console.error("Failed to get agent:", error);
            throw error;
        }
    });

    ipcMain.handle("list-letta-conversations", async (_, agentId: string, connectionId?: string) => {
        try {
            return await listLettaConversations(agentId, connectionId);
        } catch (error) {
            console.error("Failed to list conversations:", error);
            throw error;
        }
    });

    // Pending approvals recovery
    ipcMain.handle("recover-pending-approvals", async (_, sessionId: string, agentId?: string) => {
        return await recoverPendingApprovalsForSession(sessionId, agentId);
    });

    ipcMain.handle("cancel-stuck-run", async (_, runId: string) => {
        return await cancelRecoveredRun(runId);
    });

    ipcMain.handle("get-run-status", async (_, runId: string) => {
        return await retrieveAgentRunById(runId);
    });

    // Memory files
    ipcMain.handle("list-agent-memory-files", async (_, scope: {agentId?: string;lettaConnectionId?: string}) => {
        if (typeof scope?.agentId !== 'string' || !/^agent-[\w-]{1,250}$/.test(scope.agentId) ||
            (scope.lettaConnectionId !== undefined && typeof scope.lettaConnectionId !== 'string'))
            throw Error('NATIVE_MEMORY_PANEL_INVALID_TARGET');
        try {
            const selected = captureDesktopSdkScope(scope.lettaConnectionId);
            return await readNativeMemoryPanel(selected.key, scope.agentId, selected.assertCurrent);
        } catch (error) {
            throw Error(error instanceof Error && error.message === 'NATIVE_MEMORY_PANEL_UNAVAILABLE'
                ? 'NATIVE_MEMORY_PANEL_UNAVAILABLE' : 'NATIVE_MEMORY_PANEL_VERIFICATION_FAILED');
        }
    });

    // Update Letta env
    ipcMain.handle("update-letta-env", async (_, values: LettaEnvConfig) => {
        try {
            updateLettaEnvConfig(values);
            return { success: true };
        } catch (error) {
            console.error("Failed to update Letta env:", error);
            throw new Error("Failed to persist environment variables on this system.");
        }
    });

    // Directory selection dialog
    ipcMainHandle("select-directory", async () => {
        const result = await dialog.showOpenDialog(mainWindow, {
            properties: ['openDirectory']
        });

        if (result.canceled) {
            return null;
        }

        return result.filePaths[0];
    });

    // Letta Code Tools handlers
    ipcMain.handle("register-letta-code-tools", async (_event, overwrite: boolean = true) => {
        return await registerLettaCodeTools(overwrite);
    });

    ipcMain.handle("attach-letta-code-tools", async (_event, agentId: string) => {
        return await attachLettaCodeToolsToAgent(agentId);
    });

    ipcMain.handle("list-letta-code-tools", async () => {
        return await listRegisteredLettaCodeTools();
    });

    // Letta CLI: spawn-based (returns full output). Never construct a shell
    // command here: connect commands can contain provider keys and URLs.
    ipcMain.handle("run-letta-cli", async (_event, args: string[]): Promise<{ stdout: string; stderr: string; exitCode: number }> => {
        return new Promise((resolve) => {
            if (!localCli) {
                resolve({ stdout: "", stderr: "letta CLI not found", exitCode: 1 });
                return;
            }
            const cliEnv = { ...process.env, CI: "true", NO_COLOR: "1", FORCE_COLOR: "0", TERM: "dumb", NO_UPDATE_NOTIFIER: "1" };
            const child = spawn("node", [localCli, ...args], {
                env: cliEnv,
                windowsHide: true,
                stdio: ["ignore", "pipe", "pipe"],
            });
            let stdout = "";
            let stderr = "";
            let settled = false;
            const timeoutMs = args[0] === "connect" ? 120_000 : 30_000;
            const finish = (exitCode: number) => {
                if (settled) return;
                settled = true;
                resolve({
                    stdout,
                    stderr,
                    exitCode,
                });
            };
            const timeout = setTimeout(() => {
                stderr += `${stderr ? "\n" : ""}Command timed out after ${timeoutMs / 1000} seconds`;
                child.kill("SIGTERM");
                finish(1);
            }, timeoutMs);
            child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
            child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
            child.on("close", (code) => {
                clearTimeout(timeout);
                finish(code ?? 0);
            });
            child.on("error", (error) => {
                clearTimeout(timeout);
                stderr += `${stderr ? "\n" : ""}${error.message}`;
                finish(1);
            });
        });
    });

    // Letta CLI: spawn-based streaming
    ipcMain.handle("start-letta-cli-stream", (_event, args: string[]): { processId: string } => {
        const processId = randomUUID();

        if (!localCli) {
            mainWindow?.webContents.send("letta-cli-output", {
                processId,
                type: "stderr",
                data: "letta CLI not found. Check installation.",
            });
            mainWindow?.webContents.send("letta-cli-output", { processId, type: "end", exitCode: 1 });
            return { processId };
        }

        const child = spawn("node", [localCli, ...args], {
            env: {
                ...process.env,
                CI: "true",
                NO_COLOR: "1",
                FORCE_COLOR: "0",
                NO_UPDATE_NOTIFIER: "1",
                TERM: "dumb",
            },
            windowsHide: true,
            stdio: ["ignore", "pipe", "pipe"],
        });

        lettaCliProcesses.set(processId, child);

        const send = (type: string, data?: string, exitCode?: number) => {
            mainWindow?.webContents.send("letta-cli-output", { processId, type, data, exitCode });
        };

        child.stdout.on("data", (chunk: Buffer) => send("stdout", chunk.toString()));
        child.stderr.on("data", (chunk: Buffer) => send("stderr", chunk.toString()));
        child.on("close", (code) => {
            lettaCliProcesses.delete(processId);
            send("end", undefined, code ?? 0);
        });
        child.on("error", (err) => {
            lettaCliProcesses.delete(processId);
            send("stderr", `Process error: ${err.message}`);
            send("end", undefined, 1);
        });

        return { processId };
    });

    // Letta CLI: kill a running stream process
    ipcMain.handle("kill-letta-cli", (_event, processId: string): void => {
        const child = lettaCliProcesses.get(processId);
        if (child) {
            child.kill("SIGTERM");
            lettaCliProcesses.delete(processId);
        }
    });

    // Download skills from GitHub
    ipcMain.handle("download-skill", async (event, handles: string | string[], skillName?: string, branch?: string) => {
        const dirs = await downloadSkillsFromGitHub(handles, skillName, branch);
        return { success: true, skillDirs: dirs };
    });

    // List installed skills from ~/.letta/skills
    ipcMain.handle("list-skills", async () => {
        const { readdir, readFile, stat } = await import("fs/promises");
        const { join } = await import("path");
        const skillsDir = join(process.env.HOME || process.env.USERPROFILE || "~", ".letta/skills");
        try {
            const entries = await readdir(skillsDir, { withFileTypes: true });
            const skills = await Promise.all(
                entries
                    .filter((e) => e.isDirectory())
                    .map(async (dir) => {
                        const skillMdPath = join(skillsDir, dir.name, "SKILL.md");
                        let description = "";
                        let name = dir.name;
                        try {
                            const content = await readFile(skillMdPath, "utf-8");
                            // Parse frontmatter: ---\nname: ...\ndescription: ...\n---
                            const fmMatch = content.match(/^---\n([\s\S]*?)\n---/);
                            if (fmMatch) {
                                const fm = fmMatch[1];
                                const nameMatch = fm.match(/^name:\s*(.+)$/m);
                                const descMatch = fm.match(/^description:\s*(.+)$/m);
                                if (nameMatch) name = nameMatch[1].trim();
                                if (descMatch) description = descMatch[1].trim();
                            } else {
                                // No frontmatter — use first line as description
                                description = content.split("\n").find((l) => l.trim()) || "";
                            }
                        } catch { /* no SKILL.md */ }
                        // Get mtime for sorting
                        let updatedAt = 0;
                        try {
                            const s = await stat(join(skillsDir, dir.name));
                            updatedAt = s.mtimeMs;
                        } catch { /* ignore */ }
                        return { id: dir.name, name, description, folder: dir.name, updatedAt };
                    })
            );
            return { success: true, skills: skills.sort((a, b) => b.updatedAt - a.updatedAt) };
        } catch {
            return { success: true, skills: [] };
        }
    });

    // Read full contents of a single installed skill (SKILL.md + file tree)
    ipcMain.handle("read-skill", async (_event, folder: string) => {
        const { readdir, readFile, stat } = await import("fs/promises");
        const { join, relative } = await import("path");
        if (!folder || typeof folder !== "string" || folder.includes("..") || folder.includes("/")) {
            return { success: false, error: "Invalid skill folder name" };
        }
        const skillsDir = join(process.env.HOME || process.env.USERPROFILE || "~", ".letta/skills");
        const skillDir = join(skillsDir, folder);
        try {
            const s = await stat(skillDir);
            if (!s.isDirectory()) {
                return { success: false, error: "Not a directory" };
            }
        } catch {
            return { success: false, error: "Skill not found" };
        }

        // Read SKILL.md + frontmatter
        let rawContent = "";
        let body = "";
        const frontmatter: Record<string, string> = {};
        try {
            rawContent = await readFile(join(skillDir, "SKILL.md"), "utf-8");
            const fmMatch = rawContent.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
            if (fmMatch) {
                const fm = fmMatch[1];
                body = fmMatch[2] ?? "";
                for (const line of fm.split(/\r?\n/)) {
                    const m = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
                    if (m) frontmatter[m[1]] = m[2].trim();
                }
            } else {
                body = rawContent;
            }
        } catch {
            // SKILL.md may not exist
        }

        // Walk the skill dir collecting up to 200 files with relative paths + size
        type Entry = { path: string; size: number };
        const files: Entry[] = [];
        const MAX_FILES = 200;
        async function walk(dir: string): Promise<void> {
            if (files.length >= MAX_FILES) return;
            let children;
            try {
                children = await readdir(dir, { withFileTypes: true });
            } catch {
                return;
            }
            for (const child of children) {
                if (files.length >= MAX_FILES) return;
                if (child.name.startsWith(".") && child.name !== ".env.example") continue;
                const full = join(dir, child.name);
                if (child.isDirectory()) {
                    await walk(full);
                } else if (child.isFile()) {
                    try {
                        const st = await stat(full);
                        files.push({ path: relative(skillDir, full), size: st.size });
                    } catch { /* skip */ }
                }
            }
        }
        await walk(skillDir);
        files.sort((a, b) => a.path.localeCompare(b.path));

        let updatedAt = 0;
        try {
            const s = await stat(skillDir);
            updatedAt = s.mtimeMs;
        } catch { /* ignore */ }

        return {
            success: true,
            skill: {
                folder,
                name: frontmatter.name || folder,
                description: frontmatter.description || "",
                frontmatter,
                body,
                rawContent,
                path: skillDir,
                files,
                updatedAt,
                truncated: files.length >= MAX_FILES,
            },
        };
    });

    // Open a skill's folder in the OS file manager
    ipcMain.handle("open-skill-folder", async (_event, folder: string) => {
        const { join } = await import("path");
        if (!folder || typeof folder !== "string" || folder.includes("..") || folder.includes("/")) {
            return { success: false, error: "Invalid skill folder name" };
        }
        const skillsDir = join(process.env.HOME || process.env.USERPROFILE || "~", ".letta/skills");
        const skillDir = join(skillsDir, folder);
        try {
            const err = await shell.openPath(skillDir);
            if (err) return { success: false, error: err };
            return { success: true };
        } catch (e) {
            return { success: false, error: String(e) };
        }
    });

    // Delete an installed skill (removes ~/.letta/skills/<folder> recursively)
    ipcMain.handle("delete-skill", async (_event, folder: string) => {
        const { rm } = await import("fs/promises");
        const { join } = await import("path");
        if (!folder || typeof folder !== "string" || folder.includes("..") || folder.includes("/")) {
            return { success: false, error: "Invalid skill folder name" };
        }
        const skillsDir = join(process.env.HOME || process.env.USERPROFILE || "~", ".letta/skills");
        const skillDir = join(skillsDir, folder);
        try {
            await rm(skillDir, { recursive: true, force: true });
            return { success: true };
        } catch (e) {
            return { success: false, error: String(e) };
        }
    });

    // Register domain-specific handlers
    ipcMain.handle("get-cowork-settings", () => getCoworkSettings());
    ipcMain.handle("update-cowork-settings", (_, updates) => updateCoworkSettings(updates));
    ipcMain.handle("reset-cowork-settings", () => resetCoworkSettings());
    registerSchedulerHandlers();
    registerVeraWorkspaceHandlers();
    registerPersonalDashboardHandlers();
    registerChatBrowserHandlers();
    registerVoicePlaybackHandlers();
    registerVoiceTranscriptionHandlers();
    registerCodexWorkerHandlers(mainWindow);
    registerLocalMcpHandlers();
    registerSkillSyncHandlers();
    registerAgentMigrationHandlers();
    registerLivePatchHandlers();
    registerProjectFilesHandlers();
    registerDesktopUpdateHandlers(mainWindow);
}

/**
 * Start polling resources to the main window
 */
export function startResourcePolling(mainWindow: BrowserWindow): void {
    pollResources(mainWindow);
}
