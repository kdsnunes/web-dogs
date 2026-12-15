import { describe, expect, it } from 'vitest';
import { championshipCount, summarizeBreed } from './breed';
import type { PistaResult } from './pista';

function result(partial: Partial<PistaResult> & Pick<PistaResult, 'id' | 'dogName'>): PistaResult {
  return {
    date: '2026-06-13',
    source: 'dogshow',
    sourceEventId: '0012506A',
    eventName: 'Kenel Clube São Paulo',
    city: 'Sorocaba',
    state: null,
    showName: '115ª Exposição Panamericana',
    judge: 'Árbitro',
    dogsPresent: 17,
    registrationNumber: null,
    classCode: 'Ab.',
    placement: '1o.',
    awardsRaw: '',
    awards: [],
    sexAwards: [],
    breedAwards: [],
    ...partial,
  };
}

describe('championshipCount', () => {
  it('conta CAC e CCJ, e deixa CGC de fora', () => {
    expect(
      championshipCount(
        result({
          id: '1',
          dogName: 'A',
          awards: [
            { code: 'CAC', points: null },
            { code: 'CCJ', points: null },
            { code: 'CGC', points: 5 },
          ],
        }),
      ),
    ).toBe(2);
  });
});

describe('summarizeBreed', () => {
  const kennel = [{ id: 'ours', registration_number: 'BR16186', registered_name: 'VORMUND GLASTONBURY' }];

  it('separa o nosso cão do rival e aponta o recorde de MR', () => {
    const rival = result({
      id: 'r1',
      dogName: 'KAZUO NIHON KEN',
      registrationNumber: 'RG/SPX/24/04395',
      awards: [{ code: 'CAC', points: null }],
      breedAwards: ['MR'],
    });
    const ours = result({
      id: 'r2',
      dogName: 'VORMUND GLASTONBURY',
      registrationNumber: 'BR16186',
      showName: 'Outra',
      awards: [{ code: 'CAC', points: null }],
    });
    const summary = summarizeBreed([rival, ours], kennel, [], 'rivais', '');
    expect(summary.dogs.map((dog) => dog.name)).toEqual(['KAZUO NIHON KEN']);
    expect(summary.dogs[0]).toMatchObject({ ours: false, cc: 1, mr: 1 });
    expect(summary.records[0]).toMatchObject({ label: 'Recorde de MR', value: '1' });
  });

  it('encontra o rival pelo proprietário', () => {
    const summary = summarizeBreed(
      [result({ id: 'r1', dogName: 'OROCHI', registrationNumber: 'BR16184', breedAwards: ['MR'] })],
      kennel,
      [{ registrationNumber: 'BR16184', name: 'OROCHI', ownerName: 'CAROLINA MOREIRA', breeder: null, handlerName: null }],
      'todos',
      'carolina',
    );
    expect(summary.dogs).toHaveLength(1);
    expect(summary.dogs[0]?.ownerName).toBe('CAROLINA MOREIRA');
  });
});
