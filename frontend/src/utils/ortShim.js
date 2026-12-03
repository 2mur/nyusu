// Ensures kitten-tts-js gets the exact browser onnxruntime-web instance with /ort/ WASM paths configured
import * as ort from 'onnxruntime-web';

const origin = typeof self !== 'undefined' && self.location ? self.location.origin : '';
ort.env.wasm.wasmPaths = `${origin}/ort/`;
ort.env.wasm.numThreads = 1;

export * from 'onnxruntime-web';
export default ort;
