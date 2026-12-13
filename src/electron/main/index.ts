/**
 * Desktop runtime, dynamically loaded by bootstrap after startup feedback.
 * Initializes the application and wires together all components.
 */

import path from "path";

import { app, type BrowserWindow } from "electron";

import { REMOTE_APP_ONLY } from '../app-mode.js';

// Initialize environment before importing other modules
initializeLettaEnv();

// PATH fix: ensure common tool dirs are reachable inside packaged Electron
(function fixPath() {
    const extra = [
        "/usr/local/bin",
        "/usr/bin",
        "/opt/homebrew/bin",
        "/opt/homebrew/sbin",
        "/usr/local/sbin",
    ];
    const current = process.env.PATH ?? "";
    for (const p of extra) {
        if (!current.split(":").includes(p)) {
            process.env.PATH = `${current}:${p}`;
        }
    }
})();

// Determine Letta CLI path
const isDevelopment = !app.isPackaged;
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

console.log("cliPath", localCli);

// Find letta CLI
try {
    if (localCli) {
        process.env.LETTA_CLI_PATH = localCli;
        console.log("Found letta CLI at:", localCli);
    }
} catch (e) {
    console.warn("Could not find letta CLI:", e);
}

// Import modular components
import { setupLifecycleHandlers, registerGlobalShortcuts } from "./lifecycle.js";
import { setupMenu } from "./menu.js";
import { supportsLoginItems } from './startup-policy.js';
import { setupTray } from "./tray.js";
import { createMainWindow, getMainWindow, setMainWindow } from "./window.js";
import { expressServer } from "../emails/express/index.js";
import { initializeApiIpcHandlers, setupApiStatusBridge } from "../ipc/handlers/api-handlers.js";
import { registerAllIpcHandlers, startResourcePolling, initializeBridges } from "../ipc/index.js";
import { initializeLettaEnv } from "../services/env/index.js";
import { initializeCoworkExtensions } from "../services/extensions/extension-loader.js";
import { initializeRemoteAccessService } from "../services/remote-access/remoteAccessService.js";
import { installRequiredSkills } from "../services/skillInstaller.js";

/**
 * Called once by the minimal bootstrap after Electron and the splash are ready.
 */
export function initializeDesktop(): BrowserWindow {
    if (app.isPackaged && supportsLoginItems(process.platform)) {
        app.setLoginItemSettings({
            openAtLogin: true,
            path: app.getPath("exe"),
            args: ["--hidden"],
        });
    }

    // Load trusted runtime extensions before sessions expose client tools.
    void initializeCoworkExtensions();

    // Install required skills on startup
    void installRequiredSkills();

    // Setup menu (hide default menu bar)
    setupMenu();

    // Setup lifecycle event handlers
    setupLifecycleHandlers();

    // Bootstrap reveals the interface only after its readiness handshake.
    const mainWindow = createMainWindow({ show: false });
    setMainWindow(mainWindow);
    setupTray();

    // Register global shortcuts
    registerGlobalShortcuts();

    // Start resource polling
    startResourcePolling(mainWindow);

    // Register all IPC handlers
    registerAllIpcHandlers(mainWindow);

    // Remote-only builds must not revive hidden email/channel automation.
    if (!REMOTE_APP_ONLY) {
        expressServer(mainWindow);
        void initializeBridges();
    }

    // Initialize API IPC handlers for vera-cowork-server
    initializeApiIpcHandlers();
    setupApiStatusBridge(mainWindow);

    // Initialize remote access runner for server-routed tool execution
    initializeRemoteAccessService(mainWindow);
    return mainWindow;
}

export function activateDesktopWindow(): BrowserWindow {
    const existingWindow = getMainWindow();
    if (existingWindow && !existingWindow.isDestroyed()) {
        existingWindow.show();
        existingWindow.focus();
        return existingWindow;
    }

    const mainWindow = createMainWindow({ show: true });
    setMainWindow(mainWindow);
    setupTray();
    return mainWindow;
}
