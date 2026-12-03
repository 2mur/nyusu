// Dedicated ES Web Worker for KittenTTS 0.8 Nano (int8, ~25MB) — Rosie voice
// Keeps ONNX WASM synthesis completely off the UI thread with fast beat-by-beat generation.

import * as ort from 'onnxruntime-web';
import { KittenTTS } from 'kitten-tts-js';

let ttsInstance = null;
let loadPromise = null;

async function ensureModel() {
  if (ttsInstance) return ttsInstance;
  if (!loadPromise) {
    loadPromise = (async () => {
      // Serve ONNX Runtime WASM locally from /ort/ so there is zero external CDN dependency
      ort.env.wasm.wasmPaths = `${self.location.origin}/ort/`;
      ort.env.wasm.numThreads =
        typeof SharedArrayBuffer !== 'undefined'
          ? Math.min(4, navigator.hardwareConcurrency || 2)
          : 1;

      self.postMessage({
        type: 'status',
        message: 'Loading KittenTTS 0.8 Nano (Rosie · ~25 MB)…',
      });

      const model = await KittenTTS.from_pretrained('KittenML/kitten-tts-nano-0.8', {
        dtype: 'q8',
      });

      ttsInstance = model;
      self.postMessage({ type: 'status', message: 'KittenTTS 0.8 Nano ready' });
      return model;
    })().catch((err) => {
      loadPromise = null;
      throw err;
    });
  }
  return loadPromise;
}

self.onmessage = async (event) => {
  const { id, type, text, voice = 'Rosie', speed = 1.0 } = event.data || {};
  if (type !== 'synthesize') return;

  try {
    const model = await ensureModel();
    self.postMessage({ type: 'status', message: `Synthesizing (${voice})…` });
    const raw = await model.generate(text, { voice, speed, clean: true });
    const pcm = raw.data instanceof Float32Array ? raw.data : new Float32Array(raw.data);
    const sampleRate = raw.sampling_rate || 24000;

    self.postMessage(
      { type: 'audio', id, audio: pcm, sampleRate },
      [pcm.buffer]
    );
  } catch (err) {
    self.postMessage({
      type: 'error',
      id,
      error: err?.message || String(err),
    });
  }
};
