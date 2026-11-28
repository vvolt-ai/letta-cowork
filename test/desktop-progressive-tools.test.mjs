import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DesktopToolCatalog,
  desktopGatewayDefinitions,
  DESKTOP_DISCOVER,
  DESKTOP_INVOKE,
} from '../dist-electron/libs/runner/sdk/tool-catalog.js';
import { getClientToolsForWire } from '../dist-electron/services/client-tools/index.js';
import { PlanModeManager } from '../dist-electron/libs/runner/plan-mode/mode-manager.js';
import { createCanUseToolHandler } from '../dist-electron/libs/runner/permission-handler.js';
const definitions = () =>
  Array.from({ length: 20 }, (_, i) => ({
    name: 'Fixture' + i,
    description: 'Synthetic tool ' + i,
    parameters: {
      type: 'object',
      properties: { value: { type: 'string' } },
      required: ['value'],
      additionalProperties: false,
    },
  }));
test('broad catalogs expose only small core and gateways; thin allowlists keep their exact direct toolset', () => {
  const all = definitions(),
    catalog = new DesktopToolCatalog(all);
  assert.equal(catalog.progressive, true);
  assert.deepEqual(
    catalog.bootstrap().map((t) => t.name),
    [DESKTOP_DISCOVER, DESKTOP_INVOKE],
  );
  assert.equal(new DesktopToolCatalog(all.slice(0, 2)).progressive, false);
  assert.equal(new DesktopToolCatalog(all, false).bootstrap().length, 20);
});
test('ordinary bootstrap is exactly the four gateways; questions, memory and plan tools stay discoverable', () => {
  const defs = getClientToolsForWire(),
    catalog = new DesktopToolCatalog(defs);
  assert.deepEqual(
    catalog
      .bootstrap()
      .map((t) => t.name)
      .sort(),
    ['DesktopCallTool', 'DesktopListTools', 'VeraMcpCallTool', 'VeraMcpListTools'].sort(),
  );
  for (const name of [
    'AskUserQuestion',
    'AgentMemory',
    'Read',
    'EnterPlanMode',
    'ExitPlanMode',
    'Skill',
    'TodoWrite',
  ]) {
    assert.ok(!catalog.bootstrap().some((t) => t.name === name));
    const page = JSON.parse(catalog.discovery({ query: name, limit: 1 }, defs));
    assert.equal(page.tools[0].name, name);
    assert.ok(page.tools[0].parameters);
  }
});
test('invocation resolves and validates the actual target, not a model-provided policy or schema', () => {
  const defs = definitions(),
    catalog = new DesktopToolCatalog(defs);
  const args = { value: 'fixture' };
  assert.deepEqual(catalog.resolve(DESKTOP_INVOKE, { toolName: 'Fixture1', args }, defs), {
    kind: 'tool',
    name: 'Fixture1',
    args,
  });
  for (const input of [
    { toolName: 'Fixture1', args: {} },
    { toolName: 'Fixture1', args: { value: 12 } },
    { toolName: 'Fixture1', args: { value: 'x', extra: true } },
    { toolName: 'Fixture1', args: [] },
    { toolName: 'Fixture1', args, schema: {} },
    { toolName: DESKTOP_INVOKE, args },
    { toolName: 'OtherUserTool', args },
  ])
    assert.throws(() => catalog.resolve(DESKTOP_INVOKE, input, defs));
});
test('discovery is scoped, paginated, summary-first and never grants invocation', () => {
  const defs = definitions(),
    catalog = new DesktopToolCatalog(defs);
  const first = JSON.parse(catalog.discovery({ limit: 2 }, defs));
  assert.equal(first.executionAuthorized, false);
  assert.equal(first.includeSchemas, false);
  assert.equal(first.tools.length, 2);
  assert.equal(first.tools[0].parameters, undefined);
  assert.equal(first.nextOffset, 2);
  const focused = JSON.parse(catalog.discovery({ query: 'Fixture1', limit: 1 }, defs));
  assert.ok(focused.tools[0].parameters);
  assert.equal(focused.returned, 1);
  assert.throws(() =>
    catalog.resolve(DESKTOP_INVOKE, { toolName: 'OtherUserTool', args: {} }, defs),
  );
});
test('stale/removed definitions fail before execution and new definitions do not expand a session grant', () => {
  const defs = definitions(),
    catalog = new DesktopToolCatalog(defs);
  const changed = structuredClone(defs);
  changed[0].parameters.required = [];
  assert.throws(() => catalog.validate('Fixture0', { value: 'x' }, changed), /CHANGED/);
  assert.throws(() => catalog.validate('Fixture0', { value: 'x' }, defs.slice(1)), /UNAVAILABLE/);
  assert.throws(
    () =>
      catalog.validate('NewTool', {}, [
        ...defs,
        { name: 'NewTool', description: 'new', parameters: { type: 'object' } },
      ]),
    /UNAVAILABLE/,
  );
});
test('schemas are copied per session; defaults/stripping never change approval input identity', () => {
  const defs = definitions(),
    a = new DesktopToolCatalog(defs),
    b = new DesktopToolCatalog(defs);
  const boot = a.bootstrap();
  boot[0].parameters.properties.query = { type: 'number' };
  assert.equal(b.bootstrap()[0].parameters.properties.query.type, 'string');
  defs[0].parameters.properties.value.type = 'number';
  assert.throws(() => a.validate('Fixture0', { value: 'x' }, defs), /CHANGED/);
  const fresh = definitions(),
    catalog = new DesktopToolCatalog(fresh),
    args = { value: 'x' };
  assert.equal(catalog.validate('Fixture0', args, fresh), args);
});
test('encoded discovery bounds preserve schemas and next page; oversized schemas are reported, not truncated', () => {
  const defs = definitions();
  defs.forEach((d) => (d.description = 'x'.repeat(10000)));
  const catalog = new DesktopToolCatalog(defs),
    first = catalog.discovery({ includeSchemas: true, limit: 20 }, defs);
  assert.ok(first.length <= 24000);
  const page = JSON.parse(first);
  assert.equal(page.returned, 2);
  assert.equal(page.nextOffset, 2);
  assert.equal(page.tools[0].parameters.properties.value.type, 'string');
  const huge = definitions();
  huge[0].parameters.properties.value.description = '\u0001'.repeat(10000);
  const skipped = JSON.parse(new DesktopToolCatalog(huge).discovery({ query: 'Fixture0' }, huge));
  assert.equal(skipped.tools.length, 0);
  assert.equal(skipped.schemaUnavailable[0].code, 'SCHEMA_EXCEEDS_DISCOVERY_BUDGET');
});
test('every existing desktop schema can be validated without installing validators or coercing input', () => {
  const defs = getClientToolsForWire(),
    catalog = new DesktopToolCatalog(defs);
  const unsupported = [];
  for (const def of defs) {
    try {
      catalog.validate(def.name, {}, defs);
    } catch (error) {
      if (!String(error.message).startsWith('DESKTOP_TOOL_ARGUMENTS_INVALID'))
        unsupported.push({ name: def.name, error: error.message });
    }
  }
  assert.deepEqual(unsupported, []);
});
test('metadata discovery is read-only, but generic invocation grants never approve the actual target', async () => {
  const mode = new PlanModeManager();
  mode.setMode('plan');
  assert.equal(mode.checkPermission(DESKTOP_DISCOVER, {}).decision, 'allow');
  assert.equal(
    mode.checkPermission('Write', { file_path: '/fixture/not-plan', content: 'x' }).decision,
    'deny',
  );
  let prompts = 0;
  const session = {
    pendingPermissions: new Map(),
    permissionGrants: { allowAll: false, allowedTools: new Set([DESKTOP_INVOKE]) },
  };
  const policy = createCanUseToolHandler(
    session,
    (id, name) => {
      prompts++;
      assert.equal(name, 'Write');
      session.pendingPermissions.get(id).resolve({ behavior: 'deny' });
    },
    'standard',
  );
  assert.equal((await policy(DESKTOP_DISCOVER, {})).behavior, 'allow');
  assert.equal(
    (await policy('Write', { file_path: '/fixture/test', content: 'x' })).behavior,
    'deny',
  );
  assert.equal(prompts, 1);
});
test('discovery arguments cannot smuggle execution controls or invalid pagination', () => {
  const defs = definitions(),
    c = new DesktopToolCatalog(defs);
  for (const args of [
    { query: 1 },
    { limit: 21 },
    { offset: -1 },
    { includeSchemas: 'yes' },
    { toolName: 'Write' },
  ])
    assert.throws(() => c.resolve(DESKTOP_DISCOVER, args, defs));
  assert.equal(desktopGatewayDefinitions().length, 2);
});
