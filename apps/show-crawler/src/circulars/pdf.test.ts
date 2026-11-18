import { describe, expect, it, vi } from 'vitest';
import { readPdf, type PageImage } from './pdf';

const pixel = (tone: number): PageImage => ({
  width: 1,
  height: 1,
  channels: 1,
  data: new Uint8ClampedArray([tone]),
});

const long = (label: string) => `${label} ${'texto da circular '.repeat(30)}`;

describe('readPdf', () => {
  it('usa o texto nativo e não chama o OCR quando a página já tem texto', async () => {
    const ocr = vi.fn();
    const read = await readPdf(new Uint8Array([1]), {
      nativePages: async () => [long('página 1'), long('página 2')],
      ocr: { recognize: ocr },
      imagesOf: async () => [pixel(0)],
    });
    expect(ocr).not.toHaveBeenCalled();
    expect(read.method).toBe('native');
    expect(read.status).toBe('extracted');
    expect(read.pages.map((p) => p.page)).toEqual([1, 2]);
  });

  it('passa a página digitalizada pelo OCR e aproveita uma leitura confiável', async () => {
    const read = await readPdf(new Uint8Array([1]), {
      nativePages: async () => ['7ª'],
      imagesOf: async () => [pixel(255)],
      ocr: { recognize: async () => ({ text: long('lido por OCR'), confidence: 92 }) },
    });
    expect(read.method).toBe('ocr');
    expect(read.status).toBe('extracted');
    expect(read.pages[0]).toMatchObject({ method: 'ocr', usable: true, confidence: 92 });
  });

  it('falha de OCR não vira conclusão de página sem conteúdo de título', async () => {
    const read = await readPdf(new Uint8Array([1]), {
      nativePages: async () => [''],
      imagesOf: async () => {
        throw new Error('render falhou');
      },
      ocr: { recognize: async () => ({ text: long('não chega a rodar'), confidence: 99 }) },
    });
    expect(read.status).toBe('incomplete');
    expect(read.pages[0]).toMatchObject({ method: 'none', usable: false });
    expect(read.quality).toMatch(/não indica ausência/);
  });

  it('cartaz com programação legível abaixo de 80 ainda é leitura aproveitável', async () => {
    const poster = [
      '3ª EXPOSIÇÃO LATINOAMERICANA',
      'Juiz: Mariano Di Chicco - ITA',
      '17ª EXPOSIÇÃO PANAMERICANA',
      'Juiz: Luiz Otávio de Novoa Cavalcante - BRA',
      'texto de apoio '.repeat(40),
    ].join('\n');
    const read = await readPdf(new Uint8Array([1]), {
      nativePages: async () => [''],
      imagesOf: async () => [pixel(0)],
      ocr: { recognize: async () => ({ text: poster, confidence: 75 }) },
    });
    expect(read.pages[0]).toMatchObject({ usable: true, confidence: 75 });
  });

  it('OCR inseguro também deixa a leitura incompleta', async () => {
    const read = await readPdf(new Uint8Array([1]), {
      nativePages: async () => ['7ª'],
      imagesOf: async () => [pixel(0)],
      ocr: { recognize: async () => ({ text: 'texto curto e torto', confidence: 61 }) },
    });
    expect(read.status).toBe('incomplete');
    expect(read.pages[0]?.usable).toBe(false);
  });
});
