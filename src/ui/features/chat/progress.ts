import { toolDescription } from '../../utils/tool-description';

import type { AgentDisplayStatus, ToolExecution } from '../../store/useAppStore';

export type ProgressTool = Pick<ToolExecution, 'name' | 'description' | 'input' | 'status'> &
  Partial<Pick<ToolExecution, 'id' | 'startedAt' | 'finishedAt'>>;

/** Observed events only. Tool returns do not confirm background-job completion. */
export function progressSnapshot({
  status,
  tools,
  startedAt,
  activityAt,
  now,
  verifyingCompletion,
  stopState,
}: {
  status: AgentDisplayStatus;
  tools: ProgressTool[];
  startedAt?: number;
  activityAt?: number;
  now: number;
  verifyingCompletion?: boolean;
  stopState?: 'stopping' | 'unverified';
}) {
  const running = tools.filter((tool) => tool.status === 'running');
  const results = tools.filter((tool) => tool.status !== 'running');
  const recent = [...results]
    .reverse()
    .sort((a, b) => (b.finishedAt ?? b.startedAt ?? 0) - (a.finishedAt ?? a.startedAt ?? 0))
    .slice(0, 2);
  const timestamps = [
    activityAt,
    ...tools.flatMap((tool) => [tool.startedAt, tool.finishedAt]),
  ].filter(
    (at): at is number =>
      typeof at === 'number' && Number.isFinite(at) && at >= (startedAt ?? 0) && at <= now,
  );
  const lastAt = timestamps.length ? Math.max(...timestamps) : undefined;
  const quietSeconds = Math.max(0, Math.floor((now - (lastAt ?? startedAt ?? now)) / 1000));
  const quiet = quietSeconds >= 20;
  let title: string, detail: string | undefined;
  let featuredResult: ProgressTool | undefined;
  if (stopState === 'stopping') {
    title = 'Stopping — awaiting confirmation';
    detail = 'The request is not confirmed stopped yet.';
  } else if (status === 'waiting_approval') {
    title = 'Your approval is needed';
    detail = 'Review the request below to continue.';
  } else if (verifyingCompletion) {
    title = 'Verifying completion';
    detail = 'Checking that the run has actually finished.';
  } else if (status === 'completed') {
    title = 'Completed';
    detail = 'Response finished';
  } else if (running.length) {
    title =
      running.length === 1
        ? (running[0].description ?? actionLabel(running[0].name, running[0].input))
        : `${running.length} actions running`;
    detail =
      running.length === 1
        ? actionLabel(running[0].name)
        : 'Tool executions reported by the runtime';
    if (running.length === 1 && running[0].startedAt)
      detail += ` · active for ${formatElapsed(now - running[0].startedAt)}`;
  } else if (status === 'generating') {
    title = quiet ? 'Waiting for the rest of the reply' : 'Responding';
    detail = quiet
      ? 'The reply hasn’t finished. More text may still arrive.'
      : 'Writing the response below';
  } else if (quiet) {
    title = 'Taking a little longer';
    detail = lastAt
      ? 'The reply hasn’t arrived yet.'
      : 'Your message was received. We’re still waiting for the first reply.';
  } else if (recent.length) {
    featuredResult = recent[0];
    title = featuredResult.status === 'failed' ? 'An action failed' : 'Result received';
    detail = featuredResult.description ?? actionLabel(featuredResult.name, featuredResult.input);
  } else {
    title = 'Waiting for a reply';
    if (!lastAt) detail = 'Your message was received. The reply will appear here.';
  }
  return {
    title,
    detail,
    running,
    recent,
    featuredResult,
    lastAt,
    quiet,
    quietSeconds,
    returned: results.filter((tool) => tool.status === 'completed').length,
    failed: results.filter((tool) => tool.status === 'failed').length,
  };
}

export const STATUS_LABELS: Record<AgentDisplayStatus, string> = {
  idle: 'Ready',
  thinking: 'Thinking',
  running_tool: 'Running tools',
  waiting_approval: 'Waiting approval',
  generating: 'Responding',
  completed: 'Completed',
  error: 'Request failed',
};

export const isActiveStatus = (status: AgentDisplayStatus) =>
  ['thinking', 'running_tool', 'waiting_approval', 'generating'].includes(status);

export function actionLabel(name: string, input?: unknown): string {
  // Use explicit tool descriptions, never guess a summary from commands, URLs,
  // tokens, file bodies or arbitrary tool output.
  const description = toolDescription(input);
  if (description) return description;
  const labels: Record<string, string> = {
    exec_command: 'Running a command',
    Bash: 'Running a command',
    Read: 'Reading a file',
    Write: 'Writing a file',
    Edit: 'Editing a file',
    ApplyPatch: 'Updating files',
    web_search: 'Searching the web',
    fetch_webpage: 'Reading a webpage',
    UpdatePlan: 'Updating the plan',
    TaskStop: 'Stopping a background task',
    Agent: 'Delegating to an agent',
    Handoff: 'Delegating a task',
    Monitor: 'Watching for an update',
    Skill: 'Loading task instructions',
    CodeMode: 'Running a tool sequence',
    CodeModeWait: 'Checking a running tool sequence',
    SendAgentMessage: 'Following up with an agent',
    ListAgents: 'Checking delegated tasks',
    write_stdin: 'Interacting with a running process',
  };
  return labels[name] ?? name.replace(/[_-]+/g, ' ');
}

export function formatElapsed(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}
