import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {toolErrorDetails} from '../dist-electron/services/client-tools/tool-error-details.js';
function load(path, dependencies = {}) {
  const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8'), module = { exports: {} };
  new Function('require', 'module', 'exports', ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(id => {
    if (id in dependencies) return dependencies[id]; throw Error('Unexpected test dependency: ' + id);
  }, module, module.exports);
  return module.exports;
}
const helpers = load('../src/electron/services/client-tools/runners/vera-tool-errors.ts', {'../tool-error-details.js':{toolErrorDetails}});
for (const [status, code] of [[401, 'VERA_HTTP_AUTH_REQUIRED'], [403, 'VERA_HTTP_ACCESS_DENIED'], [400, 'VERA_HTTP_INVALID_ARGUMENTS'], [422, 'VERA_HTTP_INVALID_ARGUMENTS'], [409, 'VERA_HTTP_CONFLICT'], [429, 'VERA_HTTP_RATE_LIMITED'], [504, 'VERA_TRANSPORT_TIMEOUT'], [502, 'VERA_TRANSPORT_UNAVAILABLE']]) {
  test('Vera transport status ' + status + ' is specific, safe and not replayable', () => {
    const error = Object.assign(Error('PRIVATE_TOKEN PRIVATE_RESPONSE_BODY'), { httpStatus: status });
    const result = helpers.veraTransportFailure(error, 'invocation');
    assert.equal(result.errorCode, code); assert.equal(result.httpStatus, status); assert.equal(result.execution, 'unconfirmed'); assert.equal(result.retried, false); assert.equal(result.retryable, false); assert.ok(!('executed' in result)); assert.ok(!JSON.stringify(result).includes('PRIVATE'));
  });
}
test('discovery failures distinguish no target invocation from invocation uncertainty', () => {
  const result = helpers.veraTransportFailure(new Error('PRIVATE'), 'discovery'); assert.equal(result.executed, false); assert.equal(result.execution, 'not_started');
});
test('abort is not verified server cancellation/rollback proof', () => {
  const result = helpers.veraTransportFailure(Object.assign(Error('PRIVATE'), { name: 'AbortError' }), 'invocation'); assert.equal(result.errorCode, 'VERA_TRANSPORT_CANCELLED'); assert.equal(result.execution, 'unconfirmed'); assert.match(result.message, /not proof/);
});
function relay(api) {
  const module = load('../src/electron/services/client-tools/runners/veraMcp.ts', { './vera-tool-errors.js': helpers, '../../../api/index.js': { getVeraCoworkApiClient: () => api } });
  return module.veraMcpTools.find(tool => tool.name === 'VeraMcpCallTool');
}
test('relay preserves structured provider diagnostics and partial receipts without relabelling them as session failure', async () => {
  const output = JSON.stringify({ errorCode: 'TOOL_AUTH_REQUIRED', origin: 'connector', phase: 'connection', executed: false, diagnosticId: 'fixture' });
  const tool = relay({ mcpInvokeVisibleTool: async () => ({ isError: true, output }) });
  assert.deepEqual(await tool.run({ toolName: 'fixture__read', args: {} }, {}), { isError: true, output });
});
test('relay does not repeat an invocation after transport failure or echo its raw body', async () => {
  let calls = 0; const tool = relay({ mcpInvokeVisibleTool: async () => { calls++; throw Object.assign(Error('PRIVATE_BODY'), { httpStatus: 503 }); } });
  const result = await tool.run({ toolName: 'fixture__action', args: {} }, {}), value = JSON.parse(result.output);
  assert.equal(calls, 1); assert.equal(result.isError, true); assert.equal(value.execution, 'unconfirmed'); assert.equal(value.retried, false); assert.ok(!result.output.includes('PRIVATE_BODY'));
});
