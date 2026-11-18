import { useMemo, useState } from 'react';
import { FileText } from 'lucide-react';
import { Button } from '@/components/ui';
import { useCircularOverview, useReviewOffering } from './hooks';
import {
  agendaStatus,
  agendaStatusHints,
  agendaStatusLabels,
  evaluateOffering,
  regulationConflict,
  suggestCatalogTitle,
} from './circulars';
import { circularPdfUrl, type CircularOfferingRow, type CircularOverview } from './circularsApi';
import { parseShowProgram, type ProgramShow } from './showProgram';
import type { PistaResult } from './pista';

const fieldLabels: Record<string, string> = {
  shows: 'Exposição',
  classes: 'Classe',
  placement: 'Colocação',
  certificates: 'Certificado',
  qualification: 'Qualificação',
  referencedRegulation: 'Regulamento citado',
  combination: 'Combinação',
};

const statusLabels: Record<string, string> = {
  explicit: 'explícito',
  interpreted: 'interpretação',
  missing: 'não informado',
  not_applicable: 'não aplicável',
};

/** Fila de leitura das circulares do ano: o que foi encontrado e o que espera revisão. */
export function CircularQueue({ year }: { year: number }) {
  const overview = useCircularOverview(year);
  const review = useReviewOffering();
  const [openPdf, setOpenPdf] = useState<string | null>(null);

  const queue = useMemo(() => {
    const data = overview.data;
    if (!data || data.unavailable) return [];
    return data.offerings.filter(
      (offer) => offer.documentIsCurrent && offer.reviewStatus === 'pending_review',
    );
  }, [overview.data]);

  if (overview.isLoading) return null;
  if (!overview.data) return null;

  if (overview.data.unavailable) {
    return (
      <div className="mb-4 rounded-xl border border-amber-300/50 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        As circulares ainda não estão no banco. Aplique a migração{' '}
        <strong>0013_circulars.sql</strong> no Supabase e rode o coletor com{' '}
        <strong>
          npm run crawl -- circulars --year {year} --from {year}-01-01
        </strong>
        .
      </div>
    );
  }

  const attention = overview.data.flags.filter((flag) => {
    const documents = overview.data?.documents.filter((d) => d.sourceEventId === flag.sourceEventId) ?? [];
    const offerings = overview.data?.offerings.filter((o) => o.sourceEventId === flag.sourceEventId) ?? [];
    const status = agendaStatus({
      hasCircular: flag.hasCircular,
      documents: documents.map((d) => ({ isCurrent: d.isCurrent, status: d.status, collectedAt: d.collectedAt })),
      offerings: offerings.map((o) => ({
        current: o.documentIsCurrent,
        role: o.role,
        reviewStatus: o.reviewStatus,
      })),
    });
    return status === 'failed' || status === 'incomplete' || status === 'changed' || status === 'pending_review';
  }).length;

  if (queue.length === 0 && attention === 0) return null;

  async function openDocument(offer: CircularOfferingRow) {
    const path = overview.data?.documents.find((d) => d.id === offer.documentId)?.storagePath;
    if (!path) return;
    setOpenPdf(offer.id);
    const url = await circularPdfUrl(path);
    setOpenPdf(null);
    if (url) window.open(url, '_blank', 'noopener');
  }

  return (
    <div className="mb-4 rounded-2xl border border-black/5 bg-paper-card p-4 shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <FileText size={16} className="text-ink-soft" />
        <h2 className="text-sm font-semibold text-ink">Circulares para revisão</h2>
        <span className="text-xs text-ink-muted">{queue.length} trecho(s) aguardando validação</span>
      </div>
      <p className="mb-3 text-xs text-ink-muted">
        Aprovar confirma a leitura. Não homologa o título e não soma ponto de ranking. Campo não
        informado continua não informado.
      </p>
      {queue.length === 0 && (
        <p className="text-sm text-ink-soft">
          Nenhum trecho novo. Há {attention} evento(s) com leitura incompleta, falha ou circular alterada.
        </p>
      )}
      <ul className="space-y-3">
        {queue.map((offer) => (
          <OfferingCard
            key={offer.id}
            offer={offer}
            pending={review.isPending}
            opening={openPdf === offer.id}
            onOpen={() => void openDocument(offer)}
            onReview={(action, note) => review.mutate({ offeringId: offer.id, action, note })}
          />
        ))}
      </ul>
    </div>
  );
}

function OfferingCard({
  offer,
  pending,
  opening,
  onOpen,
  onReview,
}: {
  offer: CircularOfferingRow;
  pending: boolean;
  opening: boolean;
  onOpen: () => void;
  onReview: (action: 'approved' | 'rejected', note: string) => void;
}) {
  const [note, setNote] = useState('');
  const suggestion = suggestCatalogTitle(offer.titleAsWritten);
  const conflict = regulationConflict(offer.fields);
  return (
    <li className="rounded-xl border border-black/5 bg-paper-alt/40 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-ink">
            {offer.titleAsWritten}{' '}
            <span className="font-normal text-ink-muted">
              · {offer.role === 'offer' ? 'oferta' : offer.role === 'mention' ? 'menção' : 'ambíguo'} · p.{' '}
              {offer.pageNumber}
            </span>
          </p>
          <p className="text-xs text-ink-muted">
            {offer.eventDate.split('-').reverse().join('/')} · {offer.eventName}
          </p>
        </div>
        <button
          type="button"
          className="text-xs font-medium text-brand hover:underline disabled:opacity-50"
          disabled={opening}
          onClick={onOpen}
        >
          Abrir PDF
        </button>
      </div>
      <p className="mt-2 rounded-lg bg-white px-3 py-2 text-sm text-ink-soft">{offer.excerpt}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {Object.entries(fieldLabels).map(([key, label]) => {
          const field = offer.fields[key as keyof typeof offer.fields];
          if (!field) return null;
          return (
            <span key={key} className="rounded-md bg-white px-1.5 py-0.5 text-xs text-ink-soft">
              {label}: {field.value ?? statusLabels[field.status]}{' '}
              <span className="text-ink-muted">({statusLabels[field.status]})</span>
            </span>
          );
        })}
      </div>
      {suggestion ? (
        <p className="mt-2 text-xs text-ink-soft">
          Correspondência exata no catálogo: {suggestion.titulo} ({suggestion.pontos} pts, se elegível no ranking —
          isso não é concedido aqui).
        </p>
      ) : (
        <p className="mt-2 text-xs text-ink-muted">Sem correspondência exata no catálogo. Nenhum ponto foi atribuído.</p>
      )}
      {[...offer.blockers, conflict].filter(Boolean).map((blocker) => (
        <p key={blocker} className="mt-1 text-xs text-amber-800">
          {blocker}
        </p>
      ))}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Nota da revisão (opcional)"
          className="min-w-48 flex-1 rounded-lg border border-black/10 bg-white px-3 py-1.5 text-sm outline-none focus:border-brand"
        />
        <Button disabled={pending} onClick={() => onReview('approved', note)}>
          Aprovar leitura
        </Button>
        <Button variant="ghost" className="border border-black/10" disabled={pending} onClick={() => onReview('rejected', note)}>
          Rejeitar
        </Button>
      </div>
    </li>
  );
}

/** Exposições citadas na circular vigente. Não são ofertas de título. */
export function circularProgram(data: CircularOverview | undefined, sourceEventId: string): ProgramShow[] {
  if (!data || data.unavailable) return [];
  const text = data.pages
    .filter((page) => page.sourceEventId === sourceEventId && page.documentIsCurrent && page.usable)
    .sort((a, b) => a.pageNumber - b.pageNumber)
    .map((page) => page.text)
    .join('\n');
  return parseShowProgram(text);
}

/** Rótulo curto da circular de um evento, para a linha da agenda. */
export function circularLabel(
  data: CircularOverview | undefined,
  sourceEventId: string,
): { label: string; hint?: string } | null {
  if (!data || data.unavailable) return null;
  const looked = data.flags.some((item) => item.hasCircular) || data.documents.length > 0;
  const flag = data.flags.find((item) => item.sourceEventId === sourceEventId);
  const documents = data.documents.filter((d) => d.sourceEventId === sourceEventId);
  const offerings = data.offerings.filter((o) => o.sourceEventId === sourceEventId);
  if (!flag && documents.length === 0) return null;
  const status = agendaStatus({
    hasCircular: flag?.hasCircular ?? documents.length > 0,
    documents: documents.map((d) => ({ isCurrent: d.isCurrent, status: d.status, collectedAt: d.collectedAt })),
    offerings: offerings.map((o) => ({
      current: o.documentIsCurrent,
      role: o.role,
      reviewStatus: o.reviewStatus,
    })),
  });
  if (status === 'not_located' && !looked) return null;
  return { label: agendaStatusLabels[status], hint: agendaStatusHints[status] };
}

/** Oportunidades e conclusões de circular para um cão. A regra é a mesma para qualquer cão. */
export function DogCircularNotes({ year, results }: { year: number; results: PistaResult[] }) {
  const overview = useCircularOverview(year);
  const today = new Date().toISOString().slice(0, 10);
  if (!overview.data || overview.data.unavailable) return null;

  const current = overview.data.offerings.filter((offer) => offer.documentIsCurrent && offer.role === 'offer');
  const notes: string[] = [];
  for (const offer of current) {
    if (offer.eventDate >= today && offer.reviewStatus !== 'rejected') {
      notes.push(
        `${offer.eventDate.split('-').reverse().join('/')} ${offer.eventName}: oportunidade “${offer.titleAsWritten}”. Não é inscrição nem conquista.`,
      );
    }
    const evaluation = evaluateOffering(offer, results);
    if (!evaluation) continue;
    const when = evaluation.evidence[0];
    notes.push(
      when
        ? `${when.date.split('-').reverse().join('/')} ${when.showName}: ${evaluation.summary}`
        : evaluation.summary,
    );
  }
  if (notes.length === 0) return null;
  return (
    <div className="mt-3 rounded-xl border border-black/5 bg-white px-3 py-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Circulares</p>
      <ul className="mt-1 space-y-1">
        {notes.slice(0, 6).map((note) => (
          <li key={note} className="text-xs text-ink-soft">
            {note}
          </li>
        ))}
      </ul>
    </div>
  );
}
