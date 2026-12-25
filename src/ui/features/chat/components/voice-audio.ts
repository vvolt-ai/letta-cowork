export async function startVoiceAudio(options: {
  signal: AbortSignal;
  onPhase: (phase: 'Listening' | 'Transcribing') => void;
  onBackend?: (backend: 'browser' | 'whisper.cpp') => void;
  onVoiceActivity?: () => void;
  onUtterancePending?: (pending: boolean) => void;
  onTranscript: (text: string, ms: number, warm: boolean) => Promise<void>;
  onError: (message: string) => void;
  shouldPause?: () => boolean;
}) {
  const { signal } = options;
  const transcribeNative = window.electron?.transcribeVoiceClip;
  signal.throwIfAborted();
  const media = await navigator.mediaDevices.getUserMedia({ video: false, audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  let context: AudioContext | undefined, worker: Worker | undefined;
  let processor: ScriptProcessorNode | undefined;
  let timer: number | undefined, busy = false, closed = false, completed = 0;
  let queuedClip: Float32Array<ArrayBuffer> | undefined;
  let nativeId: string | undefined;
  let recorded: Float32Array[] = [], preroll: Float32Array[] = [], voiced = 0, quiet = 0, frames = 0;
  let utterancePending = false;
  const markUtterance = (pending: boolean) => {
    if (utterancePending === pending) return;
    utterancePending = pending;
    options.onUtterancePending?.(pending);
  };
  const reset = () => { recorded = []; preroll = []; voiced = 0; quiet = 0; frames = 0; };
  const stop = () => {
    if (closed) return;
    closed = true;
    queuedClip = undefined;
    signal.removeEventListener('abort', stop);
    window.clearTimeout(timer);
    worker?.terminate();
    if (nativeId) void window.electron?.closeVoiceTranscription?.(nativeId).catch(() => undefined);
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
    if (window.electron?.openVoiceTranscription && transcribeNative && window.electron.closeVoiceTranscription) {
      nativeId = crypto.randomUUID();
      try {
        const backend = await window.electron.openVoiceTranscription(nativeId);
        if (backend !== 'whisper.cpp') nativeId = undefined;
      } catch {
        fail('Could not start whisper.cpp. Run “bun run voice:prepare-whisper”, then enable the mic again.');
        return { stop };
      }
    }
    signal.throwIfAborted();
    options.onBackend?.(nativeId ? 'whisper.cpp' : 'browser');
    context = new AudioContext();
    await context.resume();
    signal.throwIfAborted();
    const sampleRate = context.sampleRate;
    processor = context.createScriptProcessor(2048, 1, 1);
    const silent = context.createGain();
    silent.gain.value = 0;
    context.createMediaStreamSource(media).connect(processor);
    processor.connect(silent).connect(context.destination);
    let startedAt = 0;
    let wasmUrl: string | undefined, mjsUrl: string | undefined;
    const finishClip = async (result: unknown) => {
      if (closed) return;
      window.clearTimeout(timer);
      const text = typeof result === 'string' ? result.trim() : '';
      try {
        if (text) await options.onTranscript(text, Math.round(performance.now() - startedAt), completed > 0);
      } catch { fail('Voice mode could not finish this utterance.'); }
      completed++;
      if (closed) return;
      const next = queuedClip;
      queuedClip = undefined;
      if (next) { transcribeClip(next); return; }
      busy = false;
      options.onPhase('Listening');
      if (!recorded.length) markUtterance(false);
    };
    const transcribeClip = (buffer: Float32Array<ArrayBuffer>) => {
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
          if (nativeId && transcribeNative) {
            try { await finishClip(await transcribeNative(nativeId, pcm)); }
            catch { fail('whisper.cpp transcription failed. You can retry the mic or continue by text.'); }
          } else {
            worker?.postMessage({ samples: pcm, wasm: wasmUrl, mjs: mjsUrl, preferGpu: false, language: 'en' }, [pcm.buffer]);
          }
        } catch { fail('Could not process microphone audio.'); }
      })();
    };
    if (!nativeId) {
      const [{ default: wasm }, { default: mjs }] = await Promise.all([
        import('onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'),
        import('onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url'),
      ]);
      if (closed) return { stop };
      wasmUrl = new URL(wasm, document.baseURI).href;
      mjsUrl = new URL(mjs, document.baseURI).href;
      worker = new Worker(new URL('./PromptInput/hooks/dictation.worker.ts', import.meta.url), { type: 'module' });
      worker.onerror = () => fail('Could not start on-device transcription.');
      worker.onmessage = ({ data }) => {
        if (closed || data?.type === 'recognizing') return;
        if (data?.type !== 'transcript') { fail('On-device transcription failed. You can continue by text.'); return; }
        void finishClip(data.text);
      };
    }
    processor.onaudioprocess = ({ inputBuffer }) => {
      if (closed) return;
      if (options.shouldPause?.()) {
        reset();
        if (!busy) markUtterance(false);
        return; // Never transcribe playback or its echo tail.
      }
      const samples = inputBuffer.getChannelData(0);
      const duration = samples.length / sampleRate;
      let squares = 0;
      for (const sample of samples) squares += sample * sample;
      const speech = Math.sqrt(squares / samples.length) >= .018;
      if (speech) options.onVoiceActivity?.();
      if (!recorded.length && !speech) {
        preroll.push(samples.slice());
        if (preroll.length > Math.ceil(.22 / duration)) preroll.shift();
        return;
      }
      if (!recorded.length) {
        markUtterance(true);
        recorded = preroll; preroll = []; frames = recorded.reduce((sum, chunk) => sum + chunk.length, 0);
      }
      recorded.push(samples.slice());
      frames += samples.length;
      if (speech) { voiced += duration; quiet = 0; } else quiet += duration;
      if (quiet < .68 && frames < sampleRate * 12) return;
      if (voiced < .18) { reset(); if (!busy) markUtterance(false); return; }
      const buffer = new Float32Array(frames);
      let index = 0;
      for (const chunk of recorded) { buffer.set(chunk, index); index += chunk.length; }
      reset();
      // Capture the next phrase while ASR works, but never send a partial
      // instruction if the local backend can't keep up with both clips.
      if (!busy) transcribeClip(buffer);
      else if (!queuedClip) queuedClip = buffer;
      else fail('Transcription fell behind. Your voice draft was not sent.');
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
