import { randomUUID } from 'node:crypto';
import type { ShowEvent } from '../core/model';
import type { Logger } from '../core/pipeline';
import { extractOfferings } from './offerings';
import { parseShowProgram } from './program';
import { readPdfFile, type OcrEngine } from './pdf';
import { fileHash, type CircularStore } from './store';

export interface CircularFile {
  url: string;
  bytes: Uint8Array;
}

export interface CircularSummary {
  read: number;
  unchanged: number;
  failed: { event: ShowEvent; error: string }[];
  offerings: number;
}

/**
 * Baixa e lê as circulares. Não avalia cães e não credita ponto: só grava o documento,
 * o texto por página e as ofertas propostas, todas pendentes de revisão.
 */
export async function collectCirculars(options: {
  events: ShowEvent[];
  read: (event: ShowEvent) => Promise<{ pageUrl: string; files: CircularFile[] }>;
  store: CircularStore;
  ocr: OcrEngine;
  log: Logger;
}): Promise<CircularSummary> {
  const summary: CircularSummary = { read: 0, unchanged: 0, failed: [], offerings: 0 };

  for (const event of options.events) {
    if (!event.hasCircular) {
      options.log.info(`  ${event.date} ${event.name}: circular não localizada na agenda.`);
      continue;
    }
    const batchId = randomUUID();
    try {
      const known = await options.store.documentHashes(event);
      const downloaded = await options.read(event);
      for (const file of downloaded.files) {
        const bytes = file.bytes.slice();
        const hash = fileHash(bytes);
        if (known.has(hash)) {
          summary.unchanged += 1;
          await options.store.save(event, {
            ...emptyRead(file, downloaded.pageUrl, batchId),
            read: { pages: [], method: 'none', status: 'incomplete', quality: '' },
          });
          // O hash já gravado só precisa mudar de lote. save() devolve unchanged e não regrava ofertas.
          options.log.info(`  ${event.date} ${event.name}: circular sem alteração (${hash.slice(0, 8)}).`);
          continue;
        }
        const read = await readPdfFile(bytes, options.ocr);
        const offerings = extractOfferings(read.pages.filter((page) => page.usable));
        const outcome = await options.store.save(event, {
          url: file.url,
          bytes,
          pageUrl: downloaded.pageUrl,
          batchId,
          read,
          offerings,
        });
        if (outcome === 'unchanged') summary.unchanged += 1;
        else summary.read += 1;
        summary.offerings += offerings.length;
        options.log.info(
          `  ${event.date} ${event.name}: ${read.quality} ${offerings.length} trecho(s) para revisão.`,
        );
        for (const offer of offerings) {
          options.log.info(
            `    p.${offer.pageNumber} [${offer.role}] ${offer.titleAsWritten}` +
              (offer.blockers.length ? ` — ${offer.blockers[0]}` : ''),
          );
        }
        const program = parseShowProgram(read.pages.filter((page) => page.usable).map((page) => page.text).join('\n'));
        if (program.length > 0) {
          options.log.info('    Programação lida na circular. Isso não é oferta de título especial:');
          for (const show of program) {
            const judges = show.judges
              .map((judge) => (judge.country ? `${judge.name} (${judge.country})` : judge.name))
              .join(', ');
            options.log.info(`    ${show.name}${judges ? ` · ${judges}` : ''}`);
          }
        }
      }
      await options.store.finishEvent(event, batchId);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      summary.failed.push({ event, error: message });
      options.log.warn(`${event.date} ${event.name} (${event.sourceEventId}): ${message}`);
      // Não troca a versão vigente: uma falha de acesso não apaga a leitura anterior
      // nem conta como "circular sem título".
      try {
        await options.store.recordFailure(event, '', message, batchId);
      } catch (recordError) {
        options.log.warn(
          `${event.sourceEventId}: a falha de leitura não pôde ser registrada (${recordError instanceof Error ? recordError.message : recordError}).`,
        );
      }
    }
  }
  return summary;
}

function emptyRead(file: CircularFile, pageUrl: string, batchId: string) {
  return { url: file.url, bytes: file.bytes, pageUrl, batchId, offerings: [] };
}
