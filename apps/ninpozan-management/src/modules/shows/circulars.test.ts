import { describe, expect, it } from 'vitest';
import {
  agendaStatus,
  evaluateOffering,
  regulationConflict,
  showMatches,
  suggestCatalogTitle,
  type OfferingFields,
  type OfferingView,
} from './circulars';
import type { PistaResult } from './pista';

const stated = (status: OfferingFields[keyof OfferingFields]['status'], value: string | null = null) => ({
  status,
  value,
});

function fields(partial: Partial<OfferingFields> = {}): OfferingFields {
  const blank = stated('missing');
  return {
    grantingEntity: blank,
    country: blank,
    location: blank,
    shows: stated('explicit', 'internacional'),
    dates: blank,
    breeds: blank,
    classes: blank,
    sexes: blank,
    qualification: blank,
    placement: stated('explicit', '1º lugar'),
    certificates: blank,
    combination: stated('not_applicable'),
    additional: blank,
    procedure: blank,
    referencedRegulation: blank,
    ...partial,
  };
}

function offer(partial: Partial<OfferingView> = {}): OfferingView {
  return {
    id: 'o1',
    role: 'offer',
    titleAsWritten: 'Campeão do Bem-Estar',
    reviewStatus: 'approved',
    blockers: [],
    fields: fields(),
    pageNumber: 1,
    excerpt: 'trecho',
    documentStatus: 'extracted',
    eventDate: '2026-11-21',
    eventName: 'Kennel',
    sourceEventId: 'E1',
    ...partial,
  };
}

function result(partial: Partial<PistaResult> = {}): PistaResult {
  return {
    id: 'r1',
    date: '2026-11-21',
    source: 'dogshow',
    sourceEventId: 'E1',
    eventName: 'Kennel',
    city: null,
    state: null,
    showName: '4ª Exposição Internacional',
    judge: 'A',
    dogsPresent: 3,
    registrationNumber: 'BR1',
    dogName: 'NINPOZAN TESTE',
    classCode: 'Ab.',
    placement: '1o.',
    awardsRaw: 'CAC',
    awards: [],
    sexAwards: [],
    breedAwards: [],
    ...partial,
  };
}

describe('agendaStatus', () => {
  it('não localizada, aguardando e falha não viram ausência de título', () => {
    expect(agendaStatus({ hasCircular: false, documents: [], offerings: [] })).toBe('not_located');
    expect(agendaStatus({ hasCircular: true, documents: [], offerings: [] })).toBe('awaiting');
    expect(
      agendaStatus({
        hasCircular: true,
        documents: [{ isCurrent: false, status: 'failed', collectedAt: '2026-11-16T00:00:00Z' }],
        offerings: [],
      }),
    ).toBe('failed');
  });

  it('leitura completa sem oferta é "sem menção", e leitura incompleta não é', () => {
    const doc = (status: 'extracted' | 'incomplete') => [
      { isCurrent: true, status, collectedAt: '2026-11-16T00:00:00Z' },
    ];
    expect(agendaStatus({ hasCircular: true, documents: doc('extracted'), offerings: [] })).toBe('no_mention');
    expect(agendaStatus({ hasCircular: true, documents: doc('incomplete'), offerings: [] })).toBe('incomplete');
  });

  it('uma tentativa nova que falhou não esconde a circular já lida', () => {
    expect(
      agendaStatus({
        hasCircular: true,
        documents: [
          { isCurrent: true, status: 'extracted', collectedAt: '2026-11-15T00:00:00Z' },
          { isCurrent: false, status: 'failed', collectedAt: '2026-11-16T00:00:00Z' },
        ],
        offerings: [],
      }),
    ).toBe('no_mention');
  });

  it('versão nova com oferta pendente, depois de uma aprovada, pede nova revisão', () => {
    expect(
      agendaStatus({
        hasCircular: true,
        documents: [{ isCurrent: true, status: 'extracted', collectedAt: '2026-11-16T00:00:00Z' }],
        offerings: [
          { current: false, role: 'offer', reviewStatus: 'approved' },
          { current: true, role: 'offer', reviewStatus: 'pending_review' },
        ],
      }),
    ).toBe('changed');
  });
});

describe('suggestCatalogTitle', () => {
  it('casa só o nome exato e não atribui um título desconhecido', () => {
    expect(suggestCatalogTitle('Campeão Nacional de Beleza')?.id).toBe('CBKC_RANK_2026_06');
    expect(suggestCatalogTitle('Campeão do Bem-Estar')).toBeNull();
    expect(suggestCatalogTitle('Campeão Nacional')).toBeNull();
  });
});

describe('regulationConflict', () => {
  it('bloqueia quando a circular cita um ano diferente do regulamento carregado', () => {
    const conflict = regulationConflict(fields({ referencedRegulation: stated('explicit', 'regulamento 2025') }));
    expect(conflict).toMatch(/2025/);
    expect(regulationConflict(fields({ referencedRegulation: stated('explicit', 'regulamento 2026') }))).toBeNull();
  });
});

describe('evaluateOffering', () => {
  it('não conclui sem revisão, mesmo com o resultado favorável', () => {
    expect(evaluateOffering(offer({ reviewStatus: 'pending_review' }), [result()])).toBeNull();
  });

  it('requisito cumprido não vira homologação nem ponto de ranking', () => {
    const evaluation = evaluateOffering(offer(), [result()]);
    expect(evaluation).toMatchObject({
      requirementStatus: 'apparently_met',
      homologationStatus: 'not_recorded',
      rankingStatus: 'not_evaluated',
    });
    expect(evaluation?.evidence.map((item) => item.resultId)).toEqual(['r1']);
  });

  it('resultado sem o dado exigido fica insuficiente, e não "não cumprido"', () => {
    const evaluation = evaluateOffering(offer(), [result({ placement: '---' })]);
    expect(evaluation?.requirementStatus).toBe('insufficient');
  });

  it('não usa o resultado de outra exposição do mesmo evento', () => {
    const evaluation = evaluateOffering(offer(), [result({ showName: '5ª Exposição Nacional', placement: '1o.' })]);
    expect(evaluation).toBeNull();
  });

  it('conflito com o regulamento impede a conclusão', () => {
    const evaluation = evaluateOffering(
      offer({ fields: fields({ referencedRegulation: stated('explicit', 'regulamento 2025') }) }),
      [result()],
    );
    expect(evaluation).toBeNull();
  });

  it('a mesma regra vale para qualquer cão: o nome não muda o resultado', () => {
    const own = evaluateOffering(offer(), [result({ dogName: 'NINPOZAN X', registrationNumber: 'BR1' })]);
    const other = evaluateOffering(offer(), [result({ dogName: 'OUTRO CANIL Y', registrationNumber: 'BR9' })]);
    expect(own?.requirementStatus).toBe(other?.requirementStatus);
  });

  it('não trata "nacional" como parte de "internacional"', () => {
    expect(showMatches('4ª Exposição Internacional', 'nacional')).toBe(false);
    expect(showMatches('2ª Exposição Nacional', 'nacional')).toBe(true);
    expect(showMatches('Exposição Panamericana', 'panamericana')).toBe(true);
  });
});
