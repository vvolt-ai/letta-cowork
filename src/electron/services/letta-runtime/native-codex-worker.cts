import { isAbsolute } from 'node:path';
import { bindWorkerProgressPipe } from './native-worker-progress.cjs';
import type { CodexWorkerSettings } from '../../../shared/codex-worker.js';

const fields = ['enabled', 'executablePath', 'codexHome', 'voltaHome', 'acknowledgeFullAccess'];
export function snapshotCodexWorker(input: unknown): Readonly<CodexWorkerSettings> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw Error('CODEX_CONFIGURATION_INVALID');
  const value = input as Record<string, unknown>;
  if (
    Object.keys(value).some((key) => !fields.includes(key)) ||
    typeof value.enabled !== 'boolean' ||
    typeof value.acknowledgeFullAccess !== 'boolean'
  )
    throw Error('CODEX_CONFIGURATION_INVALID');
  for (const key of ['executablePath', 'codexHome', 'voltaHome']) {
    const path = value[key];
    if (
      typeof path !== 'string' ||
      path.length > 4096 ||
      /[\0\r\n]/.test(path) ||
      (path !== '' && !isAbsolute(path))
    )
      throw Error('CODEX_CONFIGURATION_INVALID');
  }
  if (value.enabled && (!value.executablePath || !value.codexHome || !value.acknowledgeFullAccess))
    throw Error('CODEX_CONFIGURATION_ACKNOWLEDGMENT_REQUIRED');
  if (/\.(?:cmd|bat)$/i.test(String(value.executablePath)))
    throw Error('CODEX_NATIVE_EXECUTABLE_REQUIRED');
  return Object.freeze({
    enabled: value.enabled,
    executablePath: value.executablePath as string,
    codexHome: value.codexHome as string,
    voltaHome: value.voltaHome as string,
    acknowledgeFullAccess: value.acknowledgeFullAccess,
  });
}

/** Codex child only: preserve isolated HOME, not the parent harness/agent secrets. */
export function codexWorkerEnvironment(
  settings: Readonly<CodexWorkerSettings>,
  parent: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  if (!settings.executablePath || !settings.codexHome) throw Error('CODEX_CONFIGURATION_INVALID');
  const env: NodeJS.ProcessEnv = {};
  for (const key of [
    'HOME',
    'USERPROFILE',
    'SystemRoot',
    'WINDIR',
    'TMPDIR',
    'TMP',
    'TEMP',
    'LANG',
    'LC_ALL',
    'SSL_CERT_FILE',
    'SSL_CERT_DIR',
    'NODE_EXTRA_CA_CERTS',
  ]) {
    if (parent[key]) env[key] = parent[key];
  }
  if (parent.PATH ?? parent.Path) env.PATH = parent.PATH ?? parent.Path;
  env.CODEX_HOME = settings.codexHome;
  if (settings.voltaHome) env.VOLTA_HOME = settings.voltaHome;
  return env;
}

/** Loaded once, before accepting model input. Configuration is not re-read from
 * a project, mutable child environment or agent-managed secrets. */
export function bindCodexWorker(raw: string, ownerEnv: NodeJS.ProcessEnv = process.env) {
  const settings = snapshotCodexWorker(JSON.parse(raw));
  const home = ownerEnv.HOME ?? ownerEnv.USERPROFILE;
  const userProfile = ownerEnv.USERPROFILE ?? home;
  if (!home || !isAbsolute(home) || !userProfile || !isAbsolute(userProfile))
    throw Error('CODEX_RUNTIME_HOME_REQUIRED');
  const progress = bindWorkerProgressPipe(ownerEnv.COWORK_RUNTIME_WORKER_PROGRESS_FD);
  delete ownerEnv.COWORK_RUNTIME_WORKER_PROGRESS_FD;
  const launch = (env: NodeJS.ProcessEnv): { command: string; env: NodeJS.ProcessEnv } => {
    if (!settings.enabled) throw Error('CODEX_WORKER_DISABLED');
    return {
      command: settings.executablePath,
      env: codexWorkerEnvironment(settings, { ...env, HOME: home, USERPROFILE: userProfile }),
    };
  };
  return Object.freeze(Object.assign(launch, { progress }));
}
