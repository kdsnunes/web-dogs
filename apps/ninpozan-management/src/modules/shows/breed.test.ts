import { describe, expect, it } from 'vitest';
import { countClassCertificates, formatDogAge, openClassLabels, summarizeBreed } from './breed';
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

describe('countClassCertificates', () => {
  it('separa CAC de CCJ e deixa de fora CGC, CACPAB e reserva', () => {
    const counts = countClassCertificates([
      result({
        id: '1',
        dogName: 'A',
        judge: 'Ana',
        awards: [
          { code: 'CAC', points: null },
          { code: 'CCJ', points: null },
          { code: 'CGC', points: 5 },
          { code: 'CACPAB', points: null },
          { code: 'RES.CAC', points: null },
        ],
      }),
    ]);
    expect(counts.find((cert) => cert.code === 'CAC')).toMatchObject({ obtained: 1, valid: 1 });
    expect(counts.find((cert) => cert.code === 'CCJ')).toMatchObject({ obtained: 1, valid: 1 });
    expect(counts.filter((cert) => cert.code !== 'CAC' && cert.code !== 'CCJ').every((cert) => cert.obtained === 0)).toBe(
      true,
    );
  });

  it('conta um CAC por árbitro, mesmo com dois certificados do mesmo juiz', () => {
    const counts = countClassCertificates([
      result({ id: '1', dogName: 'A', judge: 'Ana', date: '2026-03-01', awards: [{ code: 'CAC', points: null }] }),
      result({ id: '2', dogName: 'A', judge: 'Ana', date: '2026-04-01', awards: [{ code: 'CAC', points: null }] }),
      result({ id: '3', dogName: 'A', judge: 'Bruno', date: '2026-05-01', awards: [{ code: 'CAC', points: null }] }),
    ]);
    expect(counts.find((cert) => cert.code === 'CAC')).toMatchObject({ obtained: 3, valid: 2 });
  });
});

describe('idade e classe', () => {
  it('escreve a idade em anos e meses', () => {
    expect(formatDogAge('2024-10-09', '2026-12-15')).toBe('2 anos e 2 meses');
  });

  it('aponta Jovem e Aberta na faixa em que as duas classes se sobrepõem', () => {
    expect(openClassLabels('2025-09-01', '2026-12-15')).toEqual(['Jovem', 'Aberta']);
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
    expect(summary.dogs[0]).toMatchObject({
      ours: false,
      mr: 1,
      lastClass: 'Ab.',
      certs: expect.arrayContaining([expect.objectContaining({ code: 'CAC', valid: 1 })]),
    });
    expect(summary.records[0]).toMatchObject({ label: 'Recorde de MR', value: '1' });
  });

  it('encontra o rival pelo proprietário', () => {
    const summary = summarizeBreed(
      [result({ id: 'r1', dogName: 'OROCHI', registrationNumber: 'BR16184', breedAwards: ['MR'] })],
      kennel,
      [
        {
          registrationNumber: 'BR16184',
          name: 'OROCHI',
          ownerName: 'CAROLINA MOREIRA',
          breeder: null,
          handlerName: null,
          birthDate: '2024-01-01',
          sex: 'Fêmea',
        },
      ],
      'todos',
      'carolina',
    );
    expect(summary.dogs).toHaveLength(1);
    expect(summary.dogs[0]?.ownerName).toBe('CAROLINA MOREIRA');
  });
});
