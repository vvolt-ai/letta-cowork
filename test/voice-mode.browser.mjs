import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1220, height: 800 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
  await page.addInitScript(() => {
    const realWorker = window.Worker;
    window.spoken = [];
    window.micRequests = 0;
    window.Worker = class extends realWorker {
      constructor(url, options) {
        super(String(url).includes('dictation.worker') ? URL.createObjectURL(new Blob([
          `let i=0; self.onmessage=()=>self.postMessage({type:'transcript',text:['Build the sidebar.','Send it.','Fix only the header.','Send it.'][i++]})`,
        ], { type: 'text/javascript' })) : url, options);
      }
    };
    navigator.mediaDevices.getUserMedia = async () => {
      window.micRequests++;
      const context = new AudioContext();
      const destination = context.createMediaStreamDestination();
      const oscillator = context.createOscillator();
      const level = context.createGain();
      oscillator.connect(level).connect(destination);
      level.gain.value = 0;
      const start = context.currentTime + .35;
      for (let i = 0; i < 4; i++) {
        level.gain.setValueAtTime(.25, start + i * 1.65);
        level.gain.setValueAtTime(0, start + i * 1.65 + .4);
      }
      oscillator.start();
      oscillator.stop(start + 5.8);
      window.voiceTrack = destination.stream.getAudioTracks()[0];
      return destination.stream;
    };
    const engine = window.speechSynthesis;
    engine.getVoices = () => [{ localService:true, lang:'en-US' }];
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    engine.speak = utterance => { window.spoken.push(utterance.text); queueMicrotask(() => utterance.onend?.()); };
    engine.cancel = () => {};
  });
  await page.goto(`${origin}/test/voice-mode.fixture.html`);
  assert.equal(await page.evaluate(() => window.voiceFixture.displayUserPrompt(
    `<system-reminder>\n${window.voiceFixture.guidance}\n</system-reminder>\n\nFind the latest sales order.`)), 'Find the latest sales order.');
  const launch = page.getByRole('button', { name: 'Discuss live', exact: true });
  const dock = page.getByRole('region', { name: 'Live discussion' });
  const transcript = dock.getByRole('button', { name: 'Transcript' });
  await launch.click();
  assert.equal(await launch.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => window.micRequests), 0);
  const draft = dock.locator('textarea[aria-label="Voice instruction"]');
  await page.getByRole('button', { name: 'Enable mic' }).click();
  await page.waitForFunction(() => document.querySelector('[aria-label="Voice instruction"]').value === 'Build the sidebar.');
  assert.deepEqual(await page.evaluate(() => window.voiceFixture.calls), []);
  assert.equal(await transcript.getAttribute('aria-expanded'), 'false');
  assert.equal(await draft.isVisible(), false);
  assert.equal(await dock.getByTestId('voice-transcript-preview').textContent(), 'Build the sidebar.');
  assert.equal(await dock.getByText('Not sent', { exact: true }).isVisible(), true);
  const compact = await dock.boundingBox();
  assert.ok(compact && compact.height < 110, 'Dock is compact when transcript is closed');
  if (process.env.VOICE_MODE_SCREENSHOT) await page.screenshot({ path: process.env.VOICE_MODE_SCREENSHOT });
  await page.waitForFunction(() => window.voiceFixture.calls.length === 1);
  const first = await page.evaluate(() => window.voiceFixture.calls[0]);
  assert.equal(first.type, 'session.start');
  assert.equal(first.payload.prompt, 'Build the sidebar.');
  assert.equal(first.payload.voiceProgress, true);
  assert.equal(first.payload.agentId, 'agent-fixture');
  assert.equal(await page.getByRole('textbox', { name: 'Message', exact: true }).inputValue(), 'Unrelated typed draft');

  await page.waitForFunction(() => window.voiceFixture.calls.length === 2);
  const second = await page.evaluate(() => window.voiceFixture.calls[1]);
  assert.equal(second.type, 'session.stopAndContinue');
  assert.equal(second.payload.sessionId, 'conv-fixture');
  assert.equal(second.payload.prompt, 'Fix only the header.');
  assert.equal(second.payload.replaceRequestId, first.payload.clientRequestId);
  await page.evaluate(({ firstId, secondId }) => {
    window.voiceFixture.answer(firstId, 'Old turn result');
    window.voiceFixture.answer(secondId, 'Unadmitted reply');
  }, { firstId: first.payload.clientRequestId, secondId: second.payload.clientRequestId });
  assert.equal(await draft.inputValue(), 'Fix only the header.');
  assert.deepEqual(await page.evaluate(() => window.spoken), []);
  await page.evaluate(id => {
    window.settleVoiceStop(true);
    window.voiceFixture.answer(id, 'The header is fixed.');
    window.voiceFixture.answer(id, 'Duplicate result');
  }, second.payload.clientRequestId);
  await page.waitForFunction(() => window.spoken.length === 1);
  assert.deepEqual(await page.evaluate(() => window.spoken), ['The header is fixed.']);
  assert.equal(await dock.getByTestId('voice-transcript-preview').textContent(), 'Fix only the header.');
  assert.equal(await dock.getByText('Not sent', { exact: true }).isVisible(), false);

  await transcript.click();
  assert.equal(await transcript.getAttribute('aria-expanded'), 'true');
  await draft.fill('Run a check.');
  await page.getByRole('button', { name: 'Send voice instruction' }).click();
  await page.waitForFunction(() => window.voiceFixture.calls.length === 3);
  await draft.fill('Only check the layout.');
  await page.getByRole('button', { name: 'Send voice instruction' }).click();
  await page.waitForFunction(() => window.voiceFixture.calls.length === 4);
  await page.evaluate(() => window.settleVoiceStop(false));
  await page.getByText(/Check the chat before trying again/).waitFor();
  assert.equal(await draft.inputValue(), 'Only check the layout.');
  assert.equal(await page.evaluate(() => window.voiceFixture.calls.length), 4);
  await page.getByRole('button', { name: 'End live discussion' }).click();
  await page.waitForFunction(() => window.voiceTrack.readyState === 'ended');
  assert.equal(await launch.getAttribute('aria-pressed'), 'false');

  // Electron can return zero local Web Speech voices. The normal chat request
  // still plays through the desktop backend, even with the microphone muted.
  await page.evaluate(() => {
    window.speechSynthesis.getVoices = () => [];
    window.addEventListener('fixture-local-voice', event => window.spoken.push(event.detail));
  });
  await launch.click();
  await transcript.click();
  await page.getByRole('button', { name: 'Test voice' }).click();
  await dock.getByText('Reply played.', { exact: true }).waitFor();
  const typed = page.getByRole('textbox', { name: 'Message', exact: true });
  const prior = await page.evaluate(() => window.voiceFixture.calls[2].payload.clientRequestId);
  await page.evaluate(id => window.voiceFixture.answer(id, 'Earlier reply, not for this panel.'), prior);
  await typed.fill('Reply to my normal chat message.');
  await page.getByRole('button', { name: 'Send prompt' }).click();
  await page.waitForFunction(() => window.voiceFixture.calls.length === 5);
  const typedId = await page.evaluate(() => window.voiceFixture.calls[4].payload.clientRequestId);
  await page.evaluate(id => {
    window.voiceFixture.update(id, 'reasoning', 'Voice update: This fake internal event must never play.', 'reasoning');
    window.voiceFixture.update(id, 'update-one', 'Voice up');
    window.voiceFixture.update(id, 'update-one', 'date: I’ll check Odoo now.');
  }, typedId);
  await page.waitForFunction(() => window.spoken.length === 3);
  assert.equal(await page.evaluate(() => window.spoken[2]), 'I’ll check Odoo now.');
  await page.evaluate(id => {
    window.voiceFixture.update(id, 'update-two', 'Voice update: I found the latest confirmed order.');
    window.voiceFixture.update(id, 'final', 'The latest confirmed order is SO123.');
    window.voiceFixture.answer(id, 'Voice update: I’ll check Odoo now.Voice update: I found the latest confirmed order.The latest confirmed order is SO123.');
  }, typedId);
  await page.waitForFunction(() => window.spoken.length === 5);
  assert.deepEqual(await page.evaluate(() => window.spoken), ['The header is fixed.', 'Cowork voice playback is working.',
    'I’ll check Odoo now.', 'I found the latest confirmed order.', 'The latest confirmed order is SO123.']);
  assert.equal(await page.evaluate(() => window.micRequests), 1);
  await transcript.click();
  await page.setViewportSize({ width: 430, height: 780 });
  const narrow = await dock.boundingBox();
  assert.ok(narrow && narrow.x >= 0 && narrow.x + narrow.width <= 430, 'Dock fits a narrow chat without horizontal overflow');
  assert.equal(await page.getByRole('button', { name: 'End live discussion' }).isVisible(), true);
  assert.deepEqual(errors, []);
  console.log('Voice confirmation, exact replacement, public progress before completion, private event suppression, final deduplication, and microphone cleanup verified.');
} finally {
  await browser?.close();
  await server.close();
}
