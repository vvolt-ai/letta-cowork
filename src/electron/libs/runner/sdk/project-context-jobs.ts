import { randomUUID } from 'node:crypto';

import type { ProjectContextJobUpdate } from '../../../../shared/project-context-job.js';
import { updateWorkAdmission } from '../../../services/desktop-updates/work-admission.js';

export type ProjectContextJobAction = 'generate' | 'status' | 'cancel';
type Job = {
  owner: string;
  controller: AbortController;
  update: ProjectContextJobUpdate;
  pending: boolean;
};

const MAX_RUNNING = 3;
const MAX_RECEIPTS = 32;
const MAX_SUMMARY = 6_000;
const DEADLINE_MS = 120_000;

export class ProjectContextRunError extends Error {
  constructor(readonly code: string, readonly sdkCode?: string) {
    super(code);
  }
}

const sdkFailureCodes = new Set([
  'approval_conflict', 'approval_conflict_terminal', 'protocol_error', 'error',
  'llm_api_error', 'max_steps', 'interrupted', 'stream_closed', 'structured_output_error',
]);

const failures: Readonly<Record<string, string>> = Object.freeze({
  PROJECT_CONTEXT_OUTSIDE_WORKSPACE: 'The project is outside this chat’s repository.',
  PROJECT_CONTEXT_CHILD_START_FAILED: 'Could not start the background SDK run.',
  PROJECT_CONTEXT_CHILD_STREAM_FAILED: 'The background SDK stream ended unexpectedly.',
  PROJECT_CONTEXT_CHILD_MODEL_FAILED: 'The background SDK reported an unsuccessful model turn.',
  PROJECT_CONTEXT_CHILD_RESULT_UNVERIFIED: 'The background SDK result could not be verified.',
  PROJECT_CONTEXT_EMPTY_SUMMARY: 'The worker finished without returning summary text.',
});

export class ProjectContextJobs {
  private jobs = new Map<string, Job>();

  request(input: {
    action: ProjectContextJobAction;
    owner: string;
    id?: string;
    assertCurrent(): void;
    emit?(update: ProjectContextJobUpdate): void;
    run(signal: AbortSignal, setProjectRoot: (root: string) => void): Promise<string>;
  }): ProjectContextJobUpdate {
    input.assertCurrent();
    if (input.action !== 'generate') {
      const job = input.id && this.jobs.get(input.id);
      if (!job || job.owner !== input.owner) throw Error('PROJECT_CONTEXT_JOB_NOT_FOUND');
      if (input.action === 'cancel' && job.pending) job.controller.abort();
      // Cancelling is a request. Do not mark it cancelled before the SDK settles.
      return { ...job.update };
    }
    if (input.id) throw Error('PROJECT_CONTEXT_UNEXPECTED_JOB_ID');
    const active = [...this.jobs.values()].filter(job => job.pending);
    if (active.some(job => job.owner === input.owner)) throw Error('PROJECT_CONTEXT_JOB_ALREADY_RUNNING');
    if (active.length >= MAX_RUNNING) throw Error('PROJECT_CONTEXT_JOB_CAPACITY');
    const release = updateWorkAdmission.begin();
    const id = randomUUID();
    const controller = new AbortController();
    const job: Job = { owner: input.owner, controller, update: { id, state: 'queued' }, pending: true };
    this.jobs.set(id, job);
    while (this.jobs.size > MAX_RECEIPTS) {
      const oldest = [...this.jobs].find(([, item]) => !item.pending);
      if (!oldest) break;
      this.jobs.delete(oldest[0]);
    }
    const publish = (change: Partial<ProjectContextJobUpdate>) => {
      job.update = { ...job.update, ...change };
      try {
        input.assertCurrent();
        input.emit?.({ ...job.update });
      } catch { /* A stale scope receives no update. */ }
    };
    publish({});
    setImmediate(() => {
      const timer = setTimeout(() => controller.abort(), DEADLINE_MS);
      void (async () => {
        try {
          input.assertCurrent();
          controller.signal.throwIfAborted();
          publish({ state: 'running' });
          const summary = await input.run(controller.signal, root => publish({ projectRoot: root }));
          input.assertCurrent();
          controller.signal.throwIfAborted();
          if (!summary.trim()) throw new ProjectContextRunError('PROJECT_CONTEXT_EMPTY_SUMMARY');
          publish({ state: 'completed', summary: summary.slice(0, MAX_SUMMARY) });
        } catch (error) {
          if (error instanceof Error && error.message === 'PROJECT_CONTEXT_STOP_UNVERIFIED') {
            publish({ state: 'failed', error: 'Could not verify that the background run stopped.' });
          } else if (controller.signal.aborted) {
            publish({ state: 'cancelled' });
          } else {
            const failure = error instanceof ProjectContextRunError && Object.hasOwn(failures, error.code)
              ? error.code : 'PROJECT_CONTEXT_GENERATION_FAILED';
            const sdkCode = error instanceof ProjectContextRunError && error.sdkCode && sdkFailureCodes.has(error.sdkCode)
              ? error.sdkCode : undefined;
            // Do not emit exception text, prompts, paths, or provider payloads.
            console.warn('[project-context-job]', JSON.stringify({ id, failure, sdkCode }));
            publish({ state: 'failed', error: `${failures[failure] ?? 'Could not generate a project overview in the selected scope.'} (${failure}${sdkCode ? `: ${sdkCode}` : ''})` });
          }
        } finally {
          clearTimeout(timer);
          job.pending = false;
          release();
        }
      })();
    });
    return { ...job.update };
  }
}

export const projectContextJobs = new ProjectContextJobs();
