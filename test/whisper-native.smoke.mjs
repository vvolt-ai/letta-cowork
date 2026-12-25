import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WhisperProcess } from '../dist-electron/services/voice/whisper-process.js';
import { resolvePreparedWhisper } from '../dist-electron/services/voice/prepared-whisper.js';

// Manual Apple Silicon smoke after preparation and Electron compilation.
// Only synthetic system speech is written to these temporary test files.
const prepared = resolvePreparedWhisper({ appPath: fileURLToPath(new URL('../', import.meta.url)),
  packaged: false, development: true, platform: process.platform, arch: process.arch });
assert.ok(prepared, 'Prepare whisper.cpp on Apple Silicon before running the smoke test.');
const folder = await mkdtemp(join(tmpdir(), 'cowork-whisper-smoke-'));
const runtime = new WhisperProcess(prepared.helper, prepared.model);

async function clip(text, index) {
  const aiff = join(folder, `${index}.aiff`), wave = join(folder, `${index}.wav`);
  execFileSync('/usr/bin/say', ['-v', 'Samantha', '-o', aiff, text]);
  execFileSync('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEF32@16000', '-c', '1', aiff, wave]);
  const bytes = await readFile(wave);
  assert.equal(bytes.toString('ascii', 8, 12), 'WAVE');
  for (let i = 12; i + 8 <= bytes.length;) {
    const length = bytes.readUInt32LE(i + 4);
    if (bytes.toString('ascii', i, i + 4) === 'data') {
      assert.ok(length > 0 && length % 4 === 0 && i + 8 + length <= bytes.length);
      const samples = new Float32Array(length / 4);
      for (let j = 0; j < samples.length; j++) samples[j] = bytes.readFloatLE(i + 8 + j * 4);
      return samples;
    }
    i += 8 + length + (length % 2);
  }
  throw Error('Test WAV has no samples.');
}

try {
  await runtime.ready;
  await assert.rejects(runtime.transcribe(new Float32Array(13 * 16_000 + 1)), /Invalid microphone samples/);
  assert.match(await runtime.transcribe(await clip('Show me the latest sales order.', 1)), /latest sales order/i);
  assert.match(await runtime.transcribe(await clip('Send it.', 2)), /^\s*send it[.!?]*\s*$/i);
  const cancelled = runtime.transcribe(new Float32Array(13 * 16_000));
  runtime.close();
  await assert.rejects(cancelled, /stopped or failed/);
  console.log('Native English transcription, model reuse, clip bounds, and cancellation passed.');
} finally {
  runtime.close();
  await rm(folder, { recursive: true, force: true });
}
