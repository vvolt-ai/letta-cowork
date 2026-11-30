import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const skill = readFileSync(new URL('../skills/email-automation-with-jev-webhooks/SKILL.md', import.meta.url), 'utf8');

test('JEV skill does not impose a namespace-only configured-MCP prerequisite on native automation tools', () => {
  assert.doesNotMatch(skill, /Load `cowork-mcp` before invoking namespaced tools/);
  assert.match(skill, /Native automation route/);
  assert.match(skill, /vera_native__vera_update_schedule/);
  assert.match(skill, /does \*\*not\*\* add a `cowork-mcp` prerequisite merely because a native tool name has a namespace prefix/);
  assert.match(skill, /Identify native versus configured origin from trusted discovery/);
  assert.match(skill, /Configured-connector route/);
});

test('routing clarification preserves instruction hierarchy and write safety', () => {
  assert.match(skill, /higher-priority instruction explicitly requires a skill/);
  assert.match(skill, /do not override it with this paragraph/);
  assert.match(skill, /ownership, authorization, confirmation, expected revision and readback checks/);
  assert.match(skill, /unless an actual policy\/tool receipt establishes that/);
  assert.match(skill, /Do not default to switching users\/sessions, raw shell\/API workarounds or an unapproved installation/);
});

test('JEV complete-setup contract remains intact after the routing fix', () => {
  assert.match(skill, /version: "1\.2\.2"/);
  assert.match(skill, /each Run prompt <=8192 characters/);
  assert.match(skill, /each JEV question instruction <=4096/);
  assert.match(skill, /each criterion <=2048/);
  assert.match(skill, /JEV_CONFIG_VALIDATION_FAILED/);
  assert.match(skill, /^name: email-automation-with-jev-webhooks$/m);
  assert.match(skill, /Mandatory complete-setup checklist/);
  const examples = [...skill.matchAll(/```json\s*([\s\S]*?)```/g)].map(match => JSON.parse(match[1]));
  const flow = examples.find(example => example.jevConfig).jevConfig;
  assert.equal(flow.model, 'jev-1.14.0');
  assert.equal(flow.schemaVersion, 2);
  assert.equal(flow.decisionContext.kind, 'saved_user_background');
  assert.ok(flow.questions.route.instructions.length > 200);
  assert.ok(flow.routes.process.prompt.length > 300);
  const marker = '[EMAIL_CONTEXT_INITIALIZATION_V4]';
  for (const route of Object.values(flow.routes)) {
    if (route.action === 'run') {
      assert.equal(route.prompt.split('\n')[0], marker);
      assert.ok(route.prompt.startsWith(marker + '\n'));
      assert.ok(!route.prompt.startsWith(marker + '\\n'));
    }
  }
  assert.ok(!flow.questions.route.instructions.includes(marker));
  const blueprint = readFileSync(new URL('../skills/email-automation-with-jev-webhooks/references/complete-email-flow.md', import.meta.url), 'utf8');
  assert.match(blueprint, /email\.recipient/);
  assert.match(blueprint, /complete expanded prompt/);
  assert.ok(blueprint.includes('```text\n[EMAIL_CONTEXT_INITIALIZATION_V4]\nReview'));
  assert.match(blueprint, /Raw upstream history\/model context is not rewritten/);
  assert.match(blueprint, /Do not delete\/reset history or replay a review/);
});
