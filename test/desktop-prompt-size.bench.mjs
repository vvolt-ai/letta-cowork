// Offline, read-only text-size comparison. No model, memory sync, Git mutation,
// app launch or provider calls. Build Electron output before running.
// node test/desktop-prompt-size.bench.mjs [existing-baseline-hex-ref]
import { execFileSync } from 'node:child_process';
import Module from 'node:module';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import ts from 'typescript';
import {
  formatMemoryNotice,
  UNAVAILABLE_MEMORY_NOTICE,
} from '../dist-electron/services/memfs/memory-notice.js';
import * as currentReminders from '../dist-electron/libs/runner/plan-mode/reminders.js';
import {
  AGENT_MEMORY_DESCRIPTION,
  AGENT_MEMORY_PARAMETERS,
} from '../dist-electron/services/memfs/agent-memory-access.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ref = process.argv[2] ?? 'af81c6a';
if (!/^[a-f0-9]{7,40}$/.test(ref)) throw Error('Use an existing hexadecimal Git baseline.');
const source = (file) =>
  execFileSync('git', ['-C', root, 'show', ref + ':' + file], {
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
const ast = (file, text) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
const memorySource = source('src/electron/services/memfs/scoped-memory.ts');
let oldNoticeBody;
function find(node) {
  if (ts.isMethodDeclaration(node) && node.name.getText() === 'notice')
    oldNoticeBody = node.body.getText().slice(1, -1);
  ts.forEachChild(node, find);
}
find(ast('scoped-memory.ts', memorySource));
if (!oldNoticeBody) throw Error('Baseline memory notice not found.');
const oldNotice = (snapshot) =>
  new Function('status', 'return function(){' + oldNoticeBody + '}')(() => snapshot)();
function oldModule(file) {
  const filename = path.join(
    root,
    'dist-electron',
    file.replace(/^src\/electron\//, '').replace(/\.ts$/, '.baseline.cjs'),
  );
  const m = new Module(filename);
  m.filename = filename;
  m.paths = Module._nodeModulePaths(path.dirname(filename));
  m._compile(
    ts.transpileModule(source(file), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    filename,
  );
  return m.exports;
}
const oldReminders = oldModule('src/electron/libs/runner/plan-mode/reminders.ts');
const oldMemoryTool = oldModule('src/electron/services/memfs/agent-memory-access.ts');
const sdkAst = ast('session.ts', source('src/electron/libs/runner/sdk/session.ts'));
let oldFallback;
function fallback(node) {
  if (
    ts.isStringLiteral(node) &&
    node.text.startsWith('Automatic local/shared Git-memory refresh is off for chat turns.')
  )
    oldFallback = node.text;
  ts.forEachChild(node, fallback);
}
fallback(sdkAst);
if (!oldFallback) throw Error('Baseline fallback not found.');
const snapshot = (state, count) => ({
  agentId: 'agent-11111111-1111-1111-1111-111111111111',
  state,
  sharedDiscovery: 'verified',
  memoryDir: '/private-fixture/agent/memory',
  sampledAt: '2026-11-28T00:00:00Z',
  repositories: Array.from({ length: count }, (_, i) => ({
    name: 'repository-' + i,
    isPrimary: i === 0,
    path: '/private-fixture/agent/repository-' + i,
    readOnly: i > 0,
    state,
    revision: 'a'.repeat(40),
  })),
});
const compare = (before, after) => ({
  beforeChars: before.length,
  afterChars: after.length,
  reductionPercent: Number((100 * (1 - after.length / before.length)).toFixed(2)),
});
const memoryCases = [
  ['unavailable', 0],
  ['ready', 1],
  ['blocked_dirty', 1],
  ['ready', 20],
  ['disabled', 0],
].map(([state, count]) => ({
  state,
  repositories: count,
  ...compare(oldNotice(snapshot(state, count)), formatMemoryNotice(snapshot(state, count))),
}));
const planFile = '/fixture/workspace/plans/review.md',
  cwd = '/fixture/workspace';
const reminders = (module, mode) =>
  module.buildTurnReminders({
    planMode: { getMode: () => mode, getPlanFilePath: () => (mode === 'plan' ? planFile : null) },
    state: module.createReminderState(),
    workingDirectory: cwd,
  });
const toolBefore = JSON.stringify({
    description: oldMemoryTool.AGENT_MEMORY_DESCRIPTION,
    parameters: oldMemoryTool.AGENT_MEMORY_PARAMETERS,
  }),
  toolAfter = JSON.stringify({
    description: AGENT_MEMORY_DESCRIPTION,
    parameters: AGENT_MEMORY_PARAMETERS,
  });
const unchanged = [];
for (const file of [
  'src/electron/services/client-tools/index.ts',
  'src/electron/services/client-tools/types.ts',
  'src/electron/services/memfs/agent-memory-access.ts',
  'src/electron/libs/runner/plan-mode/mode-manager.ts',
])
  unchanged.push({
    file,
    unchanged: source(file) === (await readFile(path.join(root, file), 'utf8')),
  });
console.log(
  JSON.stringify(
    {
      baseline: ref,
      offline: true,
      modelLatencyMeasured: false,
      modelTokenizationMeasured: false,
      memoryCases,
      fallback: compare(oldFallback, UNAVAILABLE_MEMORY_NOTICE),
      planReminder: compare(
        oldReminders.buildPlanModeReminder('plan', planFile, cwd),
        currentReminders.buildPlanModeReminder('plan', planFile, cwd),
      ),
      ordinaryInjectedContext: compare(
        oldNotice(snapshot('unavailable', 0)) + '\n\n' + reminders(oldReminders, 'unrestricted'),
        formatMemoryNotice(snapshot('unavailable', 0)) +
          '\n\n' +
          reminders(currentReminders, 'unrestricted'),
      ),
      planningInjectedContext: compare(
        oldNotice(snapshot('unavailable', 0)) + '\n\n' + reminders(oldReminders, 'plan'),
        formatMemoryNotice(snapshot('unavailable', 0)) +
          '\n\n' +
          reminders(currentReminders, 'plan'),
      ),
      memoryToolDescriptorUnchanged: toolBefore === toolAfter,
      memoryToolDescriptorChars: toolAfter.length,
      sourceChecks: unchanged,
      caveat:
        'Character sizes cover Cowork-added notices/reminders only; unchanged tool schemas, agent/system memory, SDK context, history and user data are separate. No live performance gain is claimed.',
    },
    null,
    2,
  ),
);
