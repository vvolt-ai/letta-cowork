import { isIP } from 'node:net';
import type {
  DesktopBuildVariant,
  DesktopDownloadAction,
  DesktopUpdateState,
  DesktopReleaseSummary,
} from './update-types.js';
import type { InstallerAsset, StagedInstaller } from './update-installer.js';
import { isZipInstaller, type ZipInstaller } from './update-zip.js';
export const AUTO_UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;
export interface UpdateScope {
  key: string;
  fetchLatest: () => Promise<unknown>;
}
export interface UpdateDependencies {
  version: string;
  platform: string;
  arch: string;
  isPackaged: boolean;
  scope: () => UpdateScope | null;
  now: () => number;
  readSnooze: () => unknown;
  writeSnooze: (value: { scope: string; version: string; until: number }) => void;
  openDownload: (url: string) => Promise<unknown>;
  variant?: DesktopBuildVariant;
  stage?: (asset: InstallerAsset, signal: AbortSignal) => Promise<StagedInstaller>;
  windowsInstall?: {
    confirm: () => Promise<boolean>;
    reserve: () => () => void;
    quit: () => void;
  };
  emit: (state: DesktopUpdateState) => void;
}
interface ApprovedRelease {
  key: string;
  url: string;
  version: string;
  format: DesktopReleaseSummary['format'];
  sha256?: string;
  variant?: DesktopBuildVariant;
  requireWindowsInstallerTrust?: boolean;
  installer?: ZipInstaller;
}
const sameRelease = (a: ApprovedRelease, b?: ApprovedRelease) =>
  !!b &&
  a.key === b.key &&
  a.url === b.url &&
  a.version === b.version &&
  a.sha256 === b.sha256 &&
  a.variant === b.variant &&
  a.requireWindowsInstallerTrust === b.requireWindowsInstallerTrust &&
  a.installer?.entryName === b.installer?.entryName &&
  a.installer?.sha256 === b.installer?.sha256 &&
  a.format === b.format;
export function stableParts(value: unknown): number[] | null {
  if (typeof value !== 'string' || !/^\d+\.\d+\.\d+$/.test(value)) return null;
  const tokens = value.split('.');
  if (tokens.some((v) => v.length > 1 && v.startsWith('0'))) return null;
  const parts = tokens.map(Number);
  return parts.every(Number.isSafeInteger) ? parts : null;
}
export function newerVersion(next: string, current: string): boolean {
  const a = stableParts(next),
    b = stableParts(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}
export function targetOsVersion(platform: string, kernel: string): string {
  const match = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(kernel);
  if (!match) return '0.0.0';
  if (platform === 'darwin') {
    const major = Number(match[1]);
    return major >= 20 ? `${major - 9}.0.0` : '10.0.0';
  }
  return `${match[1]}.${match[2] ?? 0}.${match[3] ?? 0}`;
}
export function safeDownloadUrl(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048) throw Error('Invalid release download');
  const u = new URL(value);
  if (
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.hash ||
    (u.port && u.port !== '443') ||
    isIP(u.hostname.replace(/^\[|\]$/g, '')) ||
    u.hostname === 'localhost' ||
    u.hostname.endsWith('.localhost') ||
    u.hostname.endsWith('.local')
  )
    throw Error('Invalid release download');
  return u.href;
}
export class DesktopUpdateService {
  private state: DesktopUpdateState;
  private key: string | null = null;
  private revision = 0;
  private flight?: { key: string; promise: Promise<DesktopUpdateState> };
  private operation = 0;
  private lastAttempt = -Infinity;
  private approved?: ApprovedRelease;
  private staged?: { release: ApprovedRelease; installer: StagedInstaller };
  private staging?: { release: ApprovedRelease; controller: AbortController };
  private opening?: AbortController;
  private confirmingQuit = false;
  private handingOff = false;
  private disposed = false;
  constructor(private readonly deps: UpdateDependencies) {
    this.state = this.initial('idle');
  }
  private initial(status: DesktopUpdateState['status']): DesktopUpdateState {
    return {
      revision: this.revision,
      currentVersion: this.deps.version,
      platform: this.deps.platform,
      arch: this.deps.arch,
      status,
      showPrompt: false,
    };
  }
  private publish(next: DesktopUpdateState): DesktopUpdateState {
    this.state = { ...next, revision: ++this.revision };
    try {
      this.deps.emit(this.snapshot());
    } catch {
      /* A closing renderer is not an update failure. */
    }
    return this.snapshot();
  }
  private snapshot(): DesktopUpdateState {
    return { ...this.state, ...(this.state.release ? { release: { ...this.state.release } } : {}) };
  }
  private currentScope() {
    const scope = this.disposed ? null : this.deps.scope();
    if ((scope?.key ?? null) !== this.key) {
      this.key = scope?.key ?? null;
      this.operation++;
      this.approved = undefined;
      this.clearInstaller();
      this.lastAttempt = -Infinity;
      this.publish(this.initial(scope ? 'idle' : 'signed-out'));
    }
    return scope;
  }
  private clearInstaller() {
    this.staging?.controller.abort();
    this.staging = undefined;
    this.opening?.abort();
    const previous = this.staged;
    this.staged = undefined;
    if (previous) void previous.installer.discard();
  }
  dispose() {
    this.disposed = true;
    this.operation++;
    this.approved = undefined;
    this.clearInstaller();
  }
  private updateInstaller(state: DesktopUpdateState, browserOnly: boolean): DesktopUpdateState {
    const release = this.approved;
    if (this.staged && sameRelease(this.staged.release, release))
      return { ...state, backgroundDownload: 'ready' };
    if (this.staging && sameRelease(this.staging.release, release))
      return { ...state, backgroundDownload: 'downloading' };
    this.clearInstaller();
    const { stage, variant, isPackaged } = this.deps;
    if (
      browserOnly ||
      !stage ||
      !isPackaged ||
      !variant ||
      !release?.sha256 ||
      release.variant !== variant
    )
      return state;
    const controller = new AbortController();
    this.staging = { release, controller };
    const task = this.staging;
    const current = () =>
      this.staging === task &&
      this.currentScope()?.key === release.key &&
      !controller.signal.aborted;
    void Promise.resolve().then(async () => {
      // When a feed refresh is in flight, a completed file can be staged privately
      // but cannot be opened until that refresh reapproves the exact asset.
      try {
        const installer = await stage({ ...release, sha256: release.sha256! }, controller.signal);
        if (!current()) {
          await installer.discard();
          return;
        }
        this.staging = undefined;
        this.staged = { release, installer };
        if (sameRelease(release, this.approved))
          this.publish({ ...this.state, backgroundDownload: 'ready' });
      } catch {
        if (!current()) return;
        this.staging = undefined;
        if (sameRelease(release, this.approved))
          this.publish({ ...this.state, backgroundDownload: 'failed' });
      }
    });
    return { ...state, backgroundDownload: 'downloading' };
  }
  getState(): DesktopUpdateState {
    const scope = this.currentScope();
    if (!scope && this.state.status !== 'signed-out')
      return this.publish(this.initial('signed-out'));
    return this.snapshot();
  }
  async check(manual = false, force = false, browserOnly = false): Promise<DesktopUpdateState> {
    if (this.handingOff) return this.snapshot();
    const scope = this.currentScope();
    if (!scope) return this.publish(this.initial('signed-out'));
    if (!manual && !this.deps.isPackaged) return this.getState();
    if (this.flight?.key === scope.key) return this.flight.promise;
    const wait = manual ? 30000 : AUTO_UPDATE_CHECK_INTERVAL_MS;
    if (!force && this.deps.now() - this.lastAttempt < wait) {
      if (manual && this.state.status === 'available')
        return this.publish({ ...this.state, showPrompt: true });
      return this.snapshot();
    }
    if (!stableParts(this.deps.version))
      return this.publish({
        ...this.initial('unsupported'),
        message: 'Only stable app versions support this update channel.',
      });
    const op = ++this.operation;
    this.lastAttempt = this.deps.now();
    this.approved = undefined;
    this.publish({ ...this.initial('checking'), lastCheckedAt: this.state.lastCheckedAt });
    const promise = (async () => {
      try {
        const raw = await scope.fetchLatest();
        if (this.currentScope()?.key !== scope.key || op !== this.operation) return this.getState();
        const parsed = this.parse(raw, scope.key, manual);
        return this.publish(
          this.updateInstaller({ ...parsed, lastCheckedAt: this.deps.now() }, browserOnly),
        );
      } catch (error) {
        if (this.currentScope()?.key !== scope.key || op !== this.operation) return this.getState();
        this.approved = undefined;
        this.clearInstaller();
        const status = (error as { status?: unknown })?.status;
        const message =
          status === 404
            ? 'This Vera server does not support update checks yet.'
            : status === 401 || status === 403
              ? 'Sign in to Vera to check for app updates.'
              : 'Could not check for updates. Check your Vera connection and try again.';
        return this.publish({
          ...this.initial(status === 404 ? 'unconfigured' : 'error'),
          lastCheckedAt: this.deps.now(),
          message,
        });
      }
    })();
    this.flight = { key: scope.key, promise };
    try {
      return await promise;
    } finally {
      if (this.flight?.promise === promise) this.flight = undefined;
    }
  }
  private parse(raw: unknown, key: string, manual: boolean): DesktopUpdateState {
    if (!raw || typeof raw !== 'object') throw Error('Invalid feed');
    const data = raw as Record<string, unknown>;
    if (
      data.schemaVersion !== 1 ||
      data.currentVersion !== this.deps.version ||
      !['available', 'up-to-date', 'unconfigured', 'unsupported'].includes(String(data.status))
    )
      throw Error('Invalid feed');
    if (data.status !== 'available') {
      const message =
        data.status === 'unconfigured'
          ? 'No app release feed has been configured on Vera.'
          : data.status === 'unsupported'
            ? 'No compatible update is published for this platform or OS.'
            : undefined;
      return {
        ...this.initial(data.status as DesktopUpdateState['status']),
        ...(message ? { message } : {}),
      };
    }
    const r = data.release as Record<string, unknown> | undefined;
    if (
      r &&
      this.deps.variant &&
      ((r.variant !== undefined && r.variant !== this.deps.variant) ||
        (r.variant === undefined && this.deps.variant === 'remote-only'))
    )
      return {
        ...this.initial('unsupported'),
        message: 'No update is published for this Cowork edition.',
      };
    const windowsZip = this.deps.platform === 'win32' && r?.format === 'zip';
    const installer = r?.installer;
    const format = windowsZip
      ? 'zip'
      : this.deps.platform === 'darwin'
        ? 'dmg'
        : this.deps.platform === 'win32'
          ? 'exe'
          : 'tar.xz';
    if (
      !r ||
      !stableParts(r.version) ||
      !newerVersion(String(r.version), this.deps.version) ||
      r.platform !== this.deps.platform ||
      r.arch !== this.deps.arch ||
      r.format !== format ||
      (windowsZip
        ? (r.variant !== 'full' && r.variant !== 'remote-only') ||
          typeof r.sha256 !== 'string' ||
          r.sha256.length !== 64 ||
          !isZipInstaller(installer)
        : installer !== undefined) ||
      (r.windowsRestart !== undefined &&
        (r.windowsRestart !== true || format !== 'exe' || !r.sha256 || !r.variant)) ||
      typeof r.notes !== 'string' ||
      r.notes.length > 6000 ||
      typeof r.publishedAt !== 'string' ||
      !Number.isFinite(Date.parse(r.publishedAt)) ||
      Date.parse(r.publishedAt) > this.deps.now() ||
      (r.sha256 !== undefined &&
        r.sha256 !== '' &&
        (typeof r.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(r.sha256))) ||
      (r.minimumOsVersion !== undefined &&
        (typeof r.minimumOsVersion !== 'string' ||
          !/^\d{1,5}(?:\.\d{1,5}){0,2}$/.test(r.minimumOsVersion)))
    )
      throw Error('Invalid release');
    const url = safeDownloadUrl(r.downloadUrl);
    const release: DesktopReleaseSummary = {
      version: String(r.version),
      publishedAt: r.publishedAt,
      notes: r.notes,
      format,
      ...(r.sha256 ? { sha256: r.sha256 as string } : {}),
      ...(r.minimumOsVersion ? { minimumOsVersion: String(r.minimumOsVersion) } : {}),
    };
    const snooze = this.deps.readSnooze() as {
      scope?: unknown;
      version?: unknown;
      until?: unknown;
    } | null;
    const hidden =
      !manual &&
      snooze?.scope === key &&
      snooze.version === release.version &&
      typeof snooze.until === 'number' &&
      Number.isFinite(snooze.until) &&
      snooze.until > this.deps.now() &&
      snooze.until <= this.deps.now() + 86400000;
    this.approved = {
      key,
      url,
      version: release.version,
      format,
      sha256: release.sha256,
      // Preserve the stricter trust checks on existing pilot releases, but
      // the legacy feed field never enables a restart on this client.
      ...(r.windowsRestart === true ? { requireWindowsInstallerTrust: true } : {}),
      ...(windowsZip &&
        isZipInstaller(installer) && {
          installer: {
            entryName: installer.entryName,
            sha256: installer.sha256,
          },
        }),
      ...(r.variant === 'full' || r.variant === 'remote-only' ? { variant: r.variant } : {}),
    };
    return { ...this.initial('available'), release, showPrompt: !hidden };
  }
  dismiss(version: unknown): DesktopUpdateState {
    const scope = this.currentScope();
    if (scope && this.state.status === 'available' && version === this.state.release?.version) {
      this.deps.writeSnooze({
        scope: scope.key,
        version: String(version),
        until: this.deps.now() + 86400000,
      });
      return this.publish({ ...this.state, showPrompt: false });
    }
    return this.getState();
  }
  async download(version: unknown, action: unknown = 'browser'): Promise<{ opened: boolean }> {
    if (typeof version !== 'string' || !stableParts(version)) throw Error('Invalid update version');
    if (action !== 'browser' && action !== 'installer' && action !== 'quit-and-install')
      throw Error('Invalid update action');
    const mode: DesktopDownloadAction = action;
    const handoff = mode === 'quit-and-install' ? this.deps.windowsInstall : undefined;
    if (
      mode === 'quit-and-install' &&
      (!handoff || this.deps.platform !== 'win32' || !this.deps.isPackaged)
    )
      throw Error('Quit and install is unavailable.');
    const key = this.currentScope()?.key;
    if (!key) throw Error('Sign in to Vera first.');
    const selected = this.approved;
    if (!selected || selected.key !== key || selected.version !== version)
      throw Error('Check for updates before downloading.');
    if (this.opening || this.confirmingQuit || this.handingOff)
      throw Error('An update is already opening.');
    const staged = mode !== 'browser' ? this.staged : undefined;
    if (mode !== 'browser' && (!staged || !sameRelease(staged.release, selected)))
      throw Error('No verified installer staged. Check for updates again.');
    if (handoff) {
      this.confirmingQuit = true;
      try {
        if (!(await handoff.confirm())) return { opened: false };
      } finally {
        this.confirmingQuit = false;
      }
      if (
        this.currentScope()?.key !== key ||
        staged !== this.staged ||
        !sameRelease(selected, this.approved)
      )
        throw Error('Update details changed. Check for updates again.');
    }
    await this.check(true, true, mode === 'browser');
    const approved = this.approved;
    if (
      this.currentScope()?.key !== key ||
      this.state.status !== 'available' ||
      !sameRelease(selected, approved)
    )
      throw Error('Update details changed. Check for updates again.');
    if (this.opening || this.confirmingQuit || this.handingOff)
      throw Error('An update is already opening.');
    if (staged) {
      if (staged !== this.staged)
        throw Error('The staged installer changed. Check for updates again.');
      const controller = new AbortController();
      this.opening = controller;
      let preserveOnError = false;
      try {
        await staged.installer.verify(controller.signal, !!handoff);
        if (
          this.currentScope()?.key !== key ||
          staged !== this.staged ||
          !sameRelease(selected, this.approved) ||
          controller.signal.aborted
        )
          throw Error('Update details changed. Check for updates again.');
        if (handoff) {
          // If local work started during confirmation or verification, leave
          // the verified file staged and do not ask Windows to open it.
          preserveOnError = true;
          const resumeWork = handoff.reserve();
          this.handingOff = true;
          // Quit, window-close or an auth change must not delete bytes that
          // Windows may still be opening. A failed launch discards them below.
          this.staged = undefined;
          try {
            await staged.installer.open();
          } catch (error) {
            this.handingOff = false;
            resumeWork();
            await staged.installer.discard();
            if (this.currentScope()?.key === key && sameRelease(selected, this.approved))
              this.publish({ ...this.state, backgroundDownload: 'failed' });
            throw error;
          }
          handoff.quit();
          return { opened: true };
        }
        await staged.installer.open();
        if (this.currentScope()?.key === key && this.staged === staged)
          this.publish({ ...this.state, showPrompt: false, installerOpened: true });
        return { opened: true };
      } catch (error) {
        if (!preserveOnError && this.staged === staged) {
          this.clearInstaller();
          if (sameRelease(selected, this.approved))
            this.publish({ ...this.state, backgroundDownload: 'failed' });
        }
        throw error;
      } finally {
        if (this.opening === controller) this.opening = undefined;
      }
    }
    await this.deps.openDownload(safeDownloadUrl(selected.url));
    if (this.currentScope()?.key === key)
      this.publish({ ...this.state, showPrompt: false, downloadOpened: true });
    return { opened: true };
  }
}
