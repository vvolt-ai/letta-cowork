/**
 * Base HTTP Client
 * 
 * Provides low-level HTTP functionality with token management,
 * automatic token refresh, and error handling.
 */

import { execSync } from "child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "fs";
import { homedir } from "os";
import { dirname, join } from "path";

import type {
  AuthenticatedUser,
  AuthResponsePayload,
  AuthTokens,
  RequestOptions,
} from "../types.js";

// Storage path for tokens
const TOKENS_PATH = join(homedir(), ".letta-cowork", "api-tokens.json");

// Env file written so external terminal processes can source/read the token
const COWORK_ENV_PATH = join(homedir(), ".letta-cowork", "cowork.env");
const COWORK_TOKEN_PATH = join(homedir(), ".letta-cowork", ".cowork-token");

/**
 * Base HTTP Client
 * 
 * Handles token management, authentication, and HTTP requests.
 */
export class BaseHttpClient {
  protected baseUrl: string;
  protected tokens: AuthTokens | null = null;
  private refreshPromise: Promise<AuthTokens | null> | null = null;
  private refreshGeneration?: number;
  private authGeneration = 0;
  /** Identity epoch, not token material. Same-actor token refresh leaves it stable. */
  get authContextRevision(): number { return this.authGeneration; }
  private authRetired = false;
  retireAuthenticationContext(): void { this.authRetired = true; this.invalidateAuth(); }
  private lastAuthIdentity?: string;
  private authIdentity(user = this.tokens?.user): string { return JSON.stringify([this.baseUrl, user?.id ?? null, user?.currentOrganization?.organizationId ?? user?.organizationId ?? null]); }
  /** Drop subclass-owned sensitive session state on login/logout/account changes. */
  protected onAuthContextInvalidated(): void {}
  private invalidateAuth(): void { this.authGeneration = (this.authGeneration ?? 0) + 1; this.refreshPromise = null; this.refreshGeneration = undefined; this.onAuthContextInvalidated(); }
  private _onAuthExpired: (() => void) | null = null;

  constructor(baseUrl?: string) {
    this.baseUrl = baseUrl || process.env.VERA_COWORK_API_URL || "https://vera-cowork-server.ngrok.app";
    this.loadTokens();
    this.lastAuthIdentity = this.authIdentity();
  }

  /**
   * Set callback to be called when authentication expires
   */
  set onAuthExpired(callback: (() => void) | null) {
    this._onAuthExpired = callback;
  }

  // ============================================
  // Token Management
  // ============================================

  private syncAuthEnv(): void {
    const accessToken = this.tokens?.accessToken?.trim();

    if (accessToken) {
      // Keep the credential and its API origin together so external clients do
      // not authenticate to one Vera deployment and send requests to another.
      process.env.COWORK_TOKEN = accessToken;
      process.env.VERA_COWORK_API_URL = this.baseUrl;

      // Write values for scripts/agents that do not inherit Electron's process env.
      this.writeEnvFile(accessToken);

      // Persist values for new terminal sessions.
      this.writeUserShellEnv(accessToken);

      // macOS: make values available to newly launched GUI/terminal processes.
      this.setLaunchctlEnv(accessToken);
      return;
    }

    // Clear all Cowork-managed authentication metadata.
    delete process.env.COWORK_TOKEN;
    delete process.env.VERA_COWORK_API_URL;
    this.writeEnvFile(null);
    this.writeUserShellEnv(null);
    this.setLaunchctlEnv(null);
  }

  private writeEnvFile(token: string | null): void {
    try {
      const dir = dirname(COWORK_ENV_PATH);
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true });

      if (token) {
        writeFileSync(
          COWORK_ENV_PATH,
          `export COWORK_TOKEN=${token}\nexport VERA_COWORK_API_URL=${this.baseUrl}\n`,
          { mode: 0o600, encoding: "utf8" },
        );
        writeFileSync(COWORK_TOKEN_PATH, token, { mode: 0o600, encoding: "utf8" });
      } else {
        writeFileSync(COWORK_ENV_PATH, "", { mode: 0o600, encoding: "utf8" });
        writeFileSync(COWORK_TOKEN_PATH, "", { mode: 0o600, encoding: "utf8" });
      }
    } catch (err) {
      console.warn("[CoworkAuth] Failed to write env file:", err);
    }
  }

  private writeUserShellEnv(token: string | null): void {
    const MARKER_START = "# BEGIN COWORK_TOKEN (managed by Vera Cowork)";
    const MARKER_END = "# END COWORK_TOKEN";

    // Determine shell env file: prefer ~/.zshenv (zsh default on macOS), fallback to ~/.profile
    const zshenv = join(homedir(), ".zshenv");
    const profile = join(homedir(), ".profile");
    const envFile = process.platform === "darwin" ? zshenv : profile;

    try {
      let existing = "";
      if (existsSync(envFile)) {
        existing = readFileSync(envFile, "utf8");
      }

      // Remove any previous block
      const blockRegex = new RegExp(
        `\\n?${MARKER_START}[\\s\\S]*?${MARKER_END}\\n?`,
        "g"
      );
      let updated = existing.replace(blockRegex, "");

      // Insert a single managed block so the token always carries its API origin.
      if (token) {
        const block =
          `\n${MARKER_START}\n` +
          `export COWORK_TOKEN=${token}\n` +
          `export VERA_COWORK_API_URL=${this.baseUrl}\n` +
          `${MARKER_END}\n`;
        updated = updated.trimEnd() + block;
      }

      writeFileSync(envFile, updated, { encoding: "utf8" });
    } catch (err) {
      console.warn("[CoworkAuth] Failed to write user shell env:", err);
    }
  }

  private setLaunchctlEnv(token: string | null): void {
    if (process.platform !== "darwin") return;
    try {
      if (token) {
        // Escape values for shell safety.
        const safeToken = token.replace(/'/g, "'\\''");
        const safeBaseUrl = this.baseUrl.replace(/'/g, "'\\''");
        execSync(`launchctl setenv COWORK_TOKEN '${safeToken}'`, { stdio: "ignore" });
        execSync(`launchctl setenv VERA_COWORK_API_URL '${safeBaseUrl}'`, {
          stdio: "ignore",
        });
      } else {
        execSync("launchctl unsetenv COWORK_TOKEN", { stdio: "ignore" });
        execSync("launchctl unsetenv VERA_COWORK_API_URL", { stdio: "ignore" });
      }
    } catch {
      // launchctl may not be available in all macOS contexts — ignore silently
    }
  }

  private loadTokens(): void {
    try {
      if (existsSync(TOKENS_PATH)) {
        const data = readFileSync(TOKENS_PATH, "utf8");
        this.tokens = JSON.parse(data);
        this.syncAuthEnv();
      }
    } catch (error) {
      console.warn("Failed to load API tokens:", error);
      this.tokens = null;
      this.syncAuthEnv();
    }
  }

  protected normalizeProfileResponse(data: AuthenticatedUser): AuthenticatedUser {
    const currentOrganization = data?.currentOrganization ?? null;
    return {
      ...data,
      organizationId:
        currentOrganization?.organizationId ??
        data?.organizationId ??
        this.tokens?.user.organizationId,
      role: currentOrganization?.role ?? data?.role ?? this.tokens?.user.role,
      currentOrganization,
      memberships: data?.memberships ?? [],
    };
  }

  protected applyAuthResponse(data: AuthResponsePayload, refreshGeneration?: number): AuthTokens {
    if (this.authRetired) throw Error('API_AUTH_STATE_CHANGED');
    const rawUser = data?.user ?? this.tokens?.user;
    const currentOrganization =
      data?.currentOrganization ?? rawUser?.currentOrganization ?? null;
    const memberships = data?.memberships ?? rawUser?.memberships ?? [];

    if (!rawUser?.id || !rawUser?.email) {
      throw new Error("Authentication response did not include a valid user");
    }

    const next: AuthTokens = {
      accessToken: data.accessToken,
      refreshToken: data.refreshToken ?? this.tokens?.refreshToken ?? "",
      expiresIn: data.expiresIn,
      user: {
        ...rawUser,
        organizationId:
          currentOrganization?.organizationId ??
          rawUser.organizationId ??
          this.tokens?.user.organizationId,
        role:
          currentOrganization?.role ?? rawUser.role ?? this.tokens?.user.role,
        currentOrganization,
        memberships,
      },
    };
    if (refreshGeneration !== undefined) {
      if (this.authGeneration !== refreshGeneration || this.authIdentity(next.user) !== this.authIdentity()) throw Error('API_AUTH_STATE_CHANGED');
    } else this.invalidateAuth();
    this.tokens = next;
    this.lastAuthIdentity = this.authIdentity();
    this.saveTokens();
    return this.tokens;
  }

  private fenceAuthIdentity(): void {
    const identity = this.authIdentity();
    if (this.lastAuthIdentity !== undefined && identity !== this.lastAuthIdentity) this.invalidateAuth();
    this.lastAuthIdentity = identity;
  }
  private resetAuthState(): void {
    this.invalidateAuth(); this.tokens = null; this.lastAuthIdentity = this.authIdentity();
  }
  protected saveTokens(): void {
    if (this.authRetired) throw Error('API_AUTH_STATE_CHANGED');
    this.fenceAuthIdentity();
    try {
      const dir = dirname(TOKENS_PATH);
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
      writeFileSync(TOKENS_PATH, JSON.stringify(this.tokens, null, 2), "utf8");
      this.syncAuthEnv();
    } catch (error) {
      console.error("Failed to save API tokens:", error);
    }
  }

  clearTokens(): void {
    if (this.authRetired) { this.resetAuthState(); return; }
    this.resetAuthState();
    this.syncAuthEnv();
    try {
      if (existsSync(TOKENS_PATH)) {
        writeFileSync(TOKENS_PATH, "{}", "utf8");
      }
    } catch (error) {
      console.warn("Failed to clear token file:", error);
    }
  }

  isAuthenticated(): boolean {
    return this.tokens !== null && this.tokens.accessToken !== "";
  }

  get currentUser(): AuthTokens["user"] | null {
    return this.tokens?.user || null;
  }

  get accessToken(): string | null {
    return this.tokens?.accessToken || null;
  }

  get apiBaseUrl(): string {
    return this.baseUrl;
  }

  // ============================================
  // HTTP Methods
  // ============================================

  /** Main-process owned transport for model submissions. Unlike request(), this
   * never refreshes/replays a POST after a potentially accepted submission.
   * Same-actor token refresh is allowed; identity/org changes retire the scope. */
  captureOwnedRequestScope() {
    const generation=this.authGeneration,baseUrl=this.baseUrl;
    const assertCurrent=()=>{if(this.authRetired||this.authGeneration!==generation||this.baseUrl!==baseUrl)throw Error('API_AUTH_STATE_CHANGED');};
    type OwnedOptions = {method?:'GET'|'POST';body?:unknown;signal?:AbortSignal;executionGrant?:string};
    const open=async(path:string,options:OwnedOptions={})=>{
      assertCurrent();options.signal?.throwIfAborted();
      if(!path.startsWith('/')||path.startsWith('//'))throw Error('INVALID_OWNED_API_PATH');
      const token=this.tokens?.accessToken;if(!token)throw Error('API_AUTH_REQUIRED');
      const multipart=options.body instanceof FormData;
      const response=await fetch(baseUrl.replace(/\/$/,'')+path,{method:options.method??'GET',redirect:'error',signal:options.signal,
        headers:{Authorization:`Bearer ${token}`,...(multipart?{}:{'Content-Type':'application/json'}),
          ...(options.executionGrant && ['/desktop-execution/v1/tools', '/desktop-execution/v1/children'].includes(path) ? {'x-vera-execution-grant': options.executionGrant} : {})},body:options.body===undefined?undefined:multipart?options.body as FormData:JSON.stringify(options.body)});
      try{assertCurrent();}catch(error){await response.body?.cancel().catch(()=>undefined);throw error;}
      if(!response.ok){await response.body?.cancel().catch(()=>undefined);throw Error(`OWNED_API_HTTP_${response.status}`);}
      return response;
    };
    return Object.freeze({apiBaseUrl:baseUrl,assertCurrent,open,
      request:async<T>(path:string,options:OwnedOptions={})=>{const response=await open(path,options);const result=await response.json() as T;assertCurrent();return result;}});
  }

  async request<T>(
    path: string,
    options: RequestOptions = {}
  ): Promise<T> {
    // Default suppressAuthExpired to true — background/IPC calls should never
    // trigger a global logout on their own. Only callers that explicitly need
    // logout-on-401 behaviour should pass suppressAuthExpired: false.
    const { method = "GET", body, requireAuth = true, suppressAuthExpired = true, signal } = options;
    signal?.throwIfAborted();
    if (this.authRetired) throw Error('API_AUTH_STATE_CHANGED');
    const requestGeneration = this.authGeneration;
    const sentToken = this.tokens?.accessToken;

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };

    if(options.accept)headers.Accept=options.accept;
    if (requireAuth && this.tokens?.accessToken) {
      headers["Authorization"] = `Bearer ${this.tokens.accessToken}`;
    }

    // Properly join URL parts
    const url = this.baseUrl.endsWith('/') && path.startsWith('/')
      ? `${this.baseUrl}${path.slice(1)}`
      : `${this.baseUrl}${path}`;

    const response = await fetch(url, {
      signal,
      redirect:options.rejectRedirects?'error':undefined,
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    if(this.authGeneration!==requestGeneration||this.authRetired)throw Error('API_AUTH_STATE_CHANGED');
    // Handle 401 - try to refresh token
    if (response.status === 401) {
      if (this.authGeneration !== requestGeneration) throw Error('API_AUTH_STATE_CHANGED');
      // Try to refresh if we have a refresh token
      if (options.retryAuthentication!==false&&this.tokens?.refreshToken) {
        signal?.throwIfAborted();
        const newTokens = this.tokens?.accessToken !== sentToken ? this.tokens : await this.refreshAccessToken(requestGeneration);
        if (this.authGeneration !== requestGeneration) throw Error('API_AUTH_STATE_CHANGED');
        if (newTokens) {
          signal?.throwIfAborted();
          // Retry with new token
          headers["Authorization"] = `Bearer ${newTokens.accessToken}`;
          const retryResponse = await fetch(url, {
            signal,
            redirect:options.rejectRedirects?'error':undefined,
            method,
            headers,
            body: body ? JSON.stringify(body) : undefined,
          });
          if(this.authGeneration!==requestGeneration||this.authRetired)throw Error('API_AUTH_STATE_CHANGED');
          if (!retryResponse.ok) {
            const error = await retryResponse.text();
            throw Object.assign(new Error(`API error: ${retryResponse.status} - ${error}`),{httpStatus:retryResponse.status});
          }
          const result=retryResponse.status===204?undefined:await retryResponse.json();
          if(this.authGeneration!==requestGeneration||this.authRetired)throw Error('API_AUTH_STATE_CHANGED');
          return result as T;
        }
      }
      if (this.authGeneration !== requestGeneration) throw Error('API_AUTH_STATE_CHANGED');
      // Refresh failed or no refresh token - clear and notify
      if (!suppressAuthExpired) {
        this.clearTokens();
        this._onAuthExpired?.();
      }
      throw Object.assign(new Error("Authentication expired. Please login again."),{httpStatus:401});
    }

    if (!response.ok) {
      const error = await response.text();
      throw Object.assign(new Error(`API error: ${response.status} - ${error}`),{httpStatus:response.status});
    }

    // 204 No Content — return undefined (e.g. DELETE responses)
    if (response.status === 204) return undefined as unknown as T;

    const result=await response.json();
    if(this.authGeneration!==requestGeneration||this.authRetired)throw Error('API_AUTH_STATE_CHANGED');
    return result;
  }

  private async refreshAccessToken(generation = this.authGeneration): Promise<AuthTokens | null> {
    if (generation !== this.authGeneration) return null;
    if (this.refreshPromise && this.refreshGeneration === generation) return this.refreshPromise;
    const work = this.doRefreshToken(generation, this.tokens?.refreshToken ?? '');
    this.refreshPromise = work; this.refreshGeneration = generation;
    try { return await work; } finally { if (this.refreshPromise === work) { this.refreshPromise = null; this.refreshGeneration = undefined; } }
  }

  private async doRefreshToken(generation: number, refreshToken: string): Promise<AuthTokens | null> {
    if (!refreshToken || generation !== this.authGeneration) {
      return null;
    }

    try {
      const response = await fetch(`${this.baseUrl}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      });

      if (!response.ok) {
        return null;
      }

      const data = await response.json();
      if (generation !== this.authGeneration || this.tokens?.refreshToken !== refreshToken) return null;
      return this.applyAuthResponse(data, generation);
    } catch (error) {
      console.error("Failed to refresh token:", error);
      return null;
    }
  }
}
