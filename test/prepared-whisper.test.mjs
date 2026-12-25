import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { resolvePreparedWhisper } from '../dist-electron/services/voice/prepared-whisper.js';

test('Discuss live prefers prepared native assets only on an Apple Silicon dev checkout', { skip: process.platform === 'win32' }, () => {
  const appPath = mkdtempSync(path.join(tmpdir(), 'cowork-whisper-selection-'));
  try {
    const options = { appPath, development: true, packaged: false, platform: 'darwin', arch: 'arm64' };
    assert.equal(resolvePreparedWhisper(options), undefined);
    const folder = path.join(appPath, '.cowork-whisper.local');
    const helper = path.join(folder, 'cowork-whisper');
    const model = path.join(folder, 'ggml-tiny.en-q5_1.bin');
    mkdirSync(folder);
    writeFileSync(helper, 'test helper', { mode: 0o600 });
    writeFileSync(model, 'test model');
    assert.equal(resolvePreparedWhisper(options), undefined);
    chmodSync(helper, 0o700);
    assert.deepEqual(resolvePreparedWhisper(options), { helper, model });
    for (const other of [{ packaged: true }, { development: false }, { platform: 'linux' }, { arch: 'x64' }]) {
      assert.equal(resolvePreparedWhisper({ ...options, ...other }), undefined);
    }
  } finally {
    rmSync(appPath, { recursive: true, force: true });
  }
});
