import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import mjs from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';

export async function startVoiceAudio(options: {
  signal: AbortSignal;
  onPhase: (phase: 'Listening' | 'Transcribing') => void;
  onTranscript: (text: string, ms: number, warm: boolean) => Promise<void>;
  onError: (message: string) => void;
  shouldPause?: () => boolean;
}) {
  const { signal } = options;
  signal.throwIfAborted();
  const media = await navigator.mediaDevices.getUserMedia({ video: false, audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  let context: AudioContext | undefined, worker: Worker | undefined;
  let processor: ScriptProcessorNode | undefined;
  let timer: number | undefined, busy = false, closed = false, completed = 0;
  let recorded: Float32Array[] = [], preroll: Float32Array[] = [], voiced = 0, quiet = 0, frames = 0;
  const reset = () => { recorded = []; preroll = []; voiced = 0; quiet = 0; frames = 0; };
  const stop = () => {
    if (closed) return;
    closed = true;
    signal.removeEventListener('abort', stop);
    window.clearTimeout(timer);
    worker?.terminate();
    processor?.disconnect();
    media.getTracks().forEach(track => track.stop());
    void context?.close().catch(() => undefined);
    reset();
  };
  const fail = (message: string) => { if (!closed) { stop(); options.onError(message); } };
  if (signal.aborted) { stop(); signal.throwIfAborted(); }
  signal.addEventListener('abort', stop, { once: true });
  media.getAudioTracks().forEach(track => track.addEventListener('ended', () => fail('The microphone disconnected.'), { once: true }));
  try {
    context = new AudioContext();
    await context.resume();
    signal.throwIfAborted();
    const sampleRate = context.sampleRate;
    processor = context.createScriptProcessor(2048, 1, 1);
    const silent = context.createGain();
    silent.gain.value = 0;
    context.createMediaStreamSource(media).connect(processor);
    processor.connect(silent).connect(context.destination);
    worker = new Worker(new URL('./PromptInput/hooks/dictation.worker.ts', import.meta.url), { type: 'module' });
    let startedAt = 0;
    worker.onerror = () => fail('Could not start on-device transcription.');
    worker.onmessage = async ({ data }) => {
      if (closed || data?.type === 'recognizing') return;
      window.clearTimeout(timer);
      if (data?.type !== 'transcript') { fail('On-device transcription failed. You can continue by text.'); return; }
      const text = typeof data.text === 'string' ? data.text.trim() : '';
      try {
        if (text) await options.onTranscript(text, Math.round(performance.now() - startedAt), completed > 0);
      } catch { fail('Voice mode could not finish this utterance.'); }
      completed++;
      if (!closed) { reset(); busy = false; options.onPhase('Listening'); }
    };
    processor.onaudioprocess = ({ inputBuffer }) => {
      if (closed || busy) return;
      if (options.shouldPause?.()) { reset(); return; } // Never transcribe playback or its echo tail.
      const samples = inputBuffer.getChannelData(0);
      const duration = samples.length / sampleRate;
      let squares = 0;
      for (const sample of samples) squares += sample * sample;
      const speech = Math.sqrt(squares / samples.length) >= .018;
      if (!recorded.length && !speech) {
        preroll.push(samples.slice());
        if (preroll.length > Math.ceil(.22 / duration)) preroll.shift();
        return;
      }
      if (!recorded.length) { recorded = preroll; preroll = []; frames = recorded.reduce((sum, chunk) => sum + chunk.length, 0); }
      recorded.push(samples.slice());
      frames += samples.length;
      if (speech) { voiced += duration; quiet = 0; } else quiet += duration;
      if (quiet < .68 && frames < sampleRate * 12) return;
      if (voiced < .18) { reset(); return; }
      const buffer = new Float32Array(frames);
      let index = 0;
      for (const chunk of recorded) { buffer.set(chunk, index); index += chunk.length; }
      reset();
      busy = true;
      options.onPhase('Transcribing');
      startedAt = performance.now();
      timer = window.setTimeout(() => fail('Transcription timed out. You can continue by text.'), 30_000);
      void (async () => {
        try {
          const offline = new OfflineAudioContext(1, Math.ceil(buffer.length * 16_000 / sampleRate), 16_000);
          const track = offline.createBuffer(1, buffer.length, sampleRate);
          track.copyToChannel(buffer, 0);
          const source = offline.createBufferSource();
          source.buffer = track;
          source.connect(offline.destination);
          source.start();
          const pcm = (await offline.startRendering()).getChannelData(0);
          if (closed) return;
          worker?.postMessage({ samples: pcm, wasm: new URL(wasm, document.baseURI).href, mjs: new URL(mjs, document.baseURI).href, preferGpu: false, language: 'en' }, [pcm.buffer]);
        } catch { fail('Could not process microphone audio.'); }
      })();
    };
    options.onPhase('Listening');
    return { stop };
  } catch (error) { stop(); throw error; }
}

type SpeechResult = 'spoken' | 'unavailable' | 'cancelled' | 'failed';

/** Only explicitly local OS voices. No hosted audio or fallback network voice. */
export async function speakReply(text: string, signal: AbortSignal, onStart?: () => void): Promise<SpeechResult> {
  const localText = text.trim().slice(0, 2400);
  if (signal.aborted) return 'cancelled';
  if (!localText) return 'unavailable';
  const engine = window.speechSynthesis;
  const findVoice = () => {
    const voices = engine?.getVoices().filter(item => item.localService) ?? [];
    return voices.find(item => item.lang.toLowerCase().startsWith('en')) ?? voices.find(item => item.default) ?? voices[0];
  };
  let voice = findVoice();
  if (!voice && engine?.addEventListener) {
    await new Promise<void>(resolve => {
      const finish = () => { window.clearTimeout(timer); engine.removeEventListener('voiceschanged', finish); signal.removeEventListener('abort', finish); resolve(); };
      const timer = window.setTimeout(finish, 600);
      engine.addEventListener('voiceschanged', finish, { once: true });
      signal.addEventListener('abort', finish, { once: true });
    });
    voice = findVoice();
  }
  if (signal.aborted) return 'cancelled';
  if (voice && typeof SpeechSynthesisUtterance !== 'undefined') {
    const selected = voice;
    const web = await new Promise<SpeechResult>(resolve => {
      const utterance = new SpeechSynthesisUtterance(localText);
      utterance.voice = selected;
      let finished = false, started = false;
      const finish = (result: SpeechResult, stop = false) => {
        if (finished) return;
        finished = true;
        window.clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        if (stop) engine.cancel();
        resolve(result);
      };
      const cancel = () => finish('cancelled', true);
      let timer = window.setTimeout(() => finish('unavailable', true), 2500);
      utterance.onstart = () => {
        if (finished) return;
        started = true;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => finish('failed', true), 150_000);
        onStart?.();
      };
      utterance.onend = () => finish('spoken');
      utterance.onerror = () => finish(started ? 'failed' : 'unavailable');
      signal.addEventListener('abort', cancel, { once: true });
      try { engine.speak(utterance); } catch { finish('unavailable'); }
    });
    if (web !== 'unavailable') return web; // Don't repeat an already audible reply after a failure.
  }
  const native = window.electron?.speakLocalVoice;
  if (signal.aborted) return 'cancelled';
  if (!native) return 'unavailable';
  const id = crypto.randomUUID();
  const stop = () => { void window.electron.stopLocalVoice?.(id).catch(() => {}); };
  signal.addEventListener('abort', stop, { once: true });
  try {
    const result = await native(id, localText);
    return signal.aborted ? 'cancelled' : result;
  } catch { return signal.aborted ? 'cancelled' : 'failed'; }
  finally { signal.removeEventListener('abort', stop); }
}
