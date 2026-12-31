// Copies the OCR engine and English data into public/ so the app serves them itself.
import { copyFileSync, mkdirSync } from 'node:fs';

const out = 'public/tesseract/v7';
mkdirSync(out, { recursive: true });

const files = [
  'tesseract.js/dist/worker.min.js',
  // One of these is picked according to what the device's CPU supports.
  'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js',
  '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
];
for (const file of files) copyFileSync(`node_modules/${file}`, `${out}/${file.split('/').pop()}`);
