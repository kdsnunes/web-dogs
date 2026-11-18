// Ofertas de título lidas nas circulares. A leitura propõe; um humano valida; os resultados
// só então são comparados com o que estava explícito. Homologação e pontuação de ranking
// não saem daqui.

import { normalizeKey, type PistaResult } from './pista';
import { titleCatalog } from './titleCatalog';

export type FieldStatus = 'explicit' | 'interpreted' | 'missing' | 'not_applicable';
export type OfferingRole = 'offer' | 'mention' | 'ambiguous';
export type ReviewStatus = 'pending_review' | 'approved' | 'rejected';
export type DocumentStatus = 'extracted' | 'incomplete' | 'failed';

export interface Stated {
  status: FieldStatus;
  value: string | null;
}

export interface OfferingFields {
  grantingEntity: Stated;
  country: Stated;
  location: Stated;
  shows: Stated;
  dates: Stated;
  breeds: Stated;
  classes: Stated;
  sexes: Stated;
  qualification: Stated;
  placement: Stated;
  certificates: Stated;
  combination: Stated;
  additional: Stated;
  procedure: Stated;
  referencedRegulation: Stated;
}

/** Edição dos regulamentos de título carregada no sistema (documento 12, 15/01/2026). */
export const LOADED_REGULATION_YEARS = [2026];

export type AgendaStatus =
  | 'not_located'
  | 'awaiting'
  | 'failed'
  | 'incomplete'
  | 'no_mention'
  | 'pending_review'
  | 'validated'
  | 'changed';

export const agendaStatusLabels: Record<AgendaStatus, string> = {
  not_located: 'Circular não localizada',
  awaiting: 'Circular aguardando leitura',
  failed: 'Falha ao ler a circular',
  incomplete: 'Leitura incompleta',
  no_mention: 'Sem menção identificada a título especial',
  pending_review: 'Oferta identificada, aguardando validação',
  validated: 'Oferta validada',
  changed: 'Circular alterada, aguardando nova revisão',
};

export const agendaStatusHints: Partial<Record<AgendaStatus, string>> = {
  no_mention: 'A leitura não encontrou uma oferta. Isso não confirma que o evento não oferece título.',
  incomplete: 'Parte da circular não pôde ser lida. Isso não significa ausência de título especial.',
  failed: 'A circular não pôde ser lida. Isso não significa ausência de título especial.',
};

export interface StatusDocument {
  isCurrent: boolean;
  status: DocumentStatus;
  collectedAt: string;
}

export interface StatusOffering {
  current: boolean;
  role: OfferingRole;
  reviewStatus: ReviewStatus;
}

const isProposal = (offer: StatusOffering) => offer.role === 'offer' || offer.role === 'ambiguous';

/** Estado da circular na agenda. Leitura falha não vira "evento sem título". */
export function agendaStatus(input: {
  hasCircular: boolean;
  documents: StatusDocument[];
  offerings: StatusOffering[];
}): AgendaStatus {
  const latest = [...input.documents].sort((a, b) => b.collectedAt.localeCompare(a.collectedAt))[0];
  if (!input.hasCircular && input.documents.length === 0) return 'not_located';
  if (input.documents.length === 0) return 'awaiting';

  const currentDocs = input.documents.filter((d) => d.isCurrent);
  if (latest?.status === 'failed' && currentDocs.length === 0) return 'failed';
  const currentProposals = input.offerings.filter((o) => o.current && isProposal(o));
  const pending = currentProposals.some((o) => o.reviewStatus === 'pending_review');
  const previousApproved = input.offerings.some(
    (o) => !o.current && o.role === 'offer' && o.reviewStatus === 'approved',
  );

  if (currentDocs.some((d) => d.status !== 'extracted')) {
    return pending ? 'pending_review' : 'incomplete';
  }
  if (currentProposals.length === 0) return 'no_mention';
  if (pending && previousApproved) return 'changed';
  if (pending) return 'pending_review';
  if (currentProposals.some((o) => o.reviewStatus === 'approved')) return 'validated';
  return 'no_mention';
}

/** Correspondência exata com o catálogo. Nome parecido não vira o mesmo título nem ganha ponto. */
export function suggestCatalogTitle(titleAsWritten: string): { id: string; titulo: string; pontos: number } | null {
  const key = normalizeKey(titleAsWritten);
  const hits = titleCatalog.filter((title) => normalizeKey(title.titulo) === key);
  return hits.length === 1 && hits[0] ? hits[0] : null;
}

export function regulationConflict(fields: OfferingFields): string | null {
  if (fields.referencedRegulation.status !== 'explicit' || !fields.referencedRegulation.value) return null;
  const year = Number(/20\d{2}/.exec(fields.referencedRegulation.value)?.[0]);
  if (!Number.isInteger(year)) return null;
  if (LOADED_REGULATION_YEARS.includes(year)) return null;
  return (
    `A circular cita o regulamento de ${year} e o regulamento carregado é o de ` +
    `${LOADED_REGULATION_YEARS.join(' e ')}. A conclusão automática fica bloqueada.`
  );
}

export interface OfferingView {
  id: string;
  role: OfferingRole;
  titleAsWritten: string;
  reviewStatus: ReviewStatus;
  blockers: string[];
  fields: OfferingFields;
  pageNumber: number;
  excerpt: string;
  documentStatus: DocumentStatus;
  eventDate: string;
  eventName: string;
  sourceEventId: string;
}

export interface OfferingEvaluation {
  offeringId: string;
  requirementStatus: 'insufficient' | 'not_met' | 'apparently_met';
  homologationStatus: 'not_recorded';
  rankingStatus: 'not_evaluated';
  summary: string;
  evidence: { resultId: string; showName: string; date: string; detail: string }[];
}

type Check = 'met' | 'unmet' | 'unknown';

/** A exposição do resultado é a citada na oferta. "Nacional" não casa com internacional. */
export function showMatches(showName: string, scope: string): boolean {
  if (scope === 'all') return true;
  const name = normalizeKey(showName);
  const wanted = normalizeKey(scope);
  if (!wanted) return false;
  if (wanted === 'NACIONAL') {
    return (
      name.includes('NACIONAL') &&
      !name.includes('INTERNACIONAL') &&
      !name.includes('PANAMERICANA') &&
      !name.includes('LATINOAMERICANA')
    );
  }
  return name.includes(wanted);
}

function placementMet(required: string, result: PistaResult): Check {
  if (required === '1º lugar') {
    if (!result.placement || result.placement === '---') return 'unknown';
    return result.placement.trim().startsWith('1') ? 'met' : 'unmet';
  }
  if (required === 'melhor da raça') return result.breedAwards.includes('MR') ? 'met' : 'unmet';
  return 'unknown';
}

const CLASS_GROUPS: [string, string[]][] = [
  ['INICIAL', ['INIC', 'INICIAL']],
  ['FILHOTE', ['FILH', 'FILHOTE']],
  ['JOVEM', ['JOV', 'JOVEM', 'JGRCH']],
  ['ADULTO', ['AB', 'ABERTA', 'ADULTO', 'CH', 'GRCH', 'CAMPEONATO']],
  ['VETERANO', ['VET', 'VETERANO']],
];

function classMet(required: string, actual: string | null): Check {
  if (!actual) return 'unknown';
  const req = normalizeKey(required);
  const got = normalizeKey(actual);
  const asked = CLASS_GROUPS.filter(
    ([name, codes]) => req.includes(name) || codes.some((code) => code.length > 2 && req.includes(code)),
  );
  if (asked.length === 0) return 'unknown';
  const actualGroup = CLASS_GROUPS.find(([, codes]) => codes.includes(got));
  if (!actualGroup) return 'unknown';
  return asked.some(([name]) => name === actualGroup[0]) ? 'met' : 'unmet';
}

function certificateMet(required: string, raw: string): Check {
  const wanted = required.split(',').map((code) => normalizeKey(code)).filter(Boolean);
  if (wanted.length === 0) return 'unknown';
  const tokens = (raw.toUpperCase().match(/[A-Z]+(?:-?[A-Z0-9]+)*/g) ?? []).map((token) =>
    normalizeKey(token.replace(/-?[JV]$/i, '')),
  );
  return wanted.every((code) => tokens.includes(code)) ? 'met' : 'unmet';
}

/**
 * Compara os resultados de um cão com uma oferta já validada. Cão do canil e cão de
 * terceiro passam pela mesma função. Sem revisão, ou com pendência, não há conclusão.
 */
export function evaluateOffering(offer: OfferingView, results: PistaResult[]): OfferingEvaluation | null {
  if (offer.role !== 'offer' || offer.reviewStatus !== 'approved') return null;
  if (offer.documentStatus !== 'extracted') return null;

  const conflict = regulationConflict(offer.fields);
  const blockers = conflict ? [...offer.blockers, conflict] : offer.blockers;
  if (blockers.length > 0) return null;
  if (offer.fields.shows.status !== 'explicit' || !offer.fields.shows.value) return null;

  const scope = offer.fields.shows.value;
  const applicable = results.filter((result) => showMatches(result.showName, scope));
  if (applicable.length === 0) return null;

  const checks: { result: PistaResult; outcome: Check; detail: string }[] = [];
  for (const result of applicable) {
    const parts: { outcome: Check; detail: string }[] = [];
    if (offer.fields.placement.status === 'explicit' && offer.fields.placement.value) {
      parts.push({
        outcome: placementMet(offer.fields.placement.value, result),
        detail: `${offer.fields.placement.value} em ${result.showName}`,
      });
    }
    if (offer.fields.classes.status === 'explicit' && offer.fields.classes.value) {
      parts.push({
        outcome: classMet(offer.fields.classes.value, result.classCode),
        detail: `classe ${offer.fields.classes.value}`,
      });
    }
    if (offer.fields.certificates.status === 'explicit' && offer.fields.certificates.value) {
      parts.push({
        outcome: certificateMet(offer.fields.certificates.value, result.awardsRaw),
        detail: `certificado ${offer.fields.certificates.value}`,
      });
    }
    const outcome = parts.some((part) => part.outcome === 'unknown')
      ? 'unknown'
      : parts.some((part) => part.outcome === 'unmet')
        ? 'unmet'
        : parts.length > 0
          ? 'met'
          : 'unknown';
    checks.push({ result, outcome, detail: parts.map((part) => part.detail).join(', ') });
  }

  const met = checks.filter((check) => check.outcome === 'met');
  const base = {
    offeringId: offer.id,
    homologationStatus: 'not_recorded' as const,
    rankingStatus: 'not_evaluated' as const,
  };
  if (met.length > 0) {
    return {
      ...base,
      requirementStatus: 'apparently_met',
      summary:
        'Requisitos explícitos da circular aparentemente cumpridos. Homologação não registrada e pontuação de ranking não avaliada.',
      evidence: met.map((check) => ({
        resultId: check.result.id,
        showName: check.result.showName,
        date: check.result.date,
        detail: check.detail,
      })),
    };
  }
  if (checks.some((check) => check.outcome === 'unknown')) {
    return {
      ...base,
      requirementStatus: 'insufficient',
      summary: 'Falta um dado do resultado para concluir. Não foi dado como cumprido nem como não cumprido.',
      evidence: [],
    };
  }
  return {
    ...base,
    requirementStatus: 'not_met',
    summary: 'Os resultados coletados nessa exposição não cumprem a condição explícita da circular.',
    evidence: [],
  };
}
