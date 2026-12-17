// Generate an ApplyPatch input from a clean, committed cowork-web source tree.
// Usage: node scripts/sync-vera-workspace.mjs ../ai-platform [git-ref]
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const [repo = '../ai-platform', ref = 'HEAD'] = process.argv.slice(2);
const source = 'services/cowork-web/src/';
const destination = 'src/ui/features/vera-workspace/web/';
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trimEnd();
const revision = git('rev-parse', ref);
const names = git('ls-tree', '-r', '--name-only', revision, `${source}components/channels`, `${source}components/scheduler`)
  .split('\n').map(path => path.slice(source.length));
for (const name of ['types.ts', 'utils.ts', 'constants.ts', 'validation.ts', 'organization-access.ts', 'routes.ts', 'styles.css',
  ...['AgentConversationSelect.tsx', 'SearchableAgentSelect.tsx', 'ServerDataTable.tsx', 'FormValidationSummary.tsx',
    'PublicAccessPanel.tsx', 'public-access-fields.css', 'SearchableMultiSelect.tsx', 'SearchableMultiSelect.css'].map(name => `components/${name}`)]) names.push(name);

function replace(text, old, next) {
  if (!text.includes(old)) throw Error(`Upstream adaptation anchor changed: ${old.slice(0, 100)}`);
  return text.replace(old, next);
}

function adapt(name, text) {
  // All styles load into the feature's ShadowRoot, not the global renderer.
  text = text.replace(/^import\s+['"][^'"\n]+\.css['"];?\r?\n/gm, '');
  if (name === 'styles.css') return replace(text, ':root {', ':host {');
  if (name.endsWith('/ServerDataTable.tsx')) text = replace(text, '<div className="collectionTableScroller">', '<div className="collectionTableScroller" role="region" aria-label="Schedule table" tabIndex={0}>');
  if (name.endsWith('/ChannelSetupModal.tsx')) text = replace(text, 'function ProviderStep({ editingChannel, ', 'function ProviderStep({ ');
  if (name.endsWith('/WhatsAppConfig.tsx')) text = text.replace(/\nfunction normalizePhone\([^\n]*\{[\s\S]*?\n\}\n/, '\n');
  if (/\/(SearchableAgentSelect|SearchableMultiSelect|ScheduleInfo)\.tsx$/.test(name)) {
    text = text.replaceAll('event.target as Node', 'event.composedPath()[0] as Node');
    text = text.replace('event.target instanceof Node && menuRef.current?.contains(event.target)', 'event.composedPath()[0] instanceof Node && menuRef.current?.contains(event.composedPath()[0] as Node)');
  }
  if (name === 'components/scheduler/types.ts') return replace(text, "export type ScheduleExecutionTarget = 'server';", "export type ScheduleExecutionTarget = 'server' | 'cowork';\nexport const scheduleExecutionTarget = (scheduleType: ScheduleType, target?: ScheduleExecutionTarget): ScheduleExecutionTarget =>\n  scheduleType !== 'inbound_webhook' && target === 'cowork' ? 'cowork' : 'server';").replace('export type ScheduleForm = {', 'export type ScheduleForm = {\n  executionTarget: ScheduleExecutionTarget;');
  if (name.endsWith('/ScheduleModal.tsx')) {
    text = replace(text, "  processingMode:'direct',", "  processingMode:'direct',\n  executionTarget: 'server',");
    text = replace(text, "      processingMode:task.processingMode??'direct',", "      processingMode:task.processingMode??'direct',\n      executionTarget: task.executionTarget ?? 'server',");
    text = replace(text, 'useState(Date.now())', 'useState(() => Date.now())');
    text = replace(text, "          {form.scheduleType==='inbound_webhook'?<label>Processing mode", `          {form.scheduleType !== 'inbound_webhook' ? <label>Runs on<select value={form.executionTarget} onChange={event => set('executionTarget', event.target.value === 'cowork' ? 'cowork' : 'server')}><option value="server">Server</option><option value="cowork">This computer (Cowork)</option></select><span className="fieldHint">{form.executionTarget === 'cowork' ? 'Cowork must be open and signed into this workspace when the schedule runs.' : 'Runs even when Cowork is closed.'}</span></label> : null}
          {form.scheduleType==='inbound_webhook'?<label>Processing mode`);
  }
  if (name.endsWith('/SchedulesPage.tsx')) {
    text = `import { ScheduleActions, ScheduleTime } from '../../../ScheduleRow';\n${text}`;
    text = replace(text, 'buildCronExpression, conversationIdForSchedule,', 'buildCronExpression, conversationIdForSchedule, scheduleExecutionTarget,');
    text = replace(text, "executionTarget: 'server';", "executionTarget: 'server' | 'cowork';");
    text = replace(text, "executionTarget: 'server',", 'executionTarget: scheduleExecutionTarget(form.scheduleType, form.executionTarget),');
    text = replace(text, "render: () => 'Server'", "render: (task) => task.executionTarget === 'cowork' ? 'This computer (Cowork)' : 'Server'");
    text = replace(text, '<div className="panelTitleRow">\n        <div><p className="eyebrow">Automation</p><h3>Schedules</h3><p className="muted">Create server-side prompts triggered by a schedule or inbound webhook for selected Letta agents.</p></div>', '<div className="scheduleToolbar">\n        <h2>Schedules</h2>');
    text = text.replaceAll(/<button className=\{activeTab === '([^']+)'/g, "<button type=\"button\" aria-pressed={activeTab === '$1'} className={activeTab === '$1'");
    text = replace(text, "<code>{task.cronExpression}</code>", "task.scheduleType === 'one_off' ? <ScheduleTime value={task.cronExpression} /> : <code>{task.cronExpression}</code>");
    text = replace(text, "task.nextRunAt ? new Date(task.nextRunAt).toLocaleString() : '—'", '<ScheduleTime value={task.nextRunAt} />');
    text = replace(text, "task.lastRunAt ? new Date(task.lastRunAt).toLocaleString() : '—'", '<ScheduleTime value={task.lastRunAt} />');
    const actions = text.match(/\{ key: 'actions', header: 'Actions', render: \(task\) => <div className="buttonRow">[^\n]+/);
    if (!actions) throw Error('Schedule actions anchor changed');
    text = replace(text, actions[0], `{ key: 'actions', header: 'Actions', render: (task) => <ScheduleActions task={task} isRunning={runningId === task.id} onRuns={() => openRuns(task)} onRun={() => void runNow(task)} onEdit={() => setModalTask(task)} onToggle={() => void toggleTask(task)} onDelete={() => void deleteTask(task)} /> },`);
    text = replace(text, '    setLoading(true);\n    setError(null);', '    const request = ++loadRevision.current;\n    setLoading(true);\n    setError(null);');
    text = replace(text, 'useEffect, useState', 'useEffect, useRef, useState');
    text = replace(text, '  const loadTasks =', '  const loadRevision = useRef(0);\n  const loadTasks =');
    text = replace(text, '      setTasks(result.items);', '      if (request !== loadRevision.current) return;\n      setTasks(result.items);');
    text = replace(text, "      setError(err instanceof Error ? err.message : 'Failed to load schedules');", "      if (request === loadRevision.current) setError(err instanceof Error ? err.message : 'Failed to load schedules');");
    text = replace(text, '      setLoading(false);', '      if (request === loadRevision.current) setLoading(false);');
    text = replace(text, '  }, [activeTab, query]);', '  }, [activeTab, api, query]);');
    text = replace(text, '  useEffect(() => { void loadTasks(); }, [loadTasks]);', `  const refreshCurrentPage = useRef(loadTasks);
  useEffect(() => {
    refreshCurrentPage.current = loadTasks;
    void loadTasks();
    return () => { loadRevision.current += 1; };
  }, [loadTasks]);`);
    text = text.replaceAll('await loadTasks();', 'await refreshCurrentPage.current();');
    text = replace(text, `    await api<ScheduledTask>(\`/schedules/\${task.id}/toggle\`, { method: 'PATCH' });
    await refreshCurrentPage.current();`, `    try {
      await api<ScheduledTask>(\`/schedules/\${task.id}/toggle\`, { method: 'PATCH' });
      await refreshCurrentPage.current();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not update the schedule.'); }`);
    text = replace(text, `    await api<void>(\`/schedules/\${task.id}\`, { method: 'DELETE' });
    setTasks((previous) => previous.filter((candidate) => candidate.id !== task.id));`, `    try {
      await api<void>(\`/schedules/\${task.id}\`, { method: 'DELETE' });
      await refreshCurrentPage.current();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not delete the schedule.'); }`);
  }
  if (name.includes('/components/')) throw Error('Unexpected source layout');
  const apiImport = /import\s*\{([^}]+)\}\s*from\s*(['"])([^'"]*\/api)\2;?/;
  const apiMatch = text.match(apiImport);
  if (apiMatch && /\bapi\b/.test(apiMatch[1])) {
    const hooks = /\btoken\b/.test(apiMatch[1]) ? 'const { api, token } = useWorkspaceApi();' : 'const { api } = useWorkspaceApi();';
    text = text.replace(apiImport, `import { useWorkspaceApi${/\bApiError\b/.test(apiMatch[1]) ? ', ApiError' : ''} } from '${apiMatch[3]}';`);
    const entries = {
      'AgentConversationSelect.tsx': 'AgentConversationSelect', 'SearchableAgentSelect.tsx': 'SearchableAgentSelect',
      'ChannelSetupModal.tsx': 'ProviderStep', 'ChannelSharingModal.tsx': 'ChannelSharingModal',
      'ScheduleModal.tsx': 'ScheduleModal', 'SchedulesPage.tsx': 'SchedulesPage', 'useRunHistory.ts': 'useRunHistory',
      'FlowDecision.tsx': 'FlowDecision', 'JevDecisionContextEditor.tsx': 'JevDecisionContextEditor',
      'JevFlowEditor.tsx': 'JevFlowEditor',
    };
    const file = name.split('/').at(-1);
    if (file === 'PublicAccessPanel.tsx') {
      const match = text.match(/(function PublicAccessFields\b[\s\S]*?\)\s*\{)/);
      if (!match) throw Error('Public access adapter anchor changed');
      text = replace(text, match[0], `${match[0]}\n  ${hooks}`);
    } else {
      const functionName = entries[file];
      if (!functionName) throw Error(`Missing API adapter for ${name}`);
      const match = text.match(new RegExp(`(function ${functionName}\\b[\\s\\S]*?\\)\\s*\\{)`));
      if (!match) throw Error(`Missing component anchor for ${name}`);
      text = replace(text, match[0], `${match[0]}\n  ${hooks}`);
    }
  }
  if (/createPortal\(/.test(text)) {
    const apiPath = name.split('/').length === 2 ? '../api' : '../../api';
    if (apiMatch) text = text.replace('import { useWorkspaceApi', 'import { useWorkspacePortal, useWorkspaceApi');
    else text = text.replace(/import \{ createPortal \} from 'react-dom';?/, `import { useWorkspacePortal } from '${apiPath}';\nimport { createPortal } from 'react-dom';`);
    const component = text.match(/(export function (?:ScheduleModal|ChannelSetupModal|ScheduleInfo|SearchableMultiSelect)\b[\s\S]*?\)\s*\{)/);
    if (component) text = replace(text, component[0], `${component[0]}\n  const portal = useWorkspacePortal();`);
    else {
      const drawer = text.match(/(function [A-Za-z]+\b[^\n]*\)\s*\{)/);
      if (!drawer) throw Error(`Missing portal anchor for ${name}`);
      text = replace(text, drawer[0], `${drawer[0]}\n  const portal = useWorkspacePortal();`);
    }
    text = text.replace(/document\.body(?=\s*,?\s*\))/gm, 'portal');
  }
  if (name.endsWith('/ChannelSetupModal.tsx')) {
    text = replace(text, "import { extractAgentList } from '../../utils';\nimport { readJsonArrayText", "import { extractAgentList, readJsonArrayText");
  }
  return text;
}

const files = new Map(names.map(name => [name, adapt(name, git('show', `${revision}:${source}${name}`))]));
files.set('UPSTREAM.txt', `Verivolt Vera cowork-web source snapshot\nCommit: ${revision}\nSource: ${source}\nRegenerate via scripts/sync-vera-workspace.mjs.`);
console.log('*** Begin Patch');
for (const [name, content] of files) {
  const file = destination + name;
  const old = existsSync(file) ? readFileSync(file, 'utf8').trimEnd() : undefined;
  if (old === content) continue;
  if (old !== undefined) console.log(`*** Update File: ${file}\n@@\n${old.split('\n').map(line => '-' + line).join('\n')}`);
  else console.log(`*** Add File: ${file}`);
  console.log(content.split('\n').map(line => '+' + line).join('\n'));
}
console.log('*** End Patch');
