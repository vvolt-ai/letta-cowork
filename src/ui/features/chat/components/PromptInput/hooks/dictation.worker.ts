import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

const model = 'onnx-community/whisper-tiny';
const revision = 'ff4177021cc41f7db950912b73ea4fdf7d01d8e7';
const modelRoot = `https://huggingface.co/${model}/resolve/${revision}/`;
const files = new Set([
  'config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json',
  'tokenizer_config.json', 'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx',
]);

env.allowLocalModels = false;
env.allowRemoteModels = true;
env.cacheKey = 'cowork-dictation-whisper-tiny-v1';
env.useWasmCache = false;
env.remotePathTemplate = `{model}/resolve/${revision}/`;
// Only pinned model assets can reach the network. Audio is passed to ONNX as
// samples, never given to fetch or a transcription API.
env.fetch = (input, init) => {
  const url = String(input);
  if (!url.startsWith(modelRoot) || !files.has(url.slice(modelRoot.length))) {
    return Promise.resolve(new Response(null, { status: 404 }));
  }
  return fetch(url, { signal: init?.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
};

type DictationInput = { samples: Float32Array; wasm: string; mjs: string; preferGpu: boolean; language: string };
let warm: Promise<AutomaticSpeechRecognitionPipeline> | undefined;

self.onmessage = async ({ data }: MessageEvent<DictationInput>) => {
  const options = env.backends.onnx.wasm!;
  options.wasmPaths = { wasm: data.wasm, mjs: data.mjs };
  options.numThreads = 1; // Electron's renderer is not cross-origin isolated.
  options.proxy = false; // Already running in a dedicated worker.
  let stage = 'model';
  try {
    const recognizer: AutomaticSpeechRecognitionPipeline = await (warm ??= pipeline(
      'automatic-speech-recognition', model,
      { revision, dtype: 'q8', device: data.preferGpu && 'gpu' in navigator ? 'webgpu' : 'wasm' },
    ));
    stage = 'recognition';
    self.postMessage({ type: 'recognizing' });
    const result = await recognizer(data.samples, { language: data.language, task: 'transcribe', chunk_length_s: 30, stride_length_s: 5 });
    self.postMessage({ type: 'transcript', text: Array.isArray(result) ? result.map(item => item.text).join(' ') : result.text });
  } catch {
    if (stage === 'model') warm = undefined;
    self.postMessage({ type: 'error', stage });
  }
};
