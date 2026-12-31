import { execSync } from "child_process";

import { app, globalShortcut } from "electron";

import { cleanupAllSessions } from "../ipc/index.js";
import { getOwnedDesktopSdkSessions, shutdownDesktopSdkSessions } from '../libs/runner/sdk/index.js';
import { schedulerService } from '../services/scheduler/index.js';
import { teardownScheduler } from '../services/scheduler/bootstrap.js';
import type { WindowsRestartHandoff } from '../services/desktop-updates/windows-restart.js';
import { isDev, DEV_PORT } from "../utils/index.js";
import { stopPolling } from "../utils/test-helper.js";
import { shutdownRemoteAccessService } from '../services/remote-access/remoteAccessService.js';

let cleanupComplete = false;
let cleanupPromise:Promise<void>|undefined;
let quitRequested = false;

/**
 * Kill the Vite dev server if running
 */
export function killViteDevServer(): void {
    if (!isDev()) return;
    try {
        if (process.platform === 'win32') {
            execSync(`for /f "tokens=5" %a in ('netstat -ano ^| findstr :${DEV_PORT}') do taskkill /PID %a /F`, { stdio: 'ignore', shell: 'cmd.exe' });
        } else {
            execSync(`lsof -ti:${DEV_PORT} | xargs kill -9 2>/dev/null || true`, { stdio: 'ignore' });
        }
    } catch {
        // Process may already be dead
    }
}

/**
 * Cleanup function to run on app quit
 */
export async function cleanup(): Promise<void> {
    if (cleanupComplete) return;
    if(cleanupPromise)return cleanupPromise;
    cleanupPromise=(async()=>{
      stopPolling();
      cleanupAllSessions();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          Promise.allSettled([shutdownDesktopSdkSessions(), shutdownRemoteAccessService()]).then(results => {
            if (results.some(result => result.status === 'rejected')) throw Error('LOCAL_SHUTDOWN_UNVERIFIED');
          }),
          new Promise<never>((_, reject) => { timer = setTimeout(() => reject(Error('LOCAL_SHUTDOWN_TIMEOUT')), 5000); }),
        ]);
      } catch {
        console.warn('[lifecycle] Local SDK cleanup incomplete; quitting. Remote execution was not verified or cancelled.');
      } finally {
        if (timer) clearTimeout(timer);
      }
      globalShortcut.unregisterAll();
      killViteDevServer();
      cleanupComplete=true;
    })().catch(error=>{cleanupPromise=undefined;throw error;});
    return cleanupPromise;
}

/**
 * Handle termination signals
 */
export function handleSignal(): void {
    if (quitRequested) return;
    quitRequested = true;
    (app as unknown as { isQuitting?: boolean }).isQuitting = true;
    void cleanup().then(() => app.quit(), () => {
      cleanupComplete = true;
      app.quit();
    });
}

export function restartForWindowsUpdate(handoff: WindowsRestartHandoff): void {
    if (process.platform !== 'win32' || !app.isPackaged || quitRequested)
        throw Error('Cowork is not ready to restart.');
    if (schedulerService.hasActiveRuns || getOwnedDesktopSdkSessions().some(session => !session.canRestartDesktop))
        throw Error('Finish active Cowork work before restarting.');
    // No await between the last busy check, arming, and shutdown initiation.
    handoff.commit();
    try { teardownScheduler(); }
    catch { console.warn('[lifecycle] Scheduler teardown incomplete during requested update.'); }
    finally { handleSignal(); }
}

/**
 * Setup app lifecycle event handlers
 */
export function setupLifecycleHandlers(): void {
    app.on('before-quit',event=>{
      if(cleanupComplete)return;
      event.preventDefault();
      handleSignal();
    });
    app.on("will-quit", cleanup);
    app.on("window-all-closed", () => {
        // Keep the process alive by default so background services, bridges,
        // schedulers, and the tray/menu-bar entry continue running.
        if (process.platform !== "darwin") return;
    });

    process.on("SIGTERM", handleSignal);
    process.on("SIGINT", handleSignal);
    process.on("SIGHUP", handleSignal);
}

/**
 * Register global keyboard shortcuts
 */
export function registerGlobalShortcuts(): void {
    globalShortcut.register('CommandOrControl+Q', () => {
        (app as unknown as { isQuitting?: boolean }).isQuitting = true;
        handleSignal();
    });
}

/**
 * Check if cleanup has already been completed
 */
export function isCleanupComplete(): boolean {
    return cleanupComplete;
}
