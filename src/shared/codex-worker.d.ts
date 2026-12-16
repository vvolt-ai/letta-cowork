/** Shared type-only contract. Never transport Codex tokens or auth.json contents. */
export interface CodexWorkerSettings {
  enabled: boolean;
  executablePath: string;
  codexHome: string;
  voltaHome: string;
  acknowledgeFullAccess: boolean;
}
export interface CodexWorkerConfiguration {
  scope: string;
  settings: CodexWorkerSettings;
}
export interface CodexWorkerDiagnostic {
  available: boolean;
  version?: string;
  authenticated: boolean;
  method?: 'chatgpt' | 'api-key' | 'other';
  code?: 'CODEX_NOT_AVAILABLE' | 'CODEX_NOT_AUTHENTICATED' | 'CODEX_CHECK_FAILED';
}
