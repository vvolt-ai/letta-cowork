/**
 * Scheduler Service
 *
 * Fetches scheduled tasks from the vera-cowork-server backend, registers local
 * node-cron jobs, executes Letta agent sessions when a job fires, and posts run
 * logs back to the backend on completion.
 */

import cron from "node-cron";
import { updateWorkAdmission } from '../desktop-updates/work-admission.js';

import type {
  ScheduledTask,
  ScheduleRun,
  CreateScheduleRunDto,
  UpdateScheduleRunDto,
} from "../../api/endpoints/scheduler.js";

type OnRunSession = (agentId: string, conversationId: string | null, prompt: string, lettaConnectionId?: string) => Promise<{
  output: string | null;
  conversationId: string | null;
  error: string | null;
}>;

type ApiClient = {
  readonly authContextRevision?: number;
  scheduler: {
    listTasks: () => Promise<ScheduledTask[]>;
    getTask: (id: string) => Promise<ScheduledTask>;
    createRun: (id: string, dto: CreateScheduleRunDto) => Promise<ScheduleRun>;
    updateRun: (taskId: string, runId: string, dto: UpdateScheduleRunDto) => Promise<ScheduleRun>;
    runTaskNow: (id: string) => Promise<ScheduleRun>;
    toggleTask: (id: string) => Promise<ScheduledTask>;
  };
};

interface SchedulerJob {
  taskId: string;
  task: { stop(): void };
}

export type SchedulerRunResult = {
  taskId: string;
  status: "completed" | "failed";
  startedAt: string;
  completedAt: string;
  output: string | null;
  error: string | null;
  conversationId: string | null;
};

class SchedulerService {
  private jobs = new Map<string, SchedulerJob>();
  private apiClient: ApiClient | null = null;
  private onRunSession: OnRunSession | null = null;
  private syncInterval: ReturnType<typeof setInterval> | null = null;
  private syncRevision = 0;
  private activeTasks = new Set<string>();


  /**
   * Initialize the scheduler.
   * Called once at app startup after auth is confirmed.
   */
  async init(apiClient: ApiClient, onRunSession: OnRunSession) {
    this.apiClient = apiClient;
    this.onRunSession = onRunSession;

    await this.syncTasks();

    // Re-sync with backend every 5 minutes to pick up new/modified tasks
    this.syncInterval = setInterval(() => {
      this.syncTasks().catch((err) =>
        console.warn("[Scheduler] Failed to sync tasks:", err)
      );
    }, 5 * 60 * 1000);
  }

  /**
   * Fetch all enabled tasks from backend and (re)register cron jobs.
   */
  async syncTasks() {
    const client = this.apiClient;
    if (!client) return;
    const revision = ++this.syncRevision, authRevision = client.authContextRevision;
    const current = () => this.apiClient === client && client.authContextRevision === authRevision;

    let tasks: ScheduledTask[] = [];
    try {
      tasks = await client.scheduler.listTasks();
    } catch (err) {
      console.warn("[Scheduler] Failed to fetch tasks:", err);
      return;
    }
    if (!current() || revision !== this.syncRevision) return;

    const activeTasks = tasks.filter((t) => t.enabled && t.scheduleType !== 'inbound_webhook' && (t.executionTarget ?? "cowork") === "cowork");
    const activeIds = new Set(activeTasks.map((t) => t.id));

    // Remove stale jobs (deleted or disabled tasks)
    for (const [id, job] of this.jobs) {
      if (!activeIds.has(id)) {
        job.task.stop();
        this.jobs.delete(id);
        console.log(`[Scheduler] Removed job for task ${id}`);
      }
    }

    // Add/refresh jobs for active tasks
    for (const task of activeTasks) {
      const existing = this.jobs.get(task.id);
      if (existing) {
        // Already registered — stop and re-add to pick up cron expression changes
        existing.task.stop();
        this.jobs.delete(task.id);
      }
      this.registerJob(task, current);
    }

    console.log(`[Scheduler] Synced ${activeTasks.length} active task(s)`);
  }

  /**
   * Register a single cron job for a task.
   */
  private registerJob(task: ScheduledTask, current: () => boolean) {
    const expression = task.cronExpression;
    const client = this.apiClient;
    const fire = async () => {
      // If a launch fails, reconsider the same slot against fresh Vera state.
      // On a successful handoff this wait lasts until Cowork exits.
      let paused;
      while ((paused = updateWorkAdmission.resumePending)) await paused;
      if (!client || !current()) return;
      const releaseUpdateWork = updateWorkAdmission.begin();
      try {
        // A schedule may have been paused, moved to Vera, or edited in web
        // since the local timer was registered. Do not execute that stale slot.
        const latest = await client.scheduler.getTask(task.id);
        if (!current() || latest.id !== task.id || !latest.enabled || latest.executionTarget !== 'cowork' ||
          latest.scheduleType !== task.scheduleType || latest.cronExpression !== expression || latest.timezone !== task.timezone) return;
        if (latest.scheduleType === 'one_off' && latest.lastRunAt && Date.parse(latest.lastRunAt) >= Date.parse(expression)) return;
        await this.executeTask(latest, current);
      } catch { console.error('[Scheduler] Local execution was not confirmed.'); }
      finally { releaseUpdateWork(); }
    };
    if (task.scheduleType === 'one_off') {
      const due = Date.parse(expression);
      if (!Number.isFinite(due) || due <= Date.now() || (task.lastRunAt && Date.parse(task.lastRunAt) >= due)) return;
      let timer: ReturnType<typeof setTimeout>;
      const entry: SchedulerJob = { taskId: task.id, task: { stop: () => clearTimeout(timer) } };
      const arm = () => {
        timer = setTimeout(() => {
          if (this.jobs.get(task.id) !== entry || !current()) return;
          if (Date.now() < due) { arm(); return; }
          this.jobs.delete(task.id);
          void fire();
        }, Math.max(0, Math.min(due - Date.now(), 2_147_483_647)));
      };
      this.jobs.set(task.id, entry);
      arm();
      return;
    }
    if (!cron.validate(expression)) {
      console.warn(`[Scheduler] Invalid cron expression for task "${task.name}": ${expression}`);
      return;
    }

    const job = cron.schedule(
      expression,
      () => { void fire(); },
      {
        timezone: task.timezone,
      }
    );

    this.jobs.set(task.id, { taskId: task.id, task: job });
    console.log(`[Scheduler] Registered job "${task.name}" → ${expression} (${task.timezone})`);
  }

  /**
   * Execute a task: run the Letta session and post/patch the run log.
   *
   * Flow:
   *   1. POST a `running` run row → capture runId
   *   2. Invoke the agent
   *   3. PATCH the same runId with the final status + output + completedAt
   *
   * No run starts unless Vera confirms the original history entry. A lost
   * response must not cause an automatic second admission or another run row.
   */
  private async executeTask(task: ScheduledTask, isCurrent: () => boolean = () => true): Promise<SchedulerRunResult | null> {
    const client = this.apiClient, run = this.onRunSession;
    if (!client || !run || !isCurrent() || this.activeTasks.has(task.id)) return null;
    const releaseUpdateWork = updateWorkAdmission.begin();
    const revision = client.authContextRevision;
    const current = () => this.apiClient === client && client.authContextRevision === revision && isCurrent();
    this.activeTasks.add(task.id);
    try { return await this.executeOwnedTask(task, client, run, current); }
    finally { this.activeTasks.delete(task.id); releaseUpdateWork(); }
  }

  private async executeOwnedTask(task: ScheduledTask, client: ApiClient, run: OnRunSession, current: () => boolean): Promise<SchedulerRunResult | null> {

    const startedAt = new Date().toISOString();
    const { id: runId } = await client.scheduler.createRun(task.id, { startedAt, status: 'running' });
    if (!runId) throw Error('Vera did not confirm local run admission');
    if (!current()) return null;

    // Step 2: actually run the agent
    let output: string | null = null;
    let error: string | null = null;
    let resultConversationId: string | null = task.conversationId ?? null;
    let finalStatus: "completed" | "failed" = "completed";

    try {
      const result = await run(task.agentId, task.conversationId, task.prompt, task.lettaConnectionId ?? undefined);
      output = result.output;
      error = result.error;
      resultConversationId = result.conversationId ?? resultConversationId;
      if (result.error) finalStatus = "failed";
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
      finalStatus = "failed";
      console.error(`[Scheduler] Session error for task "${task.name}":`, err);
    }

    if (!current()) return null;
    const completedAt = new Date().toISOString();

    await client.scheduler.updateRun(task.id, runId, {
      completedAt,
      status: finalStatus,
      output: output ?? undefined,
      error: error ?? undefined,
      conversationId: resultConversationId ?? undefined,
    });

    console.log(`[Scheduler] Task "${task.name}" ${finalStatus}`);

    return {
      taskId: task.id,
      status: finalStatus,
      startedAt,
      completedAt,
      output,
      error,
      conversationId: resultConversationId ?? null,
    };
  }

  /**
   * Force refresh — call after creating/updating/deleting a task via UI.
   */
  async refresh() {
    await this.syncTasks();
  }

  /**
   * Manually trigger a task immediately.
   */
  async runTaskNow(taskId: string): Promise<SchedulerRunResult> {
    if (!this.apiClient) {
      throw new Error("Scheduler not initialized");
    }

    // Pull latest definition to avoid running stale cron expressions
    const tasks = await this.apiClient.scheduler.listTasks();
    const task = tasks.find((t) => t.id === taskId);
    if (!task) {
      throw new Error("Task not found");
    }

    if ((task.executionTarget ?? "cowork") === "server") {
      const run = await this.apiClient.scheduler.runTaskNow(task.id);
      return {
        taskId: task.id,
        status: run.status === "failed" ? "failed" : "completed",
        startedAt: run.startedAt,
        completedAt: run.completedAt ?? new Date().toISOString(),
        output: run.output,
        error: run.error,
        conversationId: run.conversationId,
      };
    }

    const result = await this.executeTask(task);
    if (!result) {
      throw new Error("Scheduler service not ready to execute");
    }
    return result;
  }

  async runLocalTaskNow(task: ScheduledTask, isCurrent: () => boolean): Promise<SchedulerRunResult> {
    if (!isCurrent() || task.scheduleType === 'inbound_webhook' || task.executionTarget !== 'cowork') throw Error('Local execution is not available for this schedule');
    const result = await this.executeTask(task, isCurrent);
    if (!result) throw Error('Scheduler service not ready to execute');
    return result;
  }

  /**
   * Shutdown — stop all jobs and intervals.
   */
  destroy() {
    this.syncRevision++;
    this.apiClient = null;
    this.onRunSession = null;
    for (const [, job] of this.jobs) {
      job.task.stop();
    }
    this.jobs.clear();
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
  }

  /**
   * Get the count of currently registered jobs.
   */
  get activeJobCount() {
    return this.jobs.size;
  }
}

export const schedulerService = new SchedulerService();
