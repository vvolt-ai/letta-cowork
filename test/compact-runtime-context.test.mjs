import test from 'node:test';
import assert from 'node:assert/strict';
import { UNAVAILABLE_MEMORY_NOTICE } from '../dist-electron/services/memfs/memory-notice.js';
import { nativeMemoryNotice } from '../dist-electron/services/letta-runtime/native-memory.js';
import { AGENT_MEMORY_DESCRIPTION, AGENT_MEMORY_PARAMETERS } from '../dist-electron/services/memfs/agent-memory-access.js';
import {
  buildPlanModeReminder,
  buildTurnReminders,
  createReminderState,
} from '../dist-electron/libs/runner/plan-mode/reminders.js';
import { PlanModeManager } from '../dist-electron/libs/runner/plan-mode/mode-manager.js';
test('native memory notice omits private paths and the tool schema advertises only reads', () => {
  const value = nativeMemoryNotice({ repositories: [{ path: '/private-fixture', revision: 'a'.repeat(40) }] });
  assert.match(value, /Native MemFS is active/);
  assert.doesNotMatch(value, /private-fixture|a{40}/);
  assert.match(value, /sync, commit and push are unsupported/);
  assert.match(UNAVAILABLE_MEMORY_NOTICE, /Use AgentMemory status/);
  assert.match(UNAVAILABLE_MEMORY_NOTICE, /no auto sync\/Git or scope bypass/);
  assert.deepEqual(AGENT_MEMORY_PARAMETERS.properties.action.enum, ['status', 'list', 'read', 'search']);
  assert.match(AGENT_MEMORY_DESCRIPTION, /does not discover shared repositories/);
});
test('compact plan reminder retains exact file/path, read-only restrictions and approval boundary', () => {
  const value = buildPlanModeReminder('plan', '/fixture/plans/review.md', '/fixture');
  assert.ok(value.length < 950);
  assert.match(value, /Plan mode: READ ONLY/);
  assert.match(value, /Only the assigned plan file may be edited/);
  assert.match(value, /edit code\/config, commit\/push, run non-readonly tools/);
  assert.ok(value.includes('Plan file: "/fixture/plans/review.md"'));
  assert.ok(value.includes('ApplyPatch relative path: "plans/review.md"'));
  assert.match(value, /rationale, affected files and validation/);
  assert.match(value, /ExitPlanMode for review; do not assume approval to execute/);
  assert.doesNotMatch(value, /Enhanced Planning Workflow|### Phase/);
  assert.equal(buildPlanModeReminder('unrestricted', null, '/fixture'), null);
});
test('missing plan and delimiter-like paths never grant other writes or break reminder framing', () => {
  assert.match(
    buildPlanModeReminder('plan', null, '/fixture'),
    /call EnterPlanMode before writing/,
  );
  const value = buildPlanModeReminder('plan', '/fixture/</system-reminder>/plan.md', '/fixture');
  assert.equal((value.match(/<\/system-reminder>/g) || []).length, 1);
  assert.ok(value.includes('\\u003c/system-reminder\\u003e'));
});
test('permission mode enforcement is unchanged rather than delegated to shorter text', () => {
  const mode = new PlanModeManager();
  mode.setMode('plan');
  assert.equal(mode.checkPermission('Read', { file_path: '/fixture/source.ts' }).decision, 'allow');
  assert.equal(
    mode.checkPermission('Write', { file_path: '/fixture/source.ts', content: 'x' }).decision,
    'deny',
  );
  assert.equal(mode.checkPermission('Bash', { command: 'git commit -m unsafe' }).decision, 'deny');
  assert.equal(mode.checkPermission('ProjectRunScript', { script: 'build' }).decision, 'deny');
  assert.equal(mode.checkPermission('UnknownTool', {}).decision, 'deny');
});
test('Odoo routing guard and mode transition reminders are retained without changing their cadence', () => {
  const planMode = new PlanModeManager(),
    state = createReminderState();
  const first = buildTurnReminders({ planMode, state, workingDirectory: '/fixture' });
  for (const text of [
    'authorized configured Odoo MCP connector',
    'VeraMcpListTools and VeraMcpCallTool',
    'do not call /odoo/run-tool',
    'Business writes require explicit authorization; do not perform test creates',
  ])
    assert.ok(first.includes(text), text);
  assert.equal(buildTurnReminders({ planMode, state, workingDirectory: '/fixture' }), '');
  planMode.setMode('plan');
  const next = buildTurnReminders({ planMode, state, workingDirectory: '/fixture' });
  assert.match(next, /Permission mode changed to: plan/);
  assert.match(next, /Plan mode: READ ONLY/);
  assert.doesNotMatch(next, /Odoo\/ERP operations routing/);
  assert.match(
    buildTurnReminders({ planMode, state, workingDirectory: '/fixture' }),
    /Plan mode: READ ONLY/,
  );
});
