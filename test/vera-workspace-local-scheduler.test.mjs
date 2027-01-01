import assert from 'node:assert/strict';
import test from 'node:test';
import { schedulerService } from '../dist-electron/services/scheduler/index.js';
import { updateWorkAdmission } from '../dist-electron/services/desktop-updates/work-admission.js';

const due = Date.parse('2030-08-24T12:00:00Z');
const oneOff = { id: 'one-off', name: 'Fixture', agentId: 'agent-fixture', lettaConnectionId: 'connection-fixture',
  conversationId: null, prompt: 'Fixture only', enabled: true, executionTarget: 'cowork', scheduleType: 'one_off',
  cronExpression: new Date(due).toISOString(), timezone: 'UTC', lastRunAt: null };

test('local scheduler registers a one-off instant, isolates webhooks and forwards the selected connection', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: due - 1000 });
  const calls = [];
  const api = { authContextRevision: 1, scheduler: {
    listTasks: async () => [oneOff, {...oneOff, id: 'webhook', scheduleType: 'inbound_webhook'}],
    getTask: async () => oneOff,
    createRun: async (id, dto) => { calls.push(['create', id, dto.status]); return {id: 'run-fixture'}; },
    updateRun: async (id, run, dto) => { calls.push(['update', id, run, dto.status]); },
  } };
  try {
    await schedulerService.init(api, async (...args) => { calls.push(['execute', ...args]); return {conversationId:'conv-fixture',error:null,output:'Synthetic'}; });
    assert.equal(schedulerService.activeJobCount, 1);
    await assert.rejects(schedulerService.runLocalTaskNow({...oneOff,scheduleType:'inbound_webhook'}, () => true));
    await assert.rejects(schedulerService.runLocalTaskNow(oneOff, () => false));
    assert.deepEqual(calls, []);
    t.mock.timers.tick(1000);
    await new Promise(setImmediate);
    assert.deepEqual(calls, [
      ['create','one-off','running'], ['execute','agent-fixture',null,'Fixture only','connection-fixture'],
      ['update','one-off','run-fixture','completed'],
    ]);
    await schedulerService.refresh();
    assert.equal(schedulerService.activeJobCount, 0);
  } finally { schedulerService.destroy(); }
});

test('a timer registered before Vera moved the task to server does not start the local agent', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: due - 1000 });
  const api = { scheduler: { listTasks: async () => [oneOff], getTask: async () => ({ ...oneOff, executionTarget: 'server' }), createRun: async () => assert.fail('Wrong target') } };
  try {
    await schedulerService.init(api, async () => assert.fail('Wrong target'));
    t.mock.timers.tick(1000);
    await new Promise(setImmediate);
    assert.equal(schedulerService.activeJobCount, 0);
  } finally { schedulerService.destroy(); }
});

test('missing run admission prevents execution and does not retry the history write', async () => {
  let writes = 0;
  const api = { scheduler: { listTasks: async () => [], createRun: async () => { writes++; throw Error('Fixture response lost'); } } };
  try {
    await schedulerService.init(api, async () => assert.fail('Unadmitted run'));
    await assert.rejects(schedulerService.runLocalTaskNow(oneOff, () => true), /Fixture response lost/);
    assert.equal(writes, 1);
  } finally { schedulerService.destroy(); }
});

test('an installer reservation defers a firing timer and blocks manual admission before its history write', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: due - 1000 });
  let creates = 0;
  const { promise: active, resolve: started } = Promise.withResolvers();
  const { promise: finished, resolve: finish } = Promise.withResolvers();
  const api = { scheduler: {
    listTasks: async () => [oneOff], getTask: async () => oneOff,
    createRun: async () => { creates++; return { id: 'run-fixture' }; },
    updateRun: async () => {},
  }};
  const resume = updateWorkAdmission.reserve(() => false);
  try {
    await schedulerService.init(api, async () => { started(); await finished; return { output: null, error: null, conversationId: null }; });
    t.mock.timers.tick(1000);
    await new Promise(setImmediate);
    await assert.rejects(schedulerService.runLocalTaskNow(oneOff, () => true), /opening an update installer/);
    assert.equal(creates, 0);
    resume();
    await active;
    assert.equal(creates, 1);
    assert.throws(() => updateWorkAdmission.reserve(() => false), /Finish active/);
    finish();
    await new Promise(setImmediate);
    updateWorkAdmission.reserve(() => false)();
  } finally { resume(); finish(); schedulerService.destroy(); }
});

test('a changed account after run admission cannot execute the prompt or write the old run', async () => {
  let admit;
  const entered = new Promise(resolve => { admit = resolve; });
  let finish;
  const admission = new Promise(resolve => { finish = resolve; });
  const api = {authContextRevision:1, scheduler: {
    listTasks: async () => [],
    createRun: async () => { admit(); return admission; },
    updateRun: async () => { assert.fail('stale run wrote to the new account'); },
  }};
  let executed = false;
  try {
    await schedulerService.init(api, async () => { executed = true; return { output:null,error:null,conversationId:null }; });
    const result = assert.rejects(schedulerService.runLocalTaskNow(oneOff, () => api.authContextRevision === 1));
    await entered;
    api.authContextRevision++;
    finish({id:'run-fixture'});
    await result;
    assert.equal(executed, false);
  } finally { schedulerService.destroy(); }
});
