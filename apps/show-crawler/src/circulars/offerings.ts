// Lê o texto de uma circular e propõe ofertas de título. O texto é dado documental:
// nada daqui é executado, e campo que o documento não afirma fica "missing" — nunca
// um valor presumido. A proposta só passa a valer para avaliação depois da revisão humana.

import { createHash } from 'node:crypto';
import { normalizeKey } from '../core/text';

export const EXTRACTOR_VERSION = 'circular-v1';

export type FieldStatus = 'explicit' | 'interpreted' | 'missing' | 'not_applicable';
export type OfferingRole = 'offer' | 'mention' | 'ambiguous';

export interface Stated {
  status: FieldStatus;
  value: string | null;
}

export interface OfferingFields {
  grantingEntity: Stated;
  country: Stated;
  location: Stated;
  /** "all" ou um tipo de exposição (internacional, panamericana, ...). */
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

export interface DraftOffering {
  offeringKey: string;
  role: OfferingRole;
  titleAsWritten: string;
  pageNumber: number;
  excerpt: string;
  fields: OfferingFields;
  blockers: string[];
}

export interface TextPage {
  page: number;
  text: string;
  /** Página cuja leitura não é confiável: o texto pode ser usado como pista, não como prova de ausência. */
  usable: boolean;
}

const missing = (): Stated => ({ status: 'missing', value: null });
const explicit = (value: string): Stated => ({ status: 'explicit', value });
const notApplicable = (): Stated => ({ status: 'not_applicable', value: null });

const OFFER =
  /ser[aá]\s+(?:oferecid|disputad|concedid|outorgad)|t[ií]tulo\s+em\s+disputa|receber[aá]\s+o\s+t[ií]tulo|concede(?:-se)?\s+o\s+t[ií]tulo/i;
const MENTION =
  /requisito\s+para\s+(?:a\s+)?inscri|condi[cç][aã]o\s+de\s+inscri|somente\s+(?:para\s+)?c[aã]es\s+(?:que\s+sejam|com\s+o\s+t[ií]tulo)|necess[aá]rio\s+ser\s+campe/i;
const DEFERS = /conforme\s+(?:o\s+)?regulamento|nos\s+termos\s+do\s+regulamento|segundo\s+o\s+regulamento/i;

/** Quebra o texto em trechos. A página de origem acompanha cada um. */
function blocks(page: TextPage): { page: number; text: string }[] {
  return page.text
    .split(/\n\s*\n/)
    .map((part) => part.replace(/[ \t]+/g, ' ').replace(/\n/g, ' ').trim())
    .filter((text) => text.length >= 25)
    .map((text) => ({ page: page.page, text }));
}

function titleAsWritten(text: string): string | null {
  const quoted = /[“"]([^”"]{3,80})[”"]/.exec(text);
  if (quoted?.[1] && /campe|t[ií]tulo/i.test(quoted[1])) return quoted[1].trim();
  const named = /t[ií]tulo\s+de\s+([^,.;:]{3,80})/i.exec(text);
  if (named?.[1]) return named[1].split(/\s+(?:ao|à|para o)\s+/i)[0]?.trim() ?? null;
  const champion =
    /campe[aã]o\s+(?:da|do|de|internacional|nacional|pan-?americano|latino-?americano)\s+[^,.;]{0,40}/i.exec(
      text,
    );
  return champion?.[0]?.trim() ?? null;
}

/** Tipos de exposição citados, do mais específico ao mais curto (para "nacional" não casar dentro de "internacional"). */
const SHOW_KINDS: [string, string][] = [
  ['PANAMERICANA', 'panamericana'],
  ['LATINOAMERICANA', 'latinoamericana'],
  ['INTERNACIONAL', 'internacional'],
  ['ESPECIALIZADA', 'especializada'],
  ['NACIONAL', 'nacional'],
];

function showsOf(text: string): Stated {
  if (/todas\s+as\s+exposi/i.test(text)) return explicit('all');
  let rest = normalizeKey(text);
  const hits: string[] = [];
  for (const [token, value] of SHOW_KINDS) {
    if (rest.includes(token)) {
      hits.push(value);
      rest = rest.replaceAll(token, ' ');
    }
  }
  if (hits.length === 1) return explicit(hits[0] ?? '');
  if (hits.length > 1) return { status: 'interpreted', value: hits.join(', ') };
  return missing();
}

function placementOf(text: string): Stated {
  if (/1\s*[ºo°]\s*lugar|primeiro\s+lugar/i.test(text)) return explicit('1º lugar');
  if (/melhor\s+da\s+ra[cç]a/i.test(text)) return explicit('melhor da raça');
  if (/melhor\s+da\s+exposi/i.test(text)) return explicit('melhor da exposição');
  return missing();
}

function classesOf(text: string): Stated {
  const named = /classes?\s+(?:de\s+)?([A-Za-zÀ-ú /]{3,40}?)(?:\s+com|\s+que|,|\.)/i.exec(text);
  if (named?.[1]) return explicit(named[1].trim());
  return missing();
}

function certificatesOf(text: string): Stated {
  if (/sem\s+exig[eê]ncia\s+de\s+certificado/i.test(text)) return notApplicable();
  const asks = /mediante|com\s+o\s+certificado|portador|que\s+tenha\s+obtido/i.test(text);
  if (!asks) return missing();
  const codes = [
    ...text.matchAll(/\b(CACIB|CACPAB|CACLAB|CAC|CCJ|CCF|CCI|CGC)(?:-?[JV])?\b/gi),
  ].map((m) => (m[0] ?? '').toUpperCase());
  return codes.length > 0 ? explicit([...new Set(codes)].join(', ')) : missing();
}

function combinationOf(text: string): Stated {
  const found =
    /(\d+|dois|duas|tr[eê]s)\s+(?:resultados|certificados|vit[oó]rias)/i.exec(text);
  return found?.[0] ? explicit(found[0]) : notApplicable();
}

function regulationOf(text: string): Stated {
  if (!DEFERS.test(text)) return missing();
  const year = /regulamento[\s\S]{0,40}?(20\d{2})/i.exec(text)?.[1];
  return explicit(year ? `regulamento ${year}` : 'regulamento citado, sem ano');
}

function fieldsFrom(text: string): OfferingFields {
  return {
    grantingEntity: missing(),
    country: missing(),
    location: missing(),
    shows: showsOf(text),
    dates: missing(),
    breeds: missing(),
    classes: classesOf(text),
    sexes: missing(),
    qualification: /qualifica[cç][aã]o\s+m[ií]nima\s+([^,.;]{3,30})/i.exec(text)?.[1]
      ? explicit(/qualifica[cç][aã]o\s+m[ií]nima\s+([^,.;]{3,30})/i.exec(text)?.[1]?.trim() ?? '')
      : missing(),
    placement: placementOf(text),
    certificates: certificatesOf(text),
    combination: combinationOf(text),
    additional: missing(),
    procedure: missing(),
    referencedRegulation: regulationOf(text),
  };
}

function blockersFor(role: OfferingRole, title: string | null, fields: OfferingFields): string[] {
  const blockers: string[] = [];
  if (!title) blockers.push('A denominação do título não ficou explícita no trecho.');
  if (role === 'ambiguous') {
    blockers.push('O trecho não distingue uma oferta de título de uma menção informativa.');
  }
  if (fields.shows.status === 'missing') {
    blockers.push('A circular não diz em qual exposição o título é concedido.');
  }
  if (fields.shows.status === 'interpreted') {
    blockers.push('O trecho cita mais de um tipo de exposição; o julgamento não fica determinado.');
  }
  const hasCondition =
    fields.placement.status === 'explicit' ||
    fields.classes.status === 'explicit' ||
    fields.certificates.status === 'explicit';
  if (fields.referencedRegulation.status === 'explicit' && !hasCondition) {
    blockers.push('As condições foram remetidas a outro regulamento, que não está neste documento.');
  }
  if (!hasCondition && fields.referencedRegulation.status !== 'explicit') {
    blockers.push('A circular não informa a condição de conquista (colocação, classe ou certificado).');
  }
  if (fields.combination.status === 'explicit') {
    blockers.push('A circular pede uma combinação de resultados; a avaliação automática não cobre isso.');
  }
  return blockers;
}

function roleOf(text: string): OfferingRole | null {
  const offer = OFFER.test(text);
  const mention = MENTION.test(text);
  if (offer && mention) return 'ambiguous';
  if (mention) return 'mention';
  if (offer) return 'offer';
  // Falar em título sem dizer que ele é oferecido aqui não é oferta nem silêncio.
  if (/\bt[ií]tulos?\b/i.test(text)) return 'ambiguous';
  return null;
}

export function offeringKey(role: OfferingRole, title: string, page: number, shows: string | null): string {
  return createHash('sha256')
    .update(`${role}|${normalizeKey(title)}|${page}|${shows ?? ''}`)
    .digest('hex')
    .slice(0, 20);
}

/**
 * Propõe ofertas a partir do texto. Não atribui título do catálogo nem pontuação:
 * nomes parecidos não são unificados aqui. O mesmo texto produz as mesmas chaves.
 */
export function extractOfferings(pages: TextPage[]): DraftOffering[] {
  const drafts: DraftOffering[] = [];
  const seen = new Set<string>();
  for (const page of pages) {
    for (const block of blocks(page)) {
      const role = roleOf(block.text);
      if (!role) continue;
      const title = titleAsWritten(block.text);
      const fields = fieldsFrom(block.text);
      const key = offeringKey(role, title ?? block.text.slice(0, 80), page.page, fields.shows.value);
      if (seen.has(key)) continue;
      seen.add(key);
      drafts.push({
        offeringKey: key,
        role,
        titleAsWritten: title ?? 'Título não nomeado no trecho',
        pageNumber: page.page,
        excerpt: block.text.slice(0, 600),
        fields,
        blockers: blockersFor(role, title, fields),
      });
    }
  }
  return drafts;
}
