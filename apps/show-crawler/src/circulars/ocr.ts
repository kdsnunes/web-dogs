import { createWorker, type Worker } from 'tesseract.js';
import type { OcrEngine } from './pdf';

/** OCR em português. O primeiro uso baixa o modelo; as chamadas seguintes reaproveitam o processo. */
export async function createPortugueseOcr(): Promise<OcrEngine & { close(): Promise<void> }> {
  const worker: Worker = await createWorker('por');
  return {
    recognize: async (png) => {
      const { data } = await worker.recognize(Buffer.from(png));
      return { text: data.text, confidence: data.confidence };
    },
    close: async () => {
      await worker.terminate();
    },
  };
}
