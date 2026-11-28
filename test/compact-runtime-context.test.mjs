import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatMemoryNotice,
  UNAVAILABLE_MEMORY_NOTICE,
} from '../dist-electron/services/memfs/memory-notice.js';
import { createScopedMemory } from '../dist-electron/services/memfs/scoped-memory.js';
import { AGENT_MEMORY_DESCRIPTION } from '../dist-electron/services/memfs/agent-memory-access.js';
import {
  buildPlanModeReminder,
  buildTurnReminders,
  createReminderState,
} from '../dist-electron/libs/runner/plan-mode/reminders.js';
import { PlanModeManager } from '../dist-electron/libs/runner/plan-mode/mode-manager.js';
const agentId = 'agent-11111111-1111-1111-1111-111111111111';
const snapshot = (state = 'unavailable', count = 0) => ({
  agentId,
  state,
  memoryDir: '/private-fixture/primary-memory',
  sharedDiscovery: 'verified',
  sampledAt: '2026-11-28T00:00:00Z',
  repositories: Array.from({ length: count }, (_, i) => ({
    name: 'private-repo-' + i,
    isPrimary: i === 0,
    path: '/private-fixture/repository-' + i,
    readOnly: i > 0,
    state,
    revision: 'a'.repeat(40),
  })),
});

for (const state of [
  'ready',
  'cached',
  'syncing',
  'blocked_dirty',
  'diverged',
  'conflict',
  'unavailable',
  'error',
]) {
  test(
    'compact memory notice preserves state and safety without repository/path dumps: ' + state,
    () => {
      const value = formatMemoryNotice(snapshot(state, 20));
      assert.ok(value.includes('Local memory: ' + state));
      assert.ok(value.includes('repositories: 20'));
      assert.ok(value.length < 650);
      assert.doesNotMatch(value, /private-fixture|private-repo|a{40}|MEMORY_DIR:/);
      assert.match(value, /No auto-refresh or Git actions/);
      assert.match(value, /sync explicitly before local reads/);
      assert.match(value, /not proof of fresh or compiled context/);
      assert.match(value, /Preserve changes/);
      assert.match(value, /committed own-primary/);
      assert.match(value, /confirm=true and exact expectedRevision/);
      assert.match(value, /no shared\/read-only push/);
      assert.match(value, /Never put credentials in shell commands/);
    },
  );
}
test('disabled memory does not claim sync enables it; fallback remains cautious about freshness', () => {
  const value = formatMemoryNotice(snapshot('disabled'));
  assert.match(value, /Memory access is disabled; do not sync\/push/);
  assert.doesNotMatch(value, /sync explicitly before local reads/);
  assert.match(value, /Existing files are not deleted/);
  assert.match(value, /Server prompt memory is separate/);
  assert.match(UNAVAILABLE_MEMORY_NOTICE, /Use AgentMemory status/);
  assert.match(UNAVAILABLE_MEMORY_NOTICE, /no auto sync\/Git or scope bypass/);
});
test('real scoped notice production is side-effect free and full memory instructions stay in the existing tool', () => {
  let calls = 0;
  const memory = createScopedMemory({
    agentId,
    disabled: true,
    baseURL: 'https://fixture.invalid',
    apiKey: 'fixture-not-a-real-key',
    fetch: async () => {
      calls++;
      throw Error('No network permitted');
    },
  });
  assert.match(memory.notice(), /Local memory: disabled/);
  assert.equal(calls, 0);
  for (const fragment of [
    'explicit sync',
    'MEMORY_SYNC_REQUIRED',
    'confirm=true',
    'expectedRevision',
    'never commits',
    'read-only',
    'managed-memory',
  ])
    assert.ok(AGENT_MEMORY_DESCRIPTION.toLowerCase().includes(fragment.toLowerCase()), fragment);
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
