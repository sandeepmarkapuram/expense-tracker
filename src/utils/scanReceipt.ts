// AI vision when the user has added a key, else (or after it fails) on-device OCR with Tesseract.
import { isValidDate } from '../lib/dates';
import { aiJson, visionAttempts, type AiConfig, type Attempt } from './aiProvider';
import { parseReceipt, type Receipt } from './receiptParser';

// Served by this app (see scripts/copy-ocr-assets.mjs), so no CDN is involved.
const OCR_PATH = '/tesseract/v7';

/** Upright JPEG no larger than 2000px, which is enough for OCR and quick to upload. */
async function prepare(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error('This image could not be opened. Try a JPEG or PNG photo.');
  });
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

function toReceipt(data: Record<string, unknown>): Receipt | null {
  const merchant = typeof data.merchant === 'string' ? data.merchant.trim().slice(0, 80) : '';
  const date = typeof data.date === 'string' && isValidDate(data.date) ? data.date : undefined;
  const total = Math.round(Number(data.total) * 100) / 100;
  if (!merchant && !date && !(total > 0)) return null;
  return { particulars: merchant || undefined, date, amount: total > 0 ? total : undefined };
}

function readWithAi(canvas: HTMLCanvasElement, attempts: Attempt[]) {
  return aiJson(
    attempts,
    'Read this bill or payment screenshot. Give the merchant name, the bill date as YYYY-MM-DD (the image uses day-first dates) and the total amount payable. Omit anything not visible.',
    {
      type: 'OBJECT',
      properties: { merchant: { type: 'STRING' }, date: { type: 'STRING' }, total: { type: 'NUMBER' } },
    },
    toReceipt,
    { mimeType: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.85).split(',')[1] },
  );
}

async function readWithTesseract(canvas: HTMLCanvasElement, onProgress: (fraction: number) => void): Promise<Receipt> {
  const { createWorker } = await import('tesseract.js');
  let fail: (reason: Error) => void = () => {};
  const failed = new Promise<never>((_, reject) => (fail = reject));
  const starting = createWorker('eng', 1, {
    workerPath: `${OCR_PATH}/worker.min.js`,
    corePath: OCR_PATH,
    langPath: OCR_PATH,
    logger: (m) => m.status === 'recognizing text' && onProgress(m.progress),
    errorHandler: () => fail(new Error('Could not read the image. The scanner needs one online use before it works offline.')),
  });
  try {
    // A failed download would otherwise leave the promise pending for ever.
    const worker = await Promise.race([starting, failed]);
    const { data } = await Promise.race([worker.recognize(canvas), failed]);
    return parseReceipt(data.text);
  } finally {
    starting.then((worker) => worker.terminate()).catch(() => {});
  }
}

export async function scanReceipt(
  file: File,
  ai: AiConfig,
  onProgress: (fraction: number) => void,
): Promise<{ receipt: Receipt; warning?: string }> {
  const canvas = await prepare(file);
  let warning: string | undefined;
  const attempts = visionAttempts(ai);
  if (attempts.length > 0) {
    const { value, failure } = await readWithAi(canvas, attempts);
    if (value) return { receipt: value };
    warning = `${failure} Used on-device OCR.`;
  }
  return { receipt: await readWithTesseract(canvas, onProgress), warning };
}
