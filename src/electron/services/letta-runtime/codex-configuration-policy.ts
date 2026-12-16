import { snapshotCodexWorker } from './native-codex-worker.cjs';
import type {
  CodexWorkerSettings,
  CodexWorkerConfiguration,
  CodexWorkerDiagnostic,
} from '../../../shared/codex-worker.js';

export interface CodexConfigurationOwner {
  scope: string;
  revision: number;
  principal: object;
}
interface Ports {
  owner(): CodexConfigurationOwner;
  read(scope: string): CodexWorkerSettings | undefined;
  write(scope: string, settings: CodexWorkerSettings): void;
  defaults(): CodexWorkerSettings;
  validate(settings: Readonly<CodexWorkerSettings>): Promise<void>;
  diagnose(settings: Readonly<CodexWorkerSettings>): Promise<CodexWorkerDiagnostic>;
  authorize(action: 'enable' | 'probe', settings: Readonly<CodexWorkerSettings>): Promise<boolean>;
}
/** Settings and diagnostics are tied to the same operator across async work. */
export class CodexConfigurationPolicy {
  constructor(private readonly ports: Ports) {}
  get(): CodexWorkerConfiguration {
    const owner = this.ports.owner();
    return {
      scope: owner.scope,
      settings: snapshotCodexWorker(this.ports.read(owner.scope) ?? this.ports.defaults()),
    };
  }
  private capture(expected: string): CodexConfigurationOwner {
    const owner = this.ports.owner();
    if (!expected || owner.scope !== expected) throw Error('CODEX_ACCOUNT_CHANGED');
    return owner;
  }
  private current(before: CodexConfigurationOwner): void {
    const after = this.ports.owner();
    if (
      before.scope !== after.scope ||
      before.revision !== after.revision ||
      before.principal !== after.principal
    )
      throw Error('CODEX_ACCOUNT_CHANGED');
  }
  async save(scope: string, input: unknown): Promise<CodexWorkerConfiguration> {
    const owner = this.capture(scope),
      settings = snapshotCodexWorker(input);
    if (settings.enabled) {
      const allowed = await this.ports.authorize('enable', settings);
      this.current(owner);
      if (!allowed) throw Error('CODEX_AUTHORIZATION_CANCELLED');
    }
    if (settings.enabled) await this.ports.validate(settings);
    this.current(owner);
    this.ports.write(scope, settings);
    return { scope, settings };
  }
  async probe(scope: string, input: unknown): Promise<CodexWorkerDiagnostic> {
    const owner = this.capture(scope),
      settings = snapshotCodexWorker(input);
    const allowed = await this.ports.authorize('probe', settings);
    this.current(owner);
    if (!allowed) throw Error('CODEX_AUTHORIZATION_CANCELLED');
    const result = await this.ports.diagnose(settings);
    this.current(owner);
    return result;
  }
}
