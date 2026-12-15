// Motor de requisitos em pista: a partir dos certificados coletados, calcula quanto falta
// para cada título (documento 12, edição 2026). É a primeira das três contabilidades da
// especificação — não confundir com pontos do ranking de criadores nem com homologação.
//
// Princípios (docs/especificacao_e_funcional_pontuacao_ranking.md, seções 6 a 8):
//   * nada é estimado: reserva não é certificado, CGC sem pontuação publicada não soma,
//     CCJ não vira CAC, colocação na classe não gera pontos;
//   * o que a fonte não informa (país do árbitro) fica como "a confirmar", nunca como
//     cumprido ou não cumprido;
//   * rotas alternativas são avaliadas inteiras, sem somar meia rota de cada uma.

import { addMonths, format, parseISO } from 'date-fns';
import { compareResults, normalizeKey, type PistaResult } from './pista';

export type Sex = 'M' | 'F';

export type CertKind =
  | 'CCI'
  | 'CCF'
  | 'CCJ'
  | 'CCV'
  | 'CAC'
  | 'CGC'
  | 'CGCJ'
  | 'CACPAB'
  | 'CACPABJ'
  | 'CACPABV'
  | 'CACLAB'
  | 'CACLABJ'
  | 'CACLABV'
  | 'CACIB'
  | 'CACIBJ'
  | 'CACIBV';

export const certLabels: Record<CertKind, string> = {
  CCI: 'CCI',
  CCF: 'CCF',
  CCJ: 'CCJ',
  CCV: 'CCV',
  CAC: 'CAC',
  CGC: 'CGC',
  CGCJ: 'CGC-J',
  CACPAB: 'CACPAB',
  CACPABJ: 'CACPAB-J',
  CACPABV: 'CACPAB-V',
  CACLAB: 'CACLAB',
  CACLABJ: 'CACLAB-J',
  CACLABV: 'CACLAB-V',
  CACIB: 'CACIB',
  CACIBJ: 'CACIB-J',
  CACIBV: 'CACIB-V',
};

const CERT_KINDS = new Set<string>(Object.keys(certLabels));

/** Códigos publicados que não são certificado nem reserva (ex.: "N/C"). */
const NOT_A_CERTIFICATE = new Set(['NC']);

// ---------------------------------------------------------------------------
// Certificados
// ---------------------------------------------------------------------------

export interface Certificate {
  kind: CertKind;
  /** Pontos efetivamente publicados (CGC e CGC-J); null quando a fonte não traz. */
  points: number | null;
  resultId: string;
  date: string;
  judge: string | null;
  judgeKey: string | null;
}

export interface CertificateLedger {
  certificates: Certificate[];
  /** Reservas (RES.CACIB etc.): não contam enquanto não houver conversão oficial. */
  reserves: { code: string; resultId: string; date: string }[];
  /** Códigos que o sistema não reconhece — precisam aparecer na tela, não sumir. */
  unknownCodes: string[];
}

export function readCertificates(results: PistaResult[]): CertificateLedger {
  const certificates: Certificate[] = [];
  const reserves: CertificateLedger['reserves'] = [];
  const unknown = new Set<string>();

  for (const result of results) {
    const seen = new Set<CertKind>();
    for (const award of result.awards) {
      const key = normalizeKey(award.code);
      if (!key || NOT_A_CERTIFICATE.has(key)) continue;
      if (key.startsWith('RES')) {
        reserves.push({ code: award.code, resultId: result.id, date: result.date });
        continue;
      }
      if (!CERT_KINDS.has(key)) {
        unknown.add(award.code);
        continue;
      }
      const kind = key as CertKind;
      // Um julgamento concede no máximo um certificado de cada tipo ao mesmo cão.
      if (seen.has(kind)) continue;
      seen.add(kind);
      certificates.push({
        kind,
        points: award.points,
        resultId: result.id,
        date: result.date,
        judge: result.judge,
        judgeKey: result.judge ? normalizeKey(result.judge) || null : null,
      });
    }
  }
  return { certificates, reserves, unknownCodes: [...unknown].sort() };
}

export interface CertTally {
  kind: CertKind;
  count: number;
  judges: number;
  /** Soma dos pontos publicados; null para certificados que não têm pontuação. */
  points: number | null;
}

/** Totais por tipo de certificado, na ordem em que os tipos são declarados. */
export function tallyCertificates(certificates: Certificate[]): CertTally[] {
  const tallies: CertTally[] = [];
  for (const kind of Object.keys(certLabels) as CertKind[]) {
    const ofKind = certificates.filter((c) => c.kind === kind);
    if (ofKind.length === 0) continue;
    const withPoints = ofKind.filter((c) => c.points !== null);
    tallies.push({
      kind,
      count: ofKind.length,
      judges: distinctJudges(ofKind),
      points: withPoints.length > 0 ? withPoints.reduce((sum, c) => sum + (c.points ?? 0), 0) : null,
    });
  }
  return tallies;
}

function distinctJudges(certificates: Certificate[]): number {
  return new Set(certificates.map((c) => c.judgeKey).filter(Boolean)).size;
}

// ---------------------------------------------------------------------------
// Regras dos títulos
// ---------------------------------------------------------------------------

type BySex = Record<Sex, number>;
const both = (n: number): BySex => ({ M: n, F: n });

type WinAward = 'MR' | 'MJ';
const winLabels: Record<WinAward, string> = {
  MR: 'Melhor da Raça',
  MJ: 'Melhor Jovem da Raça',
};

type Rule =
  /** Quantidade de certificados; com `distinctJudges`, cada árbitro contribui com um só. */
  | { type: 'count'; cert: CertKind; required: BySex; distinctJudges: boolean }
  /** Soma de pontos; `fixedPoints` quando o valor é da regra e não do certificado. */
  | { type: 'points'; cert: CertKind; required: BySex; fixedPoints?: number; distinctJudges?: boolean }
  /** Mínimo de árbitros diferentes entre os certificados do tipo. */
  | { type: 'judges'; cert: CertKind; min: number }
  /** Vitórias de raça sob árbitros diferentes, obtidas na etapa (junto com `stageCert`). */
  | { type: 'wins'; award: WinAward; required: number; stageCert: CertKind }
  /** Filiação dos árbitros (não brasileiros ou países diferentes): a fonte não informa. */
  | { type: 'judgeOrigin'; mode: 'foreign' | 'countries'; min: number };

export type Stage = 'inicial' | 'filhote' | 'jovem' | 'adulto' | 'veterano';

interface RouteDef {
  id: string;
  label: string;
  rules: Rule[];
}

interface TrackDef {
  /** ID do título no catálogo de pontos (titleCatalog.ts). */
  titleId: string;
  stage: Stage;
  /** Título que precisa estar concedido antes. */
  prerequisite?: string;
  /** Só valem certificados posteriores ao título anterior (grandes pan-americanos). */
  newCertificatesOnly?: boolean;
  /** Classes de inscrição que pressupõem este título já concedido. */
  impliedByClasses?: string[];
  routes: RouteDef[];
  /** Regra ainda sem validação: mostra o acumulado, mas não dá veredito. */
  verdictBlocked?: string;
  reference: string;
}

const T = {
  INICIAL: 'CBKC_RANK_2026_02',
  FILHOTE: 'CBKC_RANK_2026_03',
  JOVEM: 'CBKC_RANK_2026_04',
  GRANDE_JOVEM: 'CBKC_RANK_2026_08',
  NACIONAL: 'CBKC_RANK_2026_06',
  GRANDE_NACIONAL: 'CBKC_RANK_2026_09',
  VETERANO: 'CBKC_RANK_2026_05',
  PAN_JOVEM: 'CBKC_RANK_2026_15',
  GRANDE_PAN_JOVEM: 'CBKC_RANK_2026_18',
  PAN: 'CBKC_RANK_2026_16',
  GRANDE_PAN: 'CBKC_RANK_2026_19',
  PAN_VETERANO: 'CBKC_RANK_2026_17',
  GRANDE_PAN_VETERANO: 'CBKC_RANK_2026_20',
  LATINO_JOVEM: 'CBKC_RANK_2026_21',
  LATINO: 'CBKC_RANK_2026_22',
  LATINO_VETERANO: 'CBKC_RANK_2026_23',
  INTERNACIONAL_JOVEM: 'CBKC_RANK_2026_33',
  INTERNACIONAL: 'CBKC_RANK_2026_34',
  INTERNACIONAL_VETERANO: 'CBKC_RANK_2026_36',
} as const;

export const trackTitleIds = T;

const single = (rules: Rule[]): RouteDef[] => [{ id: 'padrao', label: 'Rota padrão', rules }];
const series = (cert: CertKind, required: BySex): Rule => ({
  type: 'count',
  cert,
  required,
  distinctJudges: true,
});

/**
 * Regras do documento 12 (títulos, 15/01/2026). A ordem importa: um título vem sempre
 * depois do seu pré-requisito.
 */
const TRACKS: TrackDef[] = [
  // Nacionais
  { titleId: T.INICIAL, stage: 'inicial', reference: 'arts. 7–10', routes: single([series('CCI', both(2))]) },
  { titleId: T.FILHOTE, stage: 'filhote', reference: 'arts. 11–14', routes: single([series('CCF', both(3))]) },
  {
    titleId: T.JOVEM,
    stage: 'jovem',
    reference: 'arts. 15–18',
    impliedByClasses: ['JCH', 'JGRCH'],
    routes: single([series('CCJ', both(4))]),
  },
  {
    titleId: T.GRANDE_JOVEM,
    stage: 'jovem',
    reference: 'arts. 19–23',
    prerequisite: T.JOVEM,
    impliedByClasses: ['JGRCH'],
    routes: [
      {
        id: 'padrao',
        label: 'Rota padrão',
        rules: [
          { type: 'points', cert: 'CGCJ', required: { M: 50, F: 30 } },
          { type: 'judges', cert: 'CGCJ', min: 5 },
          { type: 'wins', award: 'MJ', required: 2, stageCert: 'CGCJ' },
        ],
      },
      {
        id: 'alternativa',
        label: 'Rota alternativa (sem as vitórias)',
        rules: [
          { type: 'points', cert: 'CGCJ', required: { M: 100, F: 60 } },
          { type: 'judges', cert: 'CGCJ', min: 5 },
        ],
      },
    ],
  },
  {
    titleId: T.NACIONAL,
    stage: 'adulto',
    reference: 'arts. 24–27',
    impliedByClasses: ['CH', 'GRCH'],
    routes: [
      {
        id: 'padrao',
        label: 'Rota padrão',
        rules: [
          series('CAC', { M: 7, F: 5 }),
          { type: 'wins', award: 'MR', required: 1, stageCert: 'CAC' },
        ],
      },
      {
        id: 'alternativa',
        label: 'Rota alternativa (sem Melhor da Raça)',
        rules: [series('CAC', { M: 14, F: 10 })],
      },
    ],
  },
  {
    titleId: T.GRANDE_NACIONAL,
    stage: 'adulto',
    reference: 'arts. 28–32',
    prerequisite: T.NACIONAL,
    impliedByClasses: ['GRCH'],
    routes: [
      {
        id: 'padrao',
        label: 'Rota padrão',
        rules: [
          { type: 'points', cert: 'CGC', required: { M: 70, F: 50 } },
          { type: 'judges', cert: 'CGC', min: 5 },
          { type: 'wins', award: 'MR', required: 2, stageCert: 'CGC' },
        ],
      },
      {
        id: 'alternativa',
        label: 'Rota alternativa (sem as vitórias)',
        rules: [
          { type: 'points', cert: 'CGC', required: { M: 140, F: 100 } },
          { type: 'judges', cert: 'CGC', min: 5 },
        ],
      },
    ],
  },
  { titleId: T.VETERANO, stage: 'veterano', reference: 'arts. 33–36', routes: single([series('CCV', both(3))]) },

  // Pan-americanos
  {
    titleId: T.PAN_JOVEM,
    stage: 'jovem',
    reference: 'arts. 37–40',
    routes: single([
      series('CACPABJ', { M: 4, F: 3 }),
      { type: 'judgeOrigin', mode: 'foreign', min: 1 },
    ]),
  },
  {
    titleId: T.GRANDE_PAN_JOVEM,
    stage: 'jovem',
    reference: 'arts. 41–43',
    prerequisite: T.PAN_JOVEM,
    newCertificatesOnly: true,
    routes: single([
      series('CACPABJ', { M: 7, F: 5 }),
      { type: 'judgeOrigin', mode: 'foreign', min: 2 },
    ]),
  },
  {
    titleId: T.PAN,
    stage: 'adulto',
    reference: 'arts. 44–47',
    routes: single([
      series('CACPAB', { M: 5, F: 4 }),
      { type: 'judgeOrigin', mode: 'foreign', min: 1 },
    ]),
  },
  {
    titleId: T.GRANDE_PAN,
    stage: 'adulto',
    reference: 'arts. 48–50',
    prerequisite: T.PAN,
    newCertificatesOnly: true,
    routes: single([
      series('CACPAB', { M: 10, F: 8 }),
      { type: 'judgeOrigin', mode: 'foreign', min: 3 },
    ]),
  },
  {
    titleId: T.PAN_VETERANO,
    stage: 'veterano',
    reference: 'arts. 51–54',
    routes: single([series('CACPABV', both(3)), { type: 'judgeOrigin', mode: 'foreign', min: 1 }]),
  },
  {
    titleId: T.GRANDE_PAN_VETERANO,
    stage: 'veterano',
    reference: 'arts. 55–57',
    prerequisite: T.PAN_VETERANO,
    newCertificatesOnly: true,
    routes: single([series('CACPABV', both(4)), { type: 'judgeOrigin', mode: 'foreign', min: 1 }]),
  },

  // Latino-americanos
  { titleId: T.LATINO_JOVEM, stage: 'jovem', reference: 'arts. 58–61', routes: single([series('CACLABJ', both(3))]) },
  {
    titleId: T.LATINO,
    stage: 'adulto',
    reference: 'arts. 62–68',
    routes: single([
      // Certificado usual vale 5; o da exposição anual SICALAM vale 10, mas a fonte não
      // identifica qual é a anual — por isso todos contam 5 (nunca a mais).
      { type: 'points', cert: 'CACLAB', required: both(25), fixedPoints: 5, distinctJudges: true },
      { type: 'judgeOrigin', mode: 'countries', min: 2 },
    ]),
  },
  {
    titleId: T.LATINO_VETERANO,
    stage: 'veterano',
    reference: 'arts. 69–72',
    routes: single([
      { type: 'count', cert: 'CACLABV', required: both(4), distinctJudges: false },
      { type: 'judges', cert: 'CACLABV', min: 3 },
    ]),
  },

  // Internacionais
  {
    titleId: T.INTERNACIONAL_JOVEM,
    stage: 'jovem',
    reference: 'art. 73',
    routes: single([series('CACIBJ', both(3)), { type: 'judgeOrigin', mode: 'countries', min: 3 }]),
  },
  {
    titleId: T.INTERNACIONAL,
    stage: 'adulto',
    reference: 'art. 77',
    verdictBlocked:
      'A regra do C.I.B. para o Brasil ainda depende de validação (exceção FCI e intervalo mínimo entre os CACIB).',
    routes: single([series('CACIB', both(4)), { type: 'judgeOrigin', mode: 'countries', min: 4 }]),
  },
  {
    titleId: T.INTERNACIONAL_VETERANO,
    stage: 'veterano',
    reference: 'art. 81',
    routes: single([series('CACIBV', both(3)), { type: 'judgeOrigin', mode: 'countries', min: 3 }]),
  },
];

// ---------------------------------------------------------------------------
// Resultado da avaliação
// ---------------------------------------------------------------------------

export type ReqStatus = 'PASS' | 'FAIL' | 'UNKNOWN';

export interface RequirementProgress {
  type: Rule['type'];
  label: string;
  required: number;
  achieved: number;
  missing: number;
  status: ReqStatus;
  /** O que falta, em uma frase curta; vazio quando o requisito está cumprido. */
  missingText: string;
  note?: string;
}

export interface RouteProgress {
  id: string;
  label: string;
  status: ReqStatus;
  requirements: RequirementProgress[];
  /** Frase com tudo o que falta na rota. */
  missingText: string;
}

export type TrackState =
  /** Homologação registrada no sistema: é o que vale, com ou sem resultados coletados. */
  | 'HOMOLOGATED'
  /** O cão já compete em classe que pressupõe o título. */
  | 'GRANTED_BY_CLASS'
  /** Uma rota inteira está cumprida com os resultados coletados. */
  | 'COMPLETE'
  /** As contagens fecham, mas resta algo que os dados não permitem confirmar. */
  | 'PENDING_CHECK'
  | 'IN_PROGRESS'
  /** Há certificados, mas o cão já passou da idade da classe. */
  | 'WINDOW_CLOSED'
  | 'NOT_STARTED';

export interface PrerequisiteProgress {
  titleId: string;
  status: ReqStatus;
  note: string;
}

export interface TrackProgress {
  titleId: string;
  reference: string;
  state: TrackState;
  routes: RouteProgress[];
  prerequisite: PrerequisiteProgress | null;
  /** Primeira data em que as contagens de uma rota fecharam, pelos resultados coletados. */
  completedOn: string | null;
  /** Classe e data que indicam o título já concedido. */
  impliedBy: { classCode: string; date: string } | null;
  /** Certificados coletados que servem a este título. */
  evidence: number;
  notes: string[];
  /** Vale a pena mostrar: tem evidência, registro ou a janela de idade está aberta. */
  relevant: boolean;
}

export interface KnownTitle {
  titleId: string;
  /** Data de homologação (ou de fechamento aceito/informado), quando registrada. */
  date: string | null;
}

export interface EvaluateInput {
  sex: Sex;
  birthDate: string | null;
  results: PistaResult[];
  /** Títulos com homologação aprovada registrada no sistema. */
  homologated: KnownTitle[];
  /** Data de referência (yyyy-mm-dd) para as janelas de idade. */
  today: string;
}

export interface DogProgress {
  tracks: TrackProgress[];
  ledger: CertificateLedger;
  tally: CertTally[];
}

// ---------------------------------------------------------------------------
// Avaliação
// ---------------------------------------------------------------------------

interface Evidence {
  sex: Sex;
  certificates: Certificate[];
  results: PistaResult[];
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

function evaluateRule(rule: Rule, evidence: Evidence): RequirementProgress {
  const ofKind = (kind: CertKind) => evidence.certificates.filter((c) => c.kind === kind);
  const done = (required: number, achieved: number): Pick<RequirementProgress, 'required' | 'achieved' | 'missing' | 'status'> => ({
    required,
    achieved,
    missing: Math.max(0, required - achieved),
    status: achieved >= required ? 'PASS' : 'FAIL',
  });

  switch (rule.type) {
    case 'count': {
      const certs = ofKind(rule.cert);
      const name = certLabels[rule.cert];
      const achieved = rule.distinctJudges ? distinctJudges(certs) : certs.length;
      const base = done(rule.required[evidence.sex], achieved);
      const other = achieved > 0 ? 'outro árbitro' : 'um árbitro';
      const others = achieved > 0 ? 'outros árbitros' : 'árbitros diferentes';
      const missingText = !base.missing
        ? ''
        : rule.distinctJudges
          ? plural(base.missing, `falta 1 ${name} sob ${other}`, `faltam ${base.missing} ${name} sob ${others}`)
          : plural(base.missing, `falta 1 ${name}`, `faltam ${base.missing} ${name}`);
      const notes: string[] = [];
      if (rule.distinctJudges && certs.length > achieved) {
        const noJudge = certs.filter((c) => !c.judgeKey).length;
        notes.push(`${certs.length} obtidos; ${achieved} aproveitáveis (um por árbitro)`);
        if (noJudge > 0) notes.push(`${noJudge} sem árbitro informado`);
      }
      return {
        type: rule.type,
        label: rule.distinctJudges ? `${name} sob árbitros diferentes` : name,
        ...base,
        missingText,
        note: notes.join('; ') || undefined,
      };
    }

    case 'points': {
      const name = certLabels[rule.cert];
      let certs = ofKind(rule.cert);
      const value = (c: Certificate) => rule.fixedPoints ?? c.points;
      const unscored = certs.filter((c) => value(c) === null).length;
      certs = certs.filter((c) => value(c) !== null);
      if (rule.distinctJudges) {
        // Um certificado por árbitro: fica o de maior valor de cada um.
        const best = new Map<string, Certificate>();
        for (const c of certs) {
          if (!c.judgeKey) continue;
          const current = best.get(c.judgeKey);
          if (!current || (value(c) ?? 0) > (value(current) ?? 0)) best.set(c.judgeKey, c);
        }
        certs = [...best.values()];
      }
      const achieved = certs.reduce((sum, c) => sum + (value(c) ?? 0), 0);
      const base = done(rule.required[evidence.sex], achieved);
      return {
        type: rule.type,
        label: `Pontos de ${name}${rule.distinctJudges ? ' sob árbitros diferentes' : ''}`,
        ...base,
        missingText: base.missing
          ? plural(base.missing, `falta 1 ponto de ${name}`, `faltam ${base.missing} pontos de ${name}`)
          : '',
        note: unscored > 0 ? `${unscored} ${name} sem pontuação publicada (não somados)` : undefined,
      };
    }

    case 'judges': {
      const base = done(rule.min, distinctJudges(ofKind(rule.cert)));
      return {
        type: rule.type,
        label: `Árbitros diferentes (${certLabels[rule.cert]})`,
        ...base,
        missingText: base.missing
          ? plural(base.missing, 'falta 1 árbitro diferente', `faltam ${base.missing} árbitros diferentes`)
          : '',
      };
    }

    case 'wins': {
      const name = winLabels[rule.award];
      const inStage = new Set(ofKind(rule.stageCert).map((c) => c.resultId));
      const wins = evidence.results.filter((r) => r.breedAwards.includes(rule.award));
      const judgesOf = (rows: PistaResult[]) =>
        new Set(rows.map((r) => (r.judge ? normalizeKey(r.judge) : '')).filter(Boolean)).size;
      const achieved = judgesOf(wins.filter((r) => inStage.has(r.id)));
      const base = done(rule.required, achieved);
      const suffix = rule.required > 1 ? ' sob árbitros diferentes' : '';
      // Vitória em outra classe: o regulamento não deixa claro se aproveita nesta etapa.
      const outside = judgesOf(wins) - achieved;
      if (base.missing > 0 && judgesOf(wins) >= rule.required) {
        return {
          type: rule.type,
          label: `${name}${suffix}`,
          ...base,
          status: 'UNKNOWN',
          missingText: `confirmar se vale ${name} obtido em outra classe`,
          note: `${outside} obtido(s) fora desta etapa`,
        };
      }
      return {
        type: rule.type,
        label: `${name}${suffix}`,
        ...base,
        missingText: base.missing
          ? plural(base.missing, `falta 1 ${name}`, `faltam ${base.missing} ${name}`) +
            (rule.required > 1 ? (achieved > 0 ? ' sob outro árbitro' : suffix) : '')
          : '',
      };
    }

    case 'judgeOrigin': {
      const foreign = rule.mode === 'foreign';
      return {
        type: rule.type,
        label: foreign
          ? plural(rule.min, 'Árbitro não brasileiro', 'Árbitros não brasileiros')
          : 'Países de filiação dos árbitros',
        required: rule.min,
        achieved: 0,
        missing: rule.min,
        status: 'UNKNOWN',
        missingText: foreign
          ? plural(
              rule.min,
              'confirmar 1 árbitro não brasileiro',
              `confirmar ${rule.min} árbitros não brasileiros`,
            )
          : `confirmar árbitros de ${rule.min} países`,
        note: 'O país de filiação dos árbitros ainda não está cadastrado.',
      };
    }
  }
}

function evaluateRoutes(def: TrackDef, evidence: Evidence): RouteProgress[] {
  return def.routes.map((route) => {
    const requirements = route.rules.map((rule) => evaluateRule(rule, evidence));
    const status: ReqStatus = requirements.some((r) => r.status === 'FAIL')
      ? 'FAIL'
      : requirements.some((r) => r.status === 'UNKNOWN')
        ? 'UNKNOWN'
        : 'PASS';
    return {
      id: route.id,
      label: route.label,
      status,
      requirements,
      missingText: requirements
        .map((r) => r.missingText)
        .filter(Boolean)
        .join(' · '),
    };
  });
}

/** As contagens fecham: tudo cumprido, exceto o que os dados não permitem verificar. */
function countsComplete(route: RouteProgress): boolean {
  return route.requirements.every((r) => r.status === 'PASS' || r.type === 'judgeOrigin');
}

/** Primeira data em que as contagens de alguma rota fecharam (seção 7.2, item 8). */
function firstCompletionDate(def: TrackDef, evidence: Evidence): string | null {
  const dates = [...new Set(evidence.results.map((r) => r.date))].sort();
  for (const date of dates) {
    const upTo: Evidence = {
      sex: evidence.sex,
      certificates: evidence.certificates.filter((c) => c.date <= date),
      results: evidence.results.filter((r) => r.date <= date),
    };
    if (evaluateRoutes(def, upTo).some(countsComplete)) return date;
  }
  return null;
}

type Window = 'before' | 'open' | 'closed' | 'unknown';

/** Janela de idade da classe (meses de calendário; "mais 1 dia" no início). */
export function stageWindow(stage: Stage, birthDate: string | null, today: string): Window {
  if (!birthDate) return 'unknown';
  const at = (months: number) => format(addMonths(parseISO(birthDate), months), 'yyyy-MM-dd');
  const limits: Record<Stage, [number, number | null]> = {
    inicial: [4, 6],
    filhote: [6, 9],
    jovem: [9, 18],
    adulto: [15, null],
    veterano: [96, null],
  };
  const [from, to] = limits[stage];
  if (today <= at(from)) return 'before';
  if (to !== null && today > at(to)) return 'closed';
  return 'open';
}

const worst = (a: ReqStatus, b: ReqStatus): ReqStatus =>
  a === 'FAIL' || b === 'FAIL' ? 'FAIL' : a === 'UNKNOWN' || b === 'UNKNOWN' ? 'UNKNOWN' : 'PASS';

const formatBR = (iso: string) => iso.split('-').reverse().join('/');

export function evaluateDog(input: EvaluateInput): DogProgress {
  const results = [...input.results].sort(compareResults);
  const ledger = readCertificates(results);
  const homologated = new Map(input.homologated.map((k) => [k.titleId, k]));
  const done = new Map<string, TrackProgress>();

  for (const def of TRACKS) {
    const notes: string[] = [];
    const known = homologated.get(def.titleId);

    // Classe de inscrição que pressupõe o título (ex.: Grande Campeonato).
    const classes = new Set(def.impliedByClasses ?? []);
    const impliedRow = results.find((r) => r.classCode && classes.has(normalizeKey(r.classCode)));
    const impliedBy = impliedRow?.classCode
      ? { classCode: impliedRow.classCode, date: impliedRow.date }
      : null;

    // Pré-requisito e, nos grandes pan-americanos, o corte dos "novos certificados".
    let prerequisite: PrerequisiteProgress | null = null;
    let certificates = ledger.certificates;
    if (def.prerequisite) {
      const base = done.get(def.prerequisite);
      const baseKnown = homologated.get(def.prerequisite);
      let status: ReqStatus;
      let note: string;
      let cutoff: string | null = null;
      if (baseKnown) {
        status = 'PASS';
        note = 'título anterior homologado';
        cutoff = baseKnown.date ?? base?.completedOn ?? null;
        if (def.newCertificatesOnly && !baseKnown.date) {
          status = 'UNKNOWN';
          note = 'título anterior homologado, mas sem data registrada';
        }
      } else if (base?.impliedBy) {
        status = 'PASS';
        note = `título anterior indicado pela classe ${base.impliedBy.classCode}`;
      } else if (base?.completedOn) {
        status = 'UNKNOWN';
        note = 'título anterior fechado em pista, sem homologação registrada';
        cutoff = base.completedOn;
      } else {
        status = 'FAIL';
        note = 'depende do título anterior';
      }
      prerequisite = { titleId: def.prerequisite, status, note };

      if (def.newCertificatesOnly) {
        if (status === 'FAIL') {
          certificates = [];
        } else if (cutoff) {
          const limit = cutoff;
          certificates = certificates.filter((c) => c.date > limit);
          notes.push(`Contam só os certificados posteriores a ${formatBR(limit)} (título anterior).`);
        } else {
          notes.push('Sem a data do título anterior, não dá para separar os certificados novos.');
        }
      }
    }

    const evidence: Evidence = { sex: input.sex, certificates, results };
    const routes = evaluateRoutes(def, evidence);
    const kinds = new Set(def.routes.flatMap((r) => r.rules.flatMap((rule) => ('cert' in rule ? [rule.cert] : []))));
    const evidenceCount = certificates.filter((c) => kinds.has(c.kind)).length;
    const completedOn = routes.some(countsComplete) ? firstCompletionDate(def, evidence) : null;

    const bestRoute: ReqStatus = routes.some((r) => r.status === 'PASS')
      ? 'PASS'
      : routes.some((r) => r.status === 'UNKNOWN')
        ? 'UNKNOWN'
        : 'FAIL';
    let verdict = prerequisite ? worst(bestRoute, prerequisite.status) : bestRoute;
    if (def.verdictBlocked) {
      notes.push(def.verdictBlocked);
      if (verdict === 'PASS') verdict = 'UNKNOWN';
    }

    const window = stageWindow(def.stage, input.birthDate, input.today);
    let state: TrackState;
    if (known) state = 'HOMOLOGATED';
    else if (impliedBy) state = 'GRANTED_BY_CLASS';
    else if (verdict === 'PASS') state = 'COMPLETE';
    else if (verdict === 'UNKNOWN') state = 'PENDING_CHECK';
    else if (evidenceCount === 0) state = 'NOT_STARTED';
    else state = window === 'closed' ? 'WINDOW_CLOSED' : 'IN_PROGRESS';

    if (state === 'GRANTED_BY_CLASS' && def.titleId === T.NACIONAL) {
      notes.push('A classe Campeonato também admite títulos estrangeiros; confirme ao registrar.');
    }

    done.set(def.titleId, {
      titleId: def.titleId,
      reference: def.reference,
      state,
      routes,
      prerequisite,
      completedOn,
      impliedBy,
      evidence: evidenceCount,
      notes,
      relevant:
        state !== 'NOT_STARTED' || (window === 'open' && (!prerequisite || prerequisite.status !== 'FAIL')),
    });
  }

  return {
    tracks: [...done.values()],
    ledger,
    tally: tallyCertificates(ledger.certificates),
  };
}
