import { toolDescription } from '../../utils/tool-description';

import type { AgentDisplayStatus } from '../../store/useAppStore';

export const STATUS_LABELS: Record<AgentDisplayStatus, string> = {
  idle: 'Ready',
  thinking: 'Thinking',
  running_tool: 'Running tools',
  waiting_approval: 'Waiting approval',
  generating: 'Responding',
  completed: 'Completed',
  error: 'Needs attention',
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
  };
  return labels[name] ?? name.replace(/[_-]+/g, ' ');
}

export function formatElapsed(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}
