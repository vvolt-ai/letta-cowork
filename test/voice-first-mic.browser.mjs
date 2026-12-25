import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const cacheDir = await mkdtemp(join(tmpdir(), 'cowork-first-mic-'));
const server = await createServer({ cacheDir, server: { host: '127.0.0.1', port: 0, strictPort: false } });
let browser;
try {
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage();
  await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      const stream = context.createMediaStreamDestination().stream;
      window.testMic = stream.getAudioTracks()[0];
      return stream;
    };
  });
  let navigations = 0;
  page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations++; });
  await page.goto(`${origin}/test/voice-mode.fixture.html?noServerEvents`);
  assert.equal(await page.evaluate(() => typeof window.electron.onServerEvent), 'undefined');
  const composer = page.getByRole('textbox', { name: 'Message', exact: true });
  await composer.fill('Keep this draft');
  await page.getByRole('button', { name: 'Discuss live', exact: true }).click();
  const workerReady = page.waitForEvent('worker', { predicate: worker => worker.url().includes('dictation.worker') });
  const dock = page.getByRole('region', { name: 'Live discussion' });
  await dock.getByText('Mic off', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.testMic), undefined);
  await dock.getByRole('button', { name: 'Enable mic' }).click();
  const worker = await workerReady;
  // Evaluation runs after the actual worker's optimized dependency loads.
  assert.equal(await worker.evaluate(() => typeof self.onmessage), 'function');
  await dock.getByText('Listening', { exact: true }).waitFor();
  await dock.getByRole('button', { name: 'Mute mic' }).click();
  await page.waitForFunction(() => window.testMic.readyState === 'ended');
  assert.equal(navigations, 1);
  assert.equal(await composer.inputValue(), 'Keep this draft');
  console.log('Discuss live opens without the event subscription; first mic use loads the worker without reloading or losing the draft.');
} finally {
  await browser?.close();
  await server.close();
  await rm(cacheDir, { recursive: true, force: true });
}
