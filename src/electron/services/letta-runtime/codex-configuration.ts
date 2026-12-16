import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { getVeraCoworkApiClient } from '../../api/index.js';
import { getScopedCodexWorker, setScopedCodexWorker } from '../settings/index.js';
import { diagnoseCodex, validateCodexPaths } from './codex-diagnostics.js';
import { CodexConfigurationPolicy } from './codex-configuration-policy.js';
import { dialog } from 'electron';
import type {
  CodexWorkerConfiguration,
  CodexWorkerSettings,
  CodexWorkerDiagnostic,
} from '../../../shared/codex-worker.js';

export function codexConfigurationScope(): string {
  const api = getVeraCoworkApiClient();
  const user = api.currentUser;
  if (!api.isAuthenticated() || !user?.id) throw Error('CODEX_ACCOUNT_REQUIRED');
  return createHash('sha256')
    .update(
      JSON.stringify([
        api.apiBaseUrl,
        user.id,
        user.currentOrganization?.organizationId ?? user.organizationId ?? '',
      ]),
    )
    .digest('hex');
}
export function defaultCodexWorker(home = userInfo().homedir): CodexWorkerSettings {
  const voltaHome = join(home, '.volta');
  const candidates =
    process.platform === 'win32'
      ? [join(voltaHome, 'bin', 'codex.exe')]
      : [join(voltaHome, 'bin', 'codex'), '/opt/homebrew/bin/codex', '/usr/local/bin/codex'];
  return {
    enabled: false,
    executablePath: candidates.find((path) => existsSync(path)) ?? '',
    codexHome: join(home, '.codex'),
    voltaHome: existsSync(voltaHome) ? voltaHome : '',
    acknowledgeFullAccess: false,
  };
}
export function getCodexConfiguration(): CodexWorkerConfiguration {
  return configurationPolicy.get();
}
export function currentCodexWorker(): Readonly<CodexWorkerSettings> | undefined {
  // A signed-out/local-only runtime gets no implicit desktop-account access.
  try {
    return getCodexConfiguration().settings;
  } catch {
    return undefined;
  }
}
export async function saveCodexConfiguration(
  scope: string,
  input: unknown,
): Promise<CodexWorkerConfiguration> {
  return configurationPolicy.save(scope, input);
}

export async function probeCodexConfiguration(
  scope: string,
  input: unknown,
): Promise<CodexWorkerDiagnostic> {
  return configurationPolicy.probe(scope, input);
}
const configurationPolicy = new CodexConfigurationPolicy({
  owner: () => {
    const api = getVeraCoworkApiClient();
    return {
      scope: codexConfigurationScope(),
      revision: api.authContextRevision ?? 0,
      principal: api,
    };
  },
  read: getScopedCodexWorker,
  write: setScopedCodexWorker,
  defaults: defaultCodexWorker,
  validate: validateCodexPaths,
  diagnose: diagnoseCodex,
  authorize: async (action, settings) => {
    const result = await dialog.showMessageBox({
      type: 'warning',
      title: 'Authorize local Codex access',
      message:
        action === 'enable'
          ? 'Enable full-access Codex workers for this Cowork account?'
          : 'Run local Codex version/login checks?',
      detail:
        `Executable: ${settings.executablePath}\nCodex profile: ${settings.codexHome}\nVolta home: ${settings.voltaHome || '(not configured)'}\n\n` +
        (action === 'enable'
          ? 'Codex can access the selected profile/history and run commands without per-command Cowork approvals. Existing sessions are not revoked by later changes.'
          : 'This executes only version/login-status commands, with access to the selected Codex profile. No model task is started.'),
      buttons: [action === 'enable' ? 'Enable Codex' : 'Run checks', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    return result.response === 0;
  },
});
