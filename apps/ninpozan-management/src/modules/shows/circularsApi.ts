import { supabase } from '@/lib/supabase';
import type { DocumentStatus, OfferingFields, OfferingRole, ReviewStatus } from './circulars';

export interface CircularDocumentRow {
  id: string;
  eventId: string;
  sourceEventId: string;
  status: DocumentStatus;
  isCurrent: boolean;
  version: number;
  storagePath: string | null;
  collectedAt: string;
  quality: string;
  error: string | null;
  extractionMethod: string;
}

export interface CircularOfferingRow {
  id: string;
  eventId: string;
  documentId: string;
  sourceEventId: string;
  eventName: string;
  eventDate: string;
  role: OfferingRole;
  titleAsWritten: string;
  pageNumber: number;
  excerpt: string;
  fields: OfferingFields;
  blockers: string[];
  reviewStatus: ReviewStatus;
  extractorVersion: string;
  documentStatus: DocumentStatus;
  documentIsCurrent: boolean;
}

export interface CircularFlag {
  sourceEventId: string;
  hasCircular: boolean;
}

export interface CircularPageRow {
  documentId: string;
  sourceEventId: string;
  pageNumber: number;
  text: string;
  usable: boolean;
  documentIsCurrent: boolean;
}

export interface CircularOverview {
  unavailable: boolean;
  flags: CircularFlag[];
  documents: CircularDocumentRow[];
  offerings: CircularOfferingRow[];
  pages: CircularPageRow[];
}

const empty: CircularOverview = { unavailable: false, flags: [], documents: [], offerings: [], pages: [] };

function missingSchema(message: string): boolean {
  return /has_circular|crawl_documents|crawl_title_offerings|schema cache/i.test(message);
}

interface FlagRow {
  id: string;
  source_event_id: string;
  has_circular: boolean;
  name: string;
  event_date: string;
}

/** Circulares, documentos e ofertas de um ano. `unavailable` quando a migração 0013 ainda não rodou. */
export async function listCircularOverview(year: number): Promise<CircularOverview> {
  const flags = await supabase
    .from('crawl_events')
    .select('id, source_event_id, has_circular, name, event_date')
    .gte('event_date', `${year}-01-01`)
    .lt('event_date', `${year + 1}-01-01`);
  if (flags.error) {
    if (missingSchema(flags.error.message)) return { ...empty, unavailable: true };
    throw flags.error;
  }
  const events = (flags.data ?? []) as FlagRow[];
  if (events.length === 0) return empty;

  const ids = events.map((event) => event.id);
  const byId = new Map(events.map((event) => [event.id, event]));
  const [documents, offerings] = await Promise.all([
    supabase
      .from('crawl_documents')
      .select('id, event_id, status, is_current, version, storage_path, collected_at, quality, error, extraction_method')
      .in('event_id', ids),
    supabase
      .from('crawl_title_offerings')
      .select(
        'id, event_id, document_id, role, title_as_written, page_number, excerpt, fields, blockers, review_status, extractor_version',
      )
      .in('event_id', ids),
  ]);
  if (documents.error) throw documents.error;
  if (offerings.error) throw offerings.error;

  const documentStatus = new Map<string, { status: DocumentStatus; isCurrent: boolean }>();
  const documentRows: CircularDocumentRow[] = ((documents.data ?? []) as Record<string, unknown>[]).map((row) => {
    const event = byId.get(String(row.event_id));
    const mapped: CircularDocumentRow = {
      id: String(row.id),
      eventId: String(row.event_id),
      sourceEventId: event?.source_event_id ?? '',
      status: row.status as DocumentStatus,
      isCurrent: Boolean(row.is_current),
      version: Number(row.version),
      storagePath: (row.storage_path as string | null) ?? null,
      collectedAt: String(row.collected_at),
      quality: String(row.quality ?? ''),
      error: (row.error as string | null) ?? null,
      extractionMethod: String(row.extraction_method),
    };
    documentStatus.set(mapped.id, { status: mapped.status, isCurrent: mapped.isCurrent });
    return mapped;
  });

  const offeringRows: CircularOfferingRow[] = ((offerings.data ?? []) as Record<string, unknown>[]).map((row) => {
    const event = byId.get(String(row.event_id));
    const document = documentStatus.get(String(row.document_id));
    return {
      id: String(row.id),
      eventId: String(row.event_id),
      documentId: String(row.document_id),
      sourceEventId: event?.source_event_id ?? '',
      eventName: event?.name ?? '',
      eventDate: event?.event_date ?? '',
      role: row.role as OfferingRole,
      titleAsWritten: String(row.title_as_written),
      pageNumber: Number(row.page_number),
      excerpt: String(row.excerpt),
      fields: row.fields as OfferingFields,
      blockers: (row.blockers as string[]) ?? [],
      reviewStatus: row.review_status as ReviewStatus,
      extractorVersion: String(row.extractor_version),
      documentStatus: document?.status ?? 'incomplete',
      documentIsCurrent: document?.isCurrent ?? false,
    };
  });

  const currentIds = documentRows.filter((document) => document.isCurrent).map((document) => document.id);
  const byDocument = new Map(documentRows.map((document) => [document.id, document]));
  let pageRows: CircularPageRow[] = [];
  if (currentIds.length > 0) {
    const pages = await supabase
      .from('crawl_document_pages')
      .select('document_id, page_number, text_content, usable')
      .in('document_id', currentIds);
    if (pages.error) throw pages.error;
    pageRows = ((pages.data ?? []) as Record<string, unknown>[]).map((row) => {
      const document = byDocument.get(String(row.document_id));
      return {
        documentId: String(row.document_id),
        sourceEventId: document?.sourceEventId ?? '',
        pageNumber: Number(row.page_number),
        text: String(row.text_content ?? ''),
        usable: Boolean(row.usable),
        documentIsCurrent: document?.isCurrent ?? false,
      };
    });
  }

  return {
    unavailable: false,
    flags: events.map((event) => ({ sourceEventId: event.source_event_id, hasCircular: event.has_circular })),
    documents: documentRows,
    offerings: offeringRows,
    pages: pageRows,
  };
}

export async function reviewOffering(offeringId: string, action: 'approved' | 'rejected', note: string): Promise<void> {
  const { error } = await supabase.rpc('review_crawl_offering', {
    p_offering: offeringId,
    p_action: action,
    p_note: note,
  });
  if (error) throw error;
}

/** Link temporário para abrir o PDF guardado. */
export async function circularPdfUrl(storagePath: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from('crawl-documents').createSignedUrl(storagePath, 3600);
  if (error) return null;
  return data?.signedUrl ?? null;
}
