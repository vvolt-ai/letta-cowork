import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
const useNative = process.env.VOICE_TEST_NATIVE === '1';
let browser;
try {
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1220, height: 800 } });
  const errors = [];
  const browserAsrRequests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (/dictation\.worker|ort-wasm|@huggingface_transformers/.test(request.url())) browserAsrRequests.push(request.url()); });
  await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
  await page.addInitScript(() => {
    const realWorker = window.Worker;
    window.spoken = [];
    window.micRequests = 0;
    window.Worker = class extends realWorker {
      constructor(url, options) {
        super(String(url).includes('dictation.worker') ? URL.createObjectURL(new Blob([
          `let i=0; self.onmessage=()=>{const j=i++;setTimeout(()=>self.postMessage({type:'transcript',text:['Build the sidebar.','Use dark mode.','Check it on mobile.','Fix only the header.','Keep this unsent.'][j]}),j===0?1500:0);}`,
        ], { type: 'text/javascript' })) : url, options);
      }
    };
    navigator.mediaDevices.getUserMedia = async () => {
      window.micRequests++;
      const context = new AudioContext();
      const destination = context.createMediaStreamDestination();
      window.playVoiceClip = () => {
        const oscillator = context.createOscillator();
        const level = context.createGain();
        oscillator.connect(level).connect(destination);
        level.gain.value = .25;
        const start = context.currentTime + .1;
        oscillator.start(start);
        oscillator.stop(start + .4);
        return performance.now();
      };
      window.voiceTrack = destination.stream.getAudioTracks()[0];
      return destination.stream;
    };
    const engine = window.speechSynthesis;
    engine.getVoices = () => [{ localService:true, lang:'en-US' }];
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    engine.speak = utterance => { window.spoken.push(utterance.text); queueMicrotask(() => utterance.onend?.()); };
    engine.cancel = () => {};
  });
  await page.goto(`${origin}/test/voice-mode.fixture.html${useNative ? '?native' : ''}`);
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
  await dock.getByText('Listening', { exact: true }).waitFor();
  await page.evaluate(() => window.playVoiceClip());
  await dock.getByText('Transcribing', { exact: true }).waitFor();
  await page.evaluate(() => window.playVoiceClip());
  await page.waitForFunction(() => document.querySelector('[aria-label="Voice instruction"]').value === 'Build the sidebar. Use dark mode.');
  assert.deepEqual(await page.evaluate(() => window.voiceFixture.calls), []);
  assert.equal(await transcript.getAttribute('aria-expanded'), 'false');
  assert.equal(await draft.isVisible(), false);
  assert.equal(await dock.getByTestId('voice-transcript-preview').textContent(), 'Build the sidebar. Use dark mode.');
  const cancelSend = dock.getByRole('button', { name: 'Cancel auto-send' });
  const sendNow = dock.getByRole('button', { name: 'Send now', exact: true });
  const countdown = dock.getByRole('timer');
  assert.equal(await cancelSend.isVisible(), true);
  const compact = await dock.boundingBox();
  assert.ok(compact && compact.height < 110, 'Dock is compact when transcript is closed');
  if (process.env.VOICE_MODE_SCREENSHOT) await page.screenshot({ path: process.env.VOICE_MODE_SCREENSHOT });
  await countdown.getByText('Sending in 2s', { exact: true }).waitFor();
  const moreSpeechAt = await page.evaluate(() => window.playVoiceClip());
  await countdown.waitFor({ state: 'hidden' });
  assert.equal(await sendNow.isVisible(), false, 'Cannot send a partial draft during transcription');
  await page.waitForFunction(() => document.querySelector('[aria-label="Voice instruction"]').value === 'Build the sidebar. Use dark mode. Check it on mobile.');
  assert.deepEqual(await page.evaluate(() => window.voiceFixture.calls), []);
  await countdown.getByText('Sending in 3s', { exact: true }).waitFor();
  await countdown.getByText('Sending in 1s', { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.voiceFixture.calls), []);
  await page.waitForFunction(() => window.voiceFixture.calls.length === 1);
  await countdown.waitFor({ state: 'hidden' });
  assert.ok(await page.evaluate(at => performance.now() - at >= 5_400, moreSpeechAt), 'More speech resets the five-second silence window');
  const first = await page.evaluate(() => window.voiceFixture.calls[0]);
  assert.equal(first.type, 'session.start');
  assert.equal(first.payload.prompt, 'Build the sidebar. Use dark mode. Check it on mobile.');
  assert.equal(first.payload.voiceProgress, true);
  assert.equal(first.payload.agentId, 'agent-fixture');
  assert.equal(await page.getByRole('textbox', { name: 'Message', exact: true }).inputValue(), 'Unrelated typed draft');

  const replacementSpeechAt = await page.evaluate(() => window.playVoiceClip());
  await sendNow.click();
  await page.waitForFunction(() => window.voiceFixture.calls.length === 2);
  assert.ok(await page.evaluate(at => performance.now() - at < 5_400, replacementSpeechAt), 'Send now skips the silence deadline');
  await countdown.waitFor({ state: 'hidden' });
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

  // Playback temporarily pauses capture to reject its own audio.
  await dock.getByText('Listening', { exact: true }).waitFor();
  await page.evaluate(async () => { await new Promise(resolve => setTimeout(resolve, 450)); window.playVoiceClip(); });
  await page.waitForFunction(() => document.querySelector('[aria-label="Voice instruction"]').value === 'Keep this unsent.');
  await cancelSend.click();
  await dock.getByText('Not sent', { exact: true }).waitFor();
  assert.equal(await countdown.isVisible(), false);
  assert.equal(await sendNow.isVisible(), false);
  await assert.rejects(page.waitForFunction(() => window.voiceFixture.calls.length > 2, {}, { timeout: 5_100 }), /Timeout/);
  assert.equal(await draft.inputValue(), 'Keep this unsent.');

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
  if (useNative) {
    assert.deepEqual(browserAsrRequests, [], 'Native capture does not load the browser worker or WASM assets');
    assert.deepEqual(await page.evaluate(() => window.voiceFixture.native), { active: undefined, clips: 5 });
  }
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
  console.log('Five-second voice auto-send, visible countdown, silence reset, cancellation, exact replacement, spoken progress, and microphone cleanup verified.');
} finally {
  await browser?.close();
  await server.close();
}
