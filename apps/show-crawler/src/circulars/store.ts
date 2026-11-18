import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ShowEvent } from '../core/model';
import type { DraftOffering } from './offerings';
import { EXTRACTOR_VERSION } from './offerings';
import type { PdfRead } from './pdf';

const BUCKET = 'crawl-documents';

export interface StoredFile {
  url: string;
  bytes: Uint8Array;
  pageUrl: string;
  batchId: string;
  read: PdfRead;
  offerings: DraftOffering[];
}

/** Gravação das circulares. A leitura do que já existe acontece mesmo na simulação. */
export interface CircularStore {
  setCircularFlags(events: ShowEvent[]): Promise<void>;
  documentHashes(event: ShowEvent): Promise<Set<string>>;
  save(event: ShowEvent, file: StoredFile): Promise<'stored' | 'unchanged'>;
  recordFailure(event: ShowEvent, pageUrl: string, message: string, batchId: string): Promise<void>;
  finishEvent(event: ShowEvent, batchId: string): Promise<void>;
}

export function fileHash(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function explain(error: { message: string }): Error {
  if (/has_circular|crawl_documents|schema cache|crawl-documents/i.test(error.message)) {
    return new Error(
      'Falta aplicar a migração 0013_circulars.sql no Supabase (SQL Editor) antes de coletar circulares.',
    );
  }
  return new Error(error.message);
}

export class SupabaseCircularStore implements CircularStore {
  constructor(private readonly db: SupabaseClient) {}

  async setCircularFlags(events: ShowEvent[]): Promise<void> {
    for (const event of events) {
      const { error } = await this.db
        .from('crawl_events')
        .update({ has_circular: event.hasCircular })
        .eq('source', event.source)
        .eq('source_event_id', event.sourceEventId);
      if (error) throw explain(error);
    }
  }

  async documentHashes(event: ShowEvent): Promise<Set<string>> {
    const eventId = await this.eventId(event);
    const { data, error } = await this.db
      .from('crawl_documents')
      .select('content_hash')
      .eq('event_id', eventId);
    if (error) throw explain(error);
    return new Set((data ?? []).map((row) => (row as { content_hash: string }).content_hash));
  }

  async save(event: ShowEvent, file: StoredFile): Promise<'stored' | 'unchanged'> {
    const eventId = await this.eventId(event);
    const hash = fileHash(file.bytes);
    const { data: existing, error: lookupError } = await this.db
      .from('crawl_documents')
      .select('id')
      .eq('event_id', eventId)
      .eq('content_hash', hash)
      .maybeSingle();
    if (lookupError) throw explain(lookupError);
    if (existing) {
      const { error } = await this.db
        .from('crawl_documents')
        .update({ batch_id: file.batchId, collected_at: new Date().toISOString() })
        .eq('id', (existing as { id: string }).id);
      if (error) throw explain(error);
      return 'unchanged';
    }

    const version = (await this.nextVersion(eventId));
    const path = `${event.source}/${event.sourceEventId}/${hash}.pdf`;
    const { error: uploadError } = await this.db.storage.from(BUCKET).upload(path, Buffer.from(file.bytes), {
      contentType: 'application/pdf',
      upsert: true,
    });
    if (uploadError) throw explain(uploadError);

    const unusable = file.read.pages.filter((p) => !p.usable).length;
    const { data: inserted, error: insertError } = await this.db
      .from('crawl_documents')
      .insert({
        event_id: eventId,
        url: file.url,
        page_url: file.pageUrl,
        content_hash: hash,
        byte_size: file.bytes.length,
        storage_path: path,
        version,
        is_current: true,
        batch_id: file.batchId,
        extraction_method: file.read.method,
        status: file.read.status,
        error: null,
        quality: file.read.quality,
        page_count: file.read.pages.length,
        unusable_pages: unusable,
      })
      .select('id')
      .single();
    if (insertError) throw explain(insertError);
    const documentId = (inserted as { id: string }).id;

    if (file.read.pages.length > 0) {
      const { error: pagesError } = await this.db.from('crawl_document_pages').insert(
        file.read.pages.map((p) => ({
          document_id: documentId,
          page_number: p.page,
          text_content: p.text,
          method: p.method,
          usable: p.usable,
          confidence: p.confidence,
        })),
      );
      if (pagesError) throw explain(pagesError);
    }

    if (file.offerings.length > 0) {
      const { error: offersError } = await this.db.from('crawl_title_offerings').insert(
        file.offerings.map((offer) => ({
          document_id: documentId,
          event_id: eventId,
          offering_key: offer.offeringKey,
          role: offer.role,
          title_as_written: offer.titleAsWritten,
          page_number: offer.pageNumber,
          excerpt: offer.excerpt,
          fields: offer.fields,
          blockers: offer.blockers,
          extractor_version: EXTRACTOR_VERSION,
        })),
      );
      if (offersError) throw explain(offersError);
    }
    return 'stored';
  }

  async recordFailure(event: ShowEvent, pageUrl: string, message: string, batchId: string): Promise<void> {
    const eventId = await this.eventId(event);
    const { error } = await this.db.from('crawl_documents').upsert(
      {
        event_id: eventId,
        url: pageUrl,
        page_url: pageUrl,
        content_hash: 'failed',
        byte_size: 0,
        storage_path: null,
        version: 0,
        is_current: false,
        batch_id: batchId,
        extraction_method: 'none',
        status: 'failed',
        error: message,
        quality: 'O documento não pôde ser lido. Isso não indica ausência de títulos.',
        page_count: 0,
        unusable_pages: 0,
        collected_at: new Date().toISOString(),
      },
      { onConflict: 'event_id,content_hash' },
    );
    if (error) throw explain(error);
  }

  async finishEvent(event: ShowEvent, batchId: string): Promise<void> {
    const eventId = await this.eventId(event);
    const { error: clearError } = await this.db
      .from('crawl_documents')
      .update({ is_current: false })
      .eq('event_id', eventId)
      .neq('batch_id', batchId);
    if (clearError) throw explain(clearError);
    const { error: markError } = await this.db
      .from('crawl_documents')
      .update({ is_current: true })
      .eq('event_id', eventId)
      .eq('batch_id', batchId);
    if (markError) throw explain(markError);
  }

  private async eventId(event: ShowEvent): Promise<string> {
    const { data, error } = await this.db
      .from('crawl_events')
      .select('id')
      .eq('source', event.source)
      .eq('source_event_id', event.sourceEventId)
      .maybeSingle();
    if (error) throw explain(error);
    if (!data) {
      throw new Error(
        `O evento ${event.sourceEventId} não está no calendário gravado. Rode antes: npm run crawl -- events --year ${event.date.slice(0, 4)}`,
      );
    }
    return (data as { id: string }).id;
  }

  private async nextVersion(eventId: string): Promise<number> {
    const { data, error } = await this.db
      .from('crawl_documents')
      .select('version')
      .eq('event_id', eventId)
      .order('version', { ascending: false })
      .limit(1);
    if (error) throw explain(error);
    const current = (data?.[0] as { version: number } | undefined)?.version ?? 0;
    return current + 1;
  }
}

/** Destino só em memória, para simular a leitura sem o banco. */
export class MemoryCircularStore implements CircularStore {
  private readonly hashes = new Map<string, Set<string>>();

  async setCircularFlags(): Promise<void> {}

  async documentHashes(event: ShowEvent): Promise<Set<string>> {
    return new Set(this.hashes.get(event.sourceEventId) ?? []);
  }

  async save(event: ShowEvent, file: StoredFile): Promise<'stored' | 'unchanged'> {
    const hash = fileHash(file.bytes);
    const known = this.hashes.get(event.sourceEventId) ?? new Set<string>();
    this.hashes.set(event.sourceEventId, known);
    if (known.has(hash)) return 'unchanged';
    known.add(hash);
    return 'stored';
  }

  async recordFailure(): Promise<void> {}

  async finishEvent(): Promise<void> {}
}

/** Simulação: consulta o que já foi gravado, mas não escreve nem envia arquivo. */
export function dryRunStore(store: CircularStore): CircularStore {
  return {
    setCircularFlags: async () => undefined,
    documentHashes: (event) => store.documentHashes(event),
    save: async () => 'stored',
    recordFailure: async () => undefined,
    finishEvent: async () => undefined,
  };
}
