// Lê um PDF de circular página por página. Texto nativo primeiro; página que veio como
// imagem passa por OCR. Leitura curta, OCR inseguro ou falha de OCR deixam a página
// inutilizável — e isso não significa que a circular não oferece títulos.

import { createCanvas } from '@napi-rs/canvas';
import { extractImages, extractText, getDocumentProxy } from 'unpdf';

const NATIVE_MIN_CHARS = 200;
const OCR_MIN_CHARS = 400;
const OCR_MIN_CONFIDENCE = 80;

export interface PdfPage {
  page: number;
  text: string;
  method: 'native' | 'ocr' | 'none';
  usable: boolean;
  confidence: number | null;
}

export interface PdfRead {
  pages: PdfPage[];
  method: 'native' | 'ocr' | 'mixed' | 'none';
  status: 'extracted' | 'incomplete';
  quality: string;
}

export interface PageImage {
  width: number;
  height: number;
  channels: 1 | 3 | 4;
  data: Uint8ClampedArray;
}

export interface OcrEngine {
  recognize(png: Uint8Array): Promise<{ text: string; confidence: number }>;
}

export interface PdfReaderDeps {
  nativePages(bytes: Uint8Array): Promise<string[]>;
  imagesOf?(bytes: Uint8Array, page: number): Promise<PageImage[]>;
  ocr?: OcrEngine;
}

export function imageToPng(image: PageImage): Uint8Array {
  const canvas = createCanvas(image.width, image.height);
  const ctx = canvas.getContext('2d');
  const rgba = ctx.createImageData(image.width, image.height);
  const src = image.data;
  const dst = rgba.data;
  if (image.channels === 4) {
    dst.set(src);
  } else if (image.channels === 3) {
    for (let i = 0, j = 0; i < src.length; i += 3, j += 4) {
      dst[j] = src[i] ?? 0;
      dst[j + 1] = src[i + 1] ?? 0;
      dst[j + 2] = src[i + 2] ?? 0;
      dst[j + 3] = 255;
    }
  } else {
    for (let i = 0, j = 0; i < src.length; i += 1, j += 4) {
      const tone = src[i] ?? 0;
      dst[j] = tone;
      dst[j + 1] = tone;
      dst[j + 2] = tone;
      dst[j + 3] = 255;
    }
  }
  ctx.putImageData(rgba, 0, 0);
  return new Uint8Array(canvas.toBuffer('image/png'));
}

/** Lê as páginas. `ocr` só é chamado para página sem texto nativo aproveitável. */
export async function readPdf(bytes: Uint8Array, deps: PdfReaderDeps): Promise<PdfRead> {
  const native = await deps.nativePages(bytes);
  const pages: PdfPage[] = [];

  for (let index = 0; index < native.length; index += 1) {
    const page = index + 1;
    const text = (native[index] ?? '').trim();
    if (text.length >= NATIVE_MIN_CHARS) {
      pages.push({ page, text, method: 'native', usable: true, confidence: null });
      continue;
    }

    if (!deps.ocr || !deps.imagesOf) {
      pages.push({ page, text, method: 'none', usable: false, confidence: null });
      continue;
    }

    try {
      const images = await deps.imagesOf(bytes, page);
      if (images.length === 0) {
        pages.push({ page, text, method: 'none', usable: false, confidence: null });
        continue;
      }
      const parts: string[] = [];
      let confidence = 100;
      for (const image of images) {
        const recognized = await deps.ocr.recognize(imageToPng(image));
        parts.push(recognized.text.trim());
        confidence = Math.min(confidence, recognized.confidence);
      }
      const ocrText = parts.filter(Boolean).join('\n\n');
      const usable = ocrIsUsable(ocrText, confidence);
      pages.push({ page, text: ocrText || text, method: 'ocr', usable, confidence });
    } catch {
      // Falha de OCR é falha de leitura, nunca "página sem título".
      pages.push({ page, text, method: 'none', usable: false, confidence: null });
    }
  }

  return summarize(pages);
}

function summarize(pages: PdfPage[]): PdfRead {
  const used = new Set(pages.map((p) => p.method).filter((m) => m !== 'none'));
  const method = used.size === 0 ? 'none' : used.size > 1 ? 'mixed' : ([...used][0] ?? 'none');
  const unusable = pages.filter((p) => !p.usable).length;
  const status = pages.length > 0 && unusable === 0 ? 'extracted' : 'incomplete';
  const usableCount = pages.length - unusable;
  const quality =
    pages.length === 0
      ? 'PDF sem páginas.'
      : unusable === 0
        ? `${pages.length} página(s) com leitura aproveitável.`
        : `${pages.length} página(s); ${usableCount} com leitura aproveitável; ${unusable} sem leitura confiável. Isso não indica ausência de títulos.`;
  return { pages, method, status, quality };
}

/**
 * Texto longo e com exposições/juízes identificáveis continua aproveitável abaixo de 80.
 * Cartaz decorado costuma ficar entre 70 e 80 mesmo quando a programação foi lida.
 */
export function ocrIsUsable(text: string, confidence: number): boolean {
  if (text.length < OCR_MIN_CHARS) return false;
  if (confidence >= OCR_MIN_CONFIDENCE) return true;
  if (confidence < 70) return false;
  const shows = text.match(/exposi[cç][aã]o/gi)?.length ?? 0;
  const judges = text.match(/ju[ií]za?\s*:/gi)?.length ?? 0;
  return shows >= 2 && judges >= 1;
}

/** Leitura real: texto nativo com unpdf e, nas páginas-imagem, as figuras embutidas. */
export async function readPdfFile(bytes: Uint8Array, ocr?: OcrEngine): Promise<PdfRead> {
  // unpdf transfere o buffer e o deixa com tamanho zero. A cópia é o que segue para o arquivo gravado.
  const doc = await getDocumentProxy(bytes.slice());
  return readPdf(bytes, {
    nativePages: async () => (await extractText(doc, { mergePages: false })).text,
    imagesOf: async (_bytes, page) => extractImages(doc, page),
    ocr,
  });
}
