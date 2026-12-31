const heading = '\n\nDesktop capabilities (discovery hints only):';
const footer =
  'This is a summary, not a full inventory. Use DesktopListTools with a focused query for exact names and schemas, or page with nextOffset to browse. Approvals still apply.';

const groups = [
  [
    'Inspect projects and code',
    ['ProjectContext', 'CodeSearch', 'CodeFileOutline', 'CodeGetDefinition'],
  ],
  ['Edit code', ['CodeApplyPatch', 'CodeEdit', 'Edit', 'ApplyPatch']],
  ['Find tests', ['TestFindRelated']],
  ['Run tests', ['TestRunByName', 'TestRunRelated']],
  ['Review Git changes', ['GitDiffSummary', 'GitChangedByAgent', 'Git']],
  ['Inspect logs and traces', ['LogSearch', 'LogTail', 'RunTimeline', 'ToolTraceSearch']],
  ['Look up memory', ['AgentMemory', 'ProjectMemorySearch', 'ProjectMemoryRead']],
  ['Load skills', ['Skill']],
  ['Ask for input', ['AskUserQuestion']],
  ['Set reminders', ['Wake']],
  ['Inspect a shared browser tab', ['ChatBrowserInspect']],
  ['Use the desktop browser', ['BrowserSnapshot', 'BrowserNavigate']],
  ['Upload files', ['FileManagerUpload']],
] as const;

/** Summarize supported tasks, not tool names or permissions. Only fixed copy
 * gated by the turn's admitted catalog is sent to the model. */
export function desktopCapabilityHints(names: ReadonlySet<string>): string {
  const tasks = groups.flatMap(([task, tools]): string[] =>
    tools.some((name) => names.has(name)) ? [task] : [],
  );
  if (names.has('LocalMcpListTools') && names.has('LocalMcpCallTool'))
    tasks.push('Discover and use enabled local MCP servers');
  return tasks.length ? `${heading}\n${tasks.join('; ')}.\n${footer}` : '';
}

export function withoutDesktopCapabilityHints(description: string): string {
  return description.split(heading, 1)[0];
}
