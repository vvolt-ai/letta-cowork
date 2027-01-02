import assert from 'node:assert/strict';
import test from 'node:test';
import { ProjectContextJobs, ProjectContextRunError } from '../dist-electron/libs/runner/sdk/project-context-jobs.js';
import { projectContextTool } from '../dist-electron/services/client-tools/runners/productivity.js';

test('generation returns before worker startup and the completed result is scoped to the originating chat', {timeout: 3000}, async () => {
  const jobs = new ProjectContextJobs();
  const hold = Promise.withResolvers();
  const finished = Promise.withResolvers();
  const updates = [];
  let started = false;
  const request = {
    action: 'generate', owner: 'account:chat', assertCurrent() {},
    emit(update) { updates.push(update); if (update.state === 'completed') finished.resolve(update); },
    async run(signal, setProjectRoot) {
      signal.throwIfAborted();
      started = true;
      setProjectRoot('/fixture');
      await hold.promise;
      return 'Fixture summary';
    },
  };
  const response = await projectContextTool.run({action: 'generate'}, {
    projectContextJob: () => jobs.request(request),
  });
  const initial = JSON.parse(response.output);
  assert.equal(initial.state, 'queued');
  assert.equal(started, false);
  assert.throws(() => jobs.request({...request, action: 'status', owner: 'different:chat', id: initial.id}), /NOT_FOUND/);
  assert.throws(() => jobs.request(request), /ALREADY_RUNNING/);
  hold.resolve();
  const result = await finished.promise;
  assert.match(result.summary, /Fixture summary/);
  assert.equal(result.projectRoot, '/fixture');
  assert.equal(jobs.request({...request, action: 'status', id: initial.id}).state, 'completed');
  assert.deepEqual(updates.map(job => job.state), ['queued', 'running', 'running', 'completed']);
});

test('cancellation does not claim completion until the worker settles', {timeout: 3000}, async () => {
  const jobs = new ProjectContextJobs();
  const running = Promise.withResolvers();
  const cleanup = Promise.withResolvers();
  const cancelled = Promise.withResolvers();
  const request = {
    action: 'generate', owner: 'account:chat', assertCurrent() {},
    emit(update) { if (update.state === 'cancelled') cancelled.resolve(update); },
    async run(signal) {
      running.resolve();
      await cleanup.promise;
      signal.throwIfAborted();
      assert.fail('cancelled worker must not return a result');
    },
  };
  const {id} = jobs.request(request);
  await running.promise;
  assert.equal(jobs.request({...request, action: 'cancel', id}).state, 'running');
  cleanup.resolve();
  assert.equal((await cancelled.promise).state, 'cancelled');
});

test('a failed or empty worker reports a stage code, never raw provider text', {timeout: 3000}, async () => {
  const jobs = new ProjectContextJobs();
  for (const [run, expected] of [
    [async () => { throw new ProjectContextRunError('PROJECT_CONTEXT_CHILD_MODEL_FAILED', 'max_steps'); }, 'PROJECT_CONTEXT_CHILD_MODEL_FAILED: max_steps'],
    [async () => { throw new ProjectContextRunError('PROJECT_CONTEXT_CHILD_MODEL_FAILED', 'PRIVATE_PROVIDER_TEXT'); }, 'PROJECT_CONTEXT_CHILD_MODEL_FAILED'],
    [async () => { throw new Error('PRIVATE_PROVIDER_TEXT'); }, 'PROJECT_CONTEXT_GENERATION_FAILED'],
    [async () => ' ', 'PROJECT_CONTEXT_EMPTY_SUMMARY'],
  ]) {
    const failed = Promise.withResolvers();
    jobs.request({action: 'generate', owner: `fixture:${expected}`, assertCurrent() {}, run,
      emit(update) { if (update.state === 'failed') failed.resolve(update); }});
    const update = await failed.promise;
    assert.match(update.error, new RegExp(expected));
    assert.doesNotMatch(update.error, /PRIVATE_PROVIDER_TEXT/);
    assert.equal(update.summary, undefined);
  }
});
