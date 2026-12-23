import test from 'node:test';
import assert from 'node:assert/strict';

import { mapLettaModel } from '../dist-electron/services/agents/index.js';

test('uses the fully qualified model handle for runtime selection', () => {
  const model = mapLettaModel({
    handle: 'lc-openai-compatible/glm-4.6v',
    name: 'glm-4.6v',
    display_name: 'GLM-4.6V',
    provider_type: 'openai',
    provider_name: 'lc-openai-compatible',
    provider_category: 'byok',
    model_type: 'llm',
  });

  assert.deepEqual(model, {
    name: 'lc-openai-compatible/glm-4.6v',
    model_name: 'glm-4.6v',
    display_name: 'GLM-4.6V',
    provider_type: 'openai',
    provider_name: 'lc-openai-compatible',
    provider_category: 'byok',
    model_type: 'llm',
  });
});

test('falls back to name for older servers without model handles', () => {
  const model = mapLettaModel({
    name: 'legacy-model',
    display_name: 'Legacy Model',
    provider_type: 'custom',
    model_type: 'llm',
  });

  assert.equal(model.name, 'legacy-model');
});

test('preserves the tiers advertised by Letta in the same order', () => {
  const model = mapLettaModel({ name: 'fixture', provider_type: 'chatgpt_oauth', reasoning_capabilities: { supported_efforts: ['medium', 'high', 'xhigh', 'max'] }, reasoning_levels: ['low'] });
  assert.deepEqual(model.reasoningEfforts, ['medium', 'high', 'xhigh', 'max']);
  assert.deepEqual(mapLettaModel({ name: 'fixture', reasoning_levels: ['none', 'minimal', 'medium', 'invalid'] }).reasoningEfforts, ['none', 'minimal', 'medium']);
  assert.equal(mapLettaModel({ name: 'fixture', provider_type: 'openai', reasoning_effort: 'medium' }).reasoningEfforts, undefined);
});

test('supplies the five GPT-6.2 Sol tiers only when the exact model has no advertised tier list', () => {
  const sol = { handle: 'fixture-byok/gpt-6.2-sol', name: 'gpt-6.2-sol', provider_category: 'byok' };
  const expected = ['low', 'medium', 'high', 'xhigh', 'max'];
  assert.deepEqual(mapLettaModel(sol).reasoningEfforts, expected);
  assert.deepEqual(mapLettaModel({ name: sol.name }).reasoningEfforts, expected);
  assert.deepEqual(mapLettaModel({ ...sol, reasoning_levels: ['high'] }).reasoningEfforts, ['high']);
  assert.equal(mapLettaModel({ ...sol, reasoning_capabilities: { supported_efforts: [] } }).reasoningEfforts, undefined);
  assert.equal(mapLettaModel({ ...sol, handle: 'fixture-byok/gpt-6.2-sol-preview' }).reasoningEfforts, undefined);
  assert.equal(mapLettaModel({ name: 'other-model', display_name: 'gpt-6.2-sol' }).reasoningEfforts, undefined);
});
