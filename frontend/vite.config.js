import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // Redirect kitten-tts-js's conditional Node import to our configured browser onnxruntime-web shim
      'onnxruntime-node': path.resolve(__dirname, 'src/utils/ortShim.js'),
    },
  },
  optimizeDeps: {
    include: ['jszip', 'phonemizer'],
    exclude: ['onnxruntime-web', 'kitten-tts-js'],
  },
  worker: {
    format: 'es',
  },
});
