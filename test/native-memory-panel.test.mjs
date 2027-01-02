import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readNativeMemoryPanel, rememberNativeMemory } from '../dist-electron/services/memfs/native-memory-panel.js';
import { childMemoryContext } from '../dist-electron/services/memfs/agent-memory-access.js';

const agent = 'agent-fixture';
const valid = () => {};

async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'native-panel-fixture-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, '.git'));
  await mkdir(join(root, 'reference'));
  await writeFile(join(root, 'reference', 'note.md'), '---\ndescription: Fixture\n---\n' + 'a'.repeat(300));
  return root;
}

test('panel opens the verified native checkout in the exact authorized scope only', async (t) => {
  const root = await fixture(t);
  await symlink(join(root, 'reference', 'note.md'), join(root, 'not-mounted.md'));
  let admitted = 0;
  rememberNativeMemory('scope-one', agent, root, async signal => {
    signal.throwIfAborted();
    admitted++;
  });
  await assert.rejects(readNativeMemoryPanel('scope-two', agent, valid), /PANEL_UNAVAILABLE/);
  await assert.rejects(readNativeMemoryPanel('scope-one', 'agent-other', valid), /PANEL_UNAVAILABLE/);
  assert.equal(admitted, 0);
  const result = await readNativeMemoryPanel('scope-one', agent, valid);
  assert.equal(admitted, 1);
  assert.deepEqual(result, { files: [{ path: 'memory/reference/note.md', description: 'Fixture', preview: 'a'.repeat(280), category: 'reference' }], truncated: false });
});

test('panel fails closed on revoked access, account changes or a replaced binding', async (t) => {
  const root = await fixture(t);
  rememberNativeMemory('denied', agent, root, async () => { throw Error('FIXTURE_ACCESS_REVOKED'); });
  await assert.rejects(readNativeMemoryPanel('denied', agent, valid), /FIXTURE_ACCESS_REVOKED/);
  let current = true;
  rememberNativeMemory('changed', agent, root, async () => { current = false; });
  await assert.rejects(readNativeMemoryPanel('changed', agent, () => {
    if (!current) throw Error('FIXTURE_ACCOUNT_CHANGED');
  }), /FIXTURE_ACCOUNT_CHANGED/);
  rememberNativeMemory('replaced', agent, root, async () => {
    rememberNativeMemory('replaced', agent, root, async () => {});
  });
  await assert.rejects(readNativeMemoryPanel('replaced', agent, valid), /PANEL_SCOPE_CHANGED/);
});

test('different-agent child never inherits the parent’s local memory view', async () => {
  const memory = { snapshot: async () => ({ agentId: agent, memoryDir: '/fixture' }) };
  const parent = { agentId: agent, memoryDir: '/fixture', agentMemory: memory };
  assert.equal((await childMemoryContext(parent, agent)).agentMemory, memory);
  const child = await childMemoryContext(parent, 'agent-other');
  assert.equal(child.memoryDir, undefined);
  assert.equal(child.agentMemory, undefined);
});
