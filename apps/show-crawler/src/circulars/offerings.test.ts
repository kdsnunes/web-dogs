import { describe, expect, it } from 'vitest';
import { extractOfferings, offeringKey, type TextPage } from './offerings';

const page = (text: string, usable = true): TextPage => ({ page: 2, text, usable });

function only(text: string) {
  const found = extractOfferings([page(text)]);
  expect(found).toHaveLength(1);
  return found[0]!;
}

describe('extractOfferings', () => {
  it('registra a oferta com a página e o trecho, sem preencher o que o texto não diz', () => {
    const offer = only(
      'Na Exposição Internacional será oferecido o título de Campeão do Bem-Estar ao cão de melhor da raça.',
    );
    expect(offer.role).toBe('offer');
    expect(offer.pageNumber).toBe(2);
    expect(offer.titleAsWritten).toBe('Campeão do Bem-Estar');
    expect(offer.excerpt).toContain('será oferecido');
    expect(offer.fields.shows).toEqual({ status: 'explicit', value: 'internacional' });
    expect(offer.fields.placement).toEqual({ status: 'explicit', value: 'melhor da raça' });
    expect(offer.fields.country.status).toBe('missing');
    expect(offer.fields.certificates.status).toBe('missing');
    expect(offer.blockers).toEqual([]);
  });

  it('não confunde menção usada como requisito de inscrição com uma oferta', () => {
    const mention = only(
      'Requisito para inscrição na classe campeonato: o cão precisa ser Campeão Nacional de Beleza.',
    );
    expect(mention.role).toBe('mention');
    expect(mention.blockers.some((b) => /condição de conquista/.test(b))).toBe(true);
  });

  it('exposição internacional sem oferta documentada não gera título', () => {
    const text = '336ª Exposição Internacional de todas as raças. Juiz: Mariano Di Chicco.';
    expect(extractOfferings([page(text)])).toEqual([]);
  });

  it('oferta que remete as condições a outro regulamento fica bloqueada', () => {
    const offer = only(
      'Será oferecido o título de Campeão da Copa, conforme o regulamento 2025 da entidade.',
    );
    expect(offer.fields.referencedRegulation).toEqual({ status: 'explicit', value: 'regulamento 2025' });
    expect(offer.blockers.some((b) => /outro regulamento/.test(b))).toBe(true);
  });

  it('não atribui catálogo nem pontuação a um título desconhecido', () => {
    const offer = only('Na Exposição Nacional será oferecido o título de Campeão do Bem-Estar ao 1º lugar.');
    expect(offer.titleAsWritten).toBe('Campeão do Bem-Estar');
    expect('catalogTitleId' in offer).toBe(false);
  });

  it('vincula cada título à exposição citada no próprio trecho', () => {
    const offers = extractOfferings([
      page(
        'Na Exposição Internacional será oferecido o título de Campeão do Mar ao 1º lugar.\n\n' +
          'Na Exposição Nacional será oferecido o título de Campeão da Serra ao 1º lugar.',
      ),
    ]);
    expect(offers.map((o) => [o.titleAsWritten, o.fields.shows.value])).toEqual([
      ['Campeão do Mar', 'internacional'],
      ['Campeão da Serra', 'nacional'],
    ]);
  });

  it('o mesmo texto produz a mesma chave, então reler não duplica', () => {
    const text = 'Na Exposição Nacional será oferecido o título de Campeão da Serra ao 1º lugar.';
    const [first] = extractOfferings([page(text)]);
    const [second] = extractOfferings([page(text)]);
    expect(first?.offeringKey).toBe(second?.offeringKey);
    expect(first?.offeringKey).toBe(offeringKey('offer', 'Campeão da Serra', 2, 'nacional'));
  });

  it('trecho que só cita um título, sem dizer que é oferecido, fica ambíguo', () => {
    const offer = only('O título de Campeão Pan-americano de Beleza é citado no item 4 da programação.');
    expect(offer.role).toBe('ambiguous');
    expect(offer.blockers.some((b) => /não distingue/.test(b))).toBe(true);
  });
});
