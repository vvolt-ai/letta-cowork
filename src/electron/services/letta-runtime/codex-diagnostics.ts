import { access, stat, mkdtemp, chmod, rm } from 'node:fs/promises';
import { constants } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { codexWorkerEnvironment } from './native-codex-worker.cjs';
import type { CodexWorkerSettings, CodexWorkerDiagnostic } from '../../../shared/codex-worker.js';

export async function validateCodexPaths(settings: Readonly<CodexWorkerSettings>): Promise<void> {
  if (!settings.executablePath || !settings.codexHome) throw Error('CODEX_CONFIGURATION_INVALID');
  if (
    !(await stat(settings.executablePath)).isFile() ||
    !(await stat(settings.codexHome)).isDirectory() ||
    (settings.voltaHome && !(await stat(settings.voltaHome)).isDirectory())
  )
    throw Error('CODEX_PATH_UNAVAILABLE');
  await access(
    settings.executablePath,
    process.platform === 'win32' ? constants.F_OK : constants.X_OK,
  );
  if (
    typeof process.getuid === 'function' &&
    (await stat(settings.codexHome)).uid !== process.getuid()
  )
    throw Error('CODEX_PROFILE_OWNER_MISMATCH');
}
/** Fixed non-model diagnostics. Captures bounded stdout/stderr privately because
 * Codex reports login status on stderr. Never return the raw text to callers. */
async function probe(
  executable: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): Promise<{ ok: boolean; text: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, [...args], {
      env,
      shell: false,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '',
      failed = false;
    const stop = () => {
      if (failed) return;
      failed = true;
      try {
        if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL');
        else if (child.pid) {
          const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
            windowsHide: true,
            stdio: 'ignore',
          });
          killer.once('error', () => reject(Error('CODEX_CHECK_FAILED')));
        }
      } catch {
        /* Only this owned diagnostic process is targeted. */
      }
      reject(Error('CODEX_CHECK_FAILED'));
    };
    const timer = setTimeout(stop, 10000);
    const capture = (chunk: Buffer) => {
      output += String(chunk);
      if (Buffer.byteLength(output) > 32768) stop();
    };
    child.stdout.on('data', capture);
    child.stderr.on('data', capture);
    child.once('error', () => {
      clearTimeout(timer);
      reject(Error('CODEX_CHECK_FAILED'));
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      if (failed) reject(Error('CODEX_CHECK_FAILED'));
      else resolve({ ok: code === 0, text: output });
    });
  });
}
export async function diagnoseCodex(
  settings: Readonly<CodexWorkerSettings>,
  parent: NodeJS.ProcessEnv = process.env,
): Promise<CodexWorkerDiagnostic> {
  const home = await mkdtemp(join(tmpdir(), 'cowork-codex-check-'));
  await chmod(home, 0o700);
  try {
    await validateCodexPaths(settings);
    const env = codexWorkerEnvironment(settings, { ...parent, HOME: home, USERPROFILE: home });
    const versionResult = await probe(settings.executablePath, ['--version'], env);
    if (!versionResult.ok) throw Error('CODEX_CHECK_FAILED');
    const versionText = versionResult.text;
    const version = /^codex-cli ([0-9]+\.[0-9]+\.[0-9]+(?:[-+][a-zA-Z0-9.-]+)?)\s*$/m.exec(
      versionText,
    )?.[1];
    if (!version) throw Error('CODEX_CHECK_FAILED');
    let auth = '',
      authOk = false;
    try {
      const result = await probe(settings.executablePath, ['login', 'status'], env);
      auth = result.text;
      authOk = result.ok;
    } catch {
      /* Normalized below. */
    }
    const authenticated = authOk && /logged in/i.test(auth) && !/not logged in/i.test(auth);
    return {
      available: true,
      version,
      authenticated,
      ...(authenticated
        ? {
            method: /chatgpt/i.test(auth)
              ? ('chatgpt' as const)
              : /api.?key/i.test(auth)
                ? ('api-key' as const)
                : ('other' as const),
          }
        : {
            code: /not logged in/i.test(auth)
              ? ('CODEX_NOT_AUTHENTICATED' as const)
              : ('CODEX_CHECK_FAILED' as const),
          }),
    };
  } catch {
    return { available: false, authenticated: false, code: 'CODEX_CHECK_FAILED' };
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}
