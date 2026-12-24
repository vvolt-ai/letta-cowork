import { app, BrowserWindow, nativeImage, shell } from "electron";
import { pathToFileURL } from 'node:url';

import { isDev, DEV_PORT } from "../utils/index.js";
import { getPreloadPath, getUIPath, getIconPath } from "../utils/path-resolver.js";
import { restrictDictationMedia } from './dictation-permissions.js';
import { routeExternalLinks } from './external-links.js';

let mainWindow: BrowserWindow | null = null;

/**
 * Create the main application window
 */
export function createMainWindow(options: { show?: boolean } = {}): BrowserWindow {
    const iconPath = getIconPath();
    const appIcon = nativeImage.createFromPath(iconPath);

    if (appIcon.isEmpty()) {
        console.warn(`App icon not found at ${iconPath}`);
    }

    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        minWidth: 900,
        minHeight: 600,
        webPreferences: {
            preload: getPreloadPath(),
            backgroundThrottling: false,
            webviewTag: true,
        },
        icon: appIcon.isEmpty() ? undefined : appIcon,
        titleBarStyle: "hiddenInset",
        backgroundColor: "#FAF9F6",
        trafficLightPosition: { x: 15, y: 18 },
        show: options.show ?? true,
    });

    mainWindow.on("close", (event) => {
        if ((app as unknown as { isQuitting?: boolean }).isQuitting) return;
        event.preventDefault();
        mainWindow?.hide();
    });

    mainWindow.on("ready-to-show", () => {
        if (options.show ?? true) {
            mainWindow?.show();
        }
    });

    const uiUrl = isDev() ? `http://localhost:${DEV_PORT}/` : pathToFileURL(getUIPath()).href;
    restrictDictationMedia(mainWindow.webContents, uiUrl);
    routeExternalLinks(mainWindow.webContents, uiUrl, (url) => shell.openExternal(url));

    // Load the UI
    if (isDev()) {
        mainWindow.loadURL(uiUrl);
    } else {
        mainWindow.loadFile(getUIPath());
    }

    return mainWindow;
}

/**
 * Get the main window instance
 */
export function getMainWindow(): BrowserWindow | null {
    return mainWindow;
}

/**
 * Set the main window reference
 */
export function setMainWindow(window: BrowserWindow | null): void {
    mainWindow = window;
}

/**
 * Send a message to the main window's web contents
 */
export function sendToMainWindow(channel: string, ...args: unknown[]): void {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(channel, ...args);
    }
}

/**
 * Broadcast an event to all windows
 */
export function broadcastToAllWindows(channel: string, ...args: unknown[]): void {
    const windows = BrowserWindow.getAllWindows();
    for (const win of windows) {
        if (!win.isDestroyed()) {
            win.webContents.send(channel, ...args);
        }
    }
}
