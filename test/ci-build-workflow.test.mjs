import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { load } = createRequire(import.meta.url)('js-yaml');
const workflowText = readFileSync(
  new URL('../.github/workflows/build.yml', import.meta.url),
  'utf8',
);
const workflow = load(workflowText);
test('all jobs use verified Node 24 action pins without optional cache-service calls', () => {
  const pins = {
    'actions/checkout': '3d3c42e5aac5ba805825da76410c181273ba90b1',
    'actions/setup-node': '8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce',
    'actions/upload-artifact': 'cf430e030ddbb5b0abf93d22962f4752f3646cd9',
    'oven-sh/setup-bun': '0c5077e51419868618aeaa5fe8019c62421857d6',
  };
  for (const job of Object.values(workflow.jobs)) {
    for (const [action, commit] of Object.entries(pins)) {
      const step = job.steps.find((entry) => entry.uses?.startsWith(`${action}@`));
      assert.equal(step?.uses, `${action}@${commit}`);
      assert.notEqual(step['continue-on-error'], true);
    }
    const node = job.steps.find((step) => step.uses?.startsWith('actions/setup-node@'));
    const bun = job.steps.find((step) => step.uses?.startsWith('oven-sh/setup-bun@'));
    assert.equal(node.with['node-version'], 24);
    assert.equal(node.with['package-manager-cache'], false);
    assert.equal(bun.with['bun-version'], '1.3.9');
    assert.equal(bun.with['no-cache'], true);
    assert.ok(!job.steps.some((step) => step.uses?.startsWith('actions/cache@')));
    assert.notEqual(job['continue-on-error'], true);
  }
});
test('CI has safe push/PR/manual build triggers and no release credentials', () => {
  assert.deepEqual(workflow.on.push.branches, ['main']);
  assert.deepEqual(workflow.on.pull_request.branches, ['main']);
  assert.ok(Object.hasOwn(workflow.on, 'workflow_dispatch'));
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.equal(workflow['concurrency']['cancel-in-progress'], true);
  assert.equal(workflow.env.CSC_IDENTITY_AUTO_DISCOVERY, 'false');
  assert.ok(!/pull_request_target|secrets\./.test(workflowText));
});
test('Windows/Linux remain build-only and Apple Silicon follows both successful platforms', () => {
  const expected = [
    ['build-windows', 'windows-latest', 'dist:win', 'dist/*.exe'],
    ['build-linux', 'ubuntu-latest', 'dist:linux', 'dist/*.deb'],
    ['build-macos-arm64', 'macos-15', 'dist:mac-arm64', 'dist/*.dmg'],
  ];
  for (const [name, runner, script, artifact] of expected) {
    const job = workflow.jobs[name];
    assert.equal(job['runs-on'], runner);
    assert.ok(job.steps.some((step) => step.run === 'bun install --frozen-lockfile'));
    assert.ok(job.steps.some((step) => step.run === 'bun run ' + script));
    const upload = job.steps.find((step) => step.uses?.startsWith('actions/upload-artifact@'));
    assert.ok(upload.with.path.includes(artifact));
    assert.equal(upload.with['if-no-files-found'], 'error');
    assert.equal(
      job.steps.find((step) => step.uses?.startsWith('actions/checkout@')).with[
        'persist-credentials'
      ],
      false,
    );
  }
  assert.deepEqual(workflow.jobs['build-macos-arm64'].needs, ['build-windows', 'build-linux']);
});

test('all platform runtime checks cover the current email route and skill retirement', () => {
  for (const job of Object.values(workflow.jobs)) {
    assert.ok(job.steps.some(step => step.run === 'node --test test/letta-remote.test.mjs'), `Letta Remote must be checked on ${job['runs-on']}`);
    assert.ok(job.steps.some(step => step.run?.startsWith('node scripts/smoke-packaged-letta-listener.mjs ')));
    const step = job.steps.find((entry) => entry.name === 'Verify repaired runtime contracts');
    assert.ok(step, 'Every platform must run runtime contract checks');
    for (const file of [
      'test/email-processing-fast-path.test.mjs',
      'skills/tests/mcp-skill-clients.test.mjs',
      'skills/tests/retired-skill-catalog.test.mjs',
      'test/runtime-secret-cache.test.mjs',
      'test/startup-optimization.test.mjs',
      'test/auth-refresh-generation.test.mjs',
    ]) {
      assert.ok(step.run.includes(file), `${file} must run on ${job['runs-on']}`);
    }
  }
});

const root = fileURLToPath(new URL('..', import.meta.url));
test('all installer commands disable electron-builder implicit CI publishing without credentials', () => {
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      `
    import assert from 'node:assert/strict';
    import {createRequire} from 'node:module';
    import {readFileSync} from 'node:fs';
    const require=createRequire(import.meta.url);
    const {createYargs,configureBuildCommand,normalizeOptions}=require('electron-builder/out/builder.js');
    const {PublishManager}=require('app-builder-lib/out/publish/PublishManager.js');
    const {CancellationToken}=require('builder-util-runtime');
    const scripts=JSON.parse(readFileSync('package.json','utf8')).scripts;
    for(const name of ['dist:win','dist:linux','dist:mac-arm64','dist:mac-x64']){
      const command=scripts[name].split('&&')[1].trim();
      assert.match(command,/--publish\\s+never$/,name);
      const args=command.split(/\\s+/).slice(1);
      const options=normalizeOptions(configureBuildCommand(createYargs()).parse(args));
      assert.equal(options.publish,'never',name);
      const packager={onAfterPack(){},onArtifactCreated(){}};
      const manager=new PublishManager(packager,options,new CancellationToken());
      assert.equal(manager.isPublish,false,name+' must not create a CI publisher');
    }
    console.log('BUILD_ONLY_CI_VERIFIED');
  `,
    ],
    {
      cwd: root,
      env: {
        PATH: process.env.PATH ?? '',
        CI: 'true',
        GITHUB_ACTIONS: 'true',
        GH_TOKEN: '',
        GITHUB_TOKEN: '',
        PUBLISH_FOR_PULL_REQUEST: 'false',
      },
      encoding: 'utf8',
    },
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /BUILD_ONLY_CI_VERIFIED/);
});
