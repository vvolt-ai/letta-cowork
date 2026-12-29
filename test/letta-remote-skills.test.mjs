import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { installedLettaSkills, launchBundledLettaListener } from '../dist-electron/services/remote-access/lettaRemoteProcess.js';

test('uses the local account profile and skills without putting Cowork device state in the user profile', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cowork-skills-'));
  let listener;
  try {
    const userHome = join(dir, 'Mac User');
    const skills = join(userHome, '.letta', 'skills');
    assert.equal(await installedLettaSkills('relative'), undefined);
    assert.equal(await installedLettaSkills(userHome), undefined);
    await mkdir(skills, { recursive: true });
    assert.equal(await installedLettaSkills(userHome), skills);

    const cli = join(dir, 'fixture.mjs');
    await writeFile(cli, `
      import { writeFile } from 'node:fs/promises';
      await writeFile('./receipt.json', JSON.stringify({ args: process.argv.slice(2), home: process.env.HOME }));
      setInterval(() => {}, 1000);
    `);
    const owner = 'a'.repeat(64);
    const dataRoot = join(dir, 'listener');
    listener = await launchBundledLettaListener({ cli, dataRoot, userHome }, { owner, name: 'Mac' },
      new AbortController().signal, () => {});
    const home = await realpath(userHome);
    let receipt;
    for (let i = 0; i < 100 && !receipt; i++) {
      receipt = await readFile(join(home, 'receipt.json'), 'utf8').then(JSON.parse).catch(() => undefined);
      if (!receipt) await delay(10);
    }
    assert.deepEqual(receipt, { args: ['server', '--computer-name=Mac', '--skills', join(home, '.letta', 'skills')], home });
    assert.match(await readFile(join(dataRoot, owner, 'device-id'), 'utf8'), /^[a-f0-9-]{36}$/);
  } finally {
    if (listener) {
      listener.stop();
      await listener.exited;
    }
    await rm(dir, { recursive: true, force: true });
  }
});
