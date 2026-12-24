import wasmAsset from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import wasmFactory from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';

function recognize(samples: Float32Array, language: string, signal: AbortSignal, onRecognizing: () => void, preferGpu: boolean) {
  return new Promise<string>((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL('./dictation.worker.ts', import.meta.url), { type: 'module' });
    const timeout = window.setTimeout(() => finish(() => reject(Error('Transcription timed out. Try a shorter recording.'))), 180_000);
    const onAbort = () => finish(() => reject(signal.reason));
    function finish(result: () => void) {
      window.clearTimeout(timeout);
      signal.removeEventListener('abort', onAbort);
      worker.terminate();
      result();
    }
    signal.addEventListener('abort', onAbort, { once: true });
    worker.onmessage = ({ data }) => {
      if (data?.type === 'recognizing') onRecognizing();
      if (data?.type === 'transcript' && typeof data.text === 'string') finish(() => resolve(data.text.trim()));
      if (data?.type === 'error') finish(() => reject(Error(data.stage === 'model'
        ? 'Could not load the speech model. The first use needs an internet connection.'
        : 'Could not transcribe this recording.')));
    };
    worker.onerror = () => finish(() => reject(Error('Could not start on-device transcription.')));
    try {
      // Keep the source samples for a possible CPU fallback.
      const copy = samples.slice();
      worker.postMessage({ samples: copy, wasm: new URL(wasmAsset, document.baseURI).href,
        mjs: new URL(wasmFactory, document.baseURI).href, preferGpu, language }, [copy.buffer]);
    } catch (error) { finish(() => reject(error)); }
  });
}

const sampleRate = 16_000;

export async function decodeDictationAudio(recording: Blob) {
  const context = new OfflineAudioContext(1, 1, sampleRate);
  const decoded = await context.decodeAudioData(await recording.arrayBuffer());
  if (!decoded.length || decoded.duration > 62) throw Error('Recording is empty or too long.');
  const mono = new Float32Array(decoded.length);
  for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
    const input = decoded.getChannelData(channel);
    for (let i = 0; i < mono.length; i++) mono[i] += input[i] / decoded.numberOfChannels;
  }
  return mono;
}

export async function transcribeDictation(samples: Float32Array, language: string, signal: AbortSignal, onRecognizing: () => void) {
  if ('gpu' in navigator) {
    try { return await recognize(samples, language, signal, onRecognizing, true); }
    catch { signal.throwIfAborted(); }
  }
  return recognize(samples, language, signal, onRecognizing, false);
}
