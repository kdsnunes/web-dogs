import { describe, expect, it } from 'vitest';
import { groupEntries, kennelGaps, mapDog, type ArchiveEntry } from './map';

const sample: ArchiveEntry = {
  event_code: '1422601A',
  club: 'Clube Sorocabano',
  event_date_iso: '2026-01-31',
  city: 'Aracoiaba da Serra',
  show_id: '1',
  show_name: '112ª EXPOSIÇÃO PANAMERICANA',
  judge: 'Christian Galo',
  catalog_no: '92',
  dog_name: 'KAZUO NIHON KEN OF PRODIGUS CANIS',
  dog_rg: 'RG/SPX/24/04395',
  sex: 'M',
  class: 'JCh',
  placing: '1o.',
  titles_raw: 'CGC-J 4p. CACPAB-J',
  awards: ['MJ'],
  award_breed_column_raw: '(MJ)',
  points: { cbkc: 1, ds_geral: 1, ds_grupo: 1, ds_raca: 1, ds_criador: 1 },
  dogs_present: 2,
};

describe('groupEntries', () => {
  it('guarda certificados, vitória de raça e os pontos com os nomes do coletor', () => {
    const { events, warnings } = groupEntries([sample]);
    expect(warnings).toEqual([]);
    const row = events[0]?.shows[0]?.results[0];
    expect(row).toMatchObject({
      registrationNumber: 'RG/SPX/24/04395',
      classCode: 'JCh',
      placement: '1o.',
      awardsRaw: 'CGC-J 4p. CACPAB-J',
      awards: [
        { code: 'CGC-J', points: 4 },
        { code: 'CACPAB-J', points: null },
      ],
      breedAwards: ['MJ'],
      points: { cbkc: 1, dsgeral: 1, dsgrupo: 1, dsraca: 1, dscri: 1 },
    });
  });

  it('separa MSO da vitória de raça e ignora linha sem data', () => {
    const { events, warnings } = groupEntries([
      { ...sample, awards: ['MR', 'MSO'], award_breed_column_raw: '(MR)', award_sex_column_raw: '(MSO)' },
      { ...sample, event_date_iso: null, dog_name: 'SEM DATA' },
    ]);
    expect(events[0]?.shows[0]?.results[0]).toMatchObject({
      breedAwards: ['MR'],
      sexAwards: ['MSO'],
    });
    expect(warnings).toHaveLength(1);
  });
});

describe('mapDog', () => {
  it('monta o cadastro da raça sem confundir com o plantel do canil', () => {
    expect(
      mapDog({
        rg: 'BR16186',
        nome: 'VORMUND GLASTONBURY',
        proprietario: 'KLEBER NUNES',
        nascimento: '2024-10-09',
        record_available: true,
        events_seen: ['0632603A'],
      }),
    ).toMatchObject({
      registration_number: 'BR16186',
      owner_name: 'KLEBER NUNES',
      birth_date: '2024-10-09',
      record_available: true,
    });
  });
});

describe('kennelGaps', () => {
  it('acusa cão do canil que o arquivo novo deixou de fora', () => {
    const kennel = new Set(['BR16186']);
    const gaps = kennelGaps(
      [{ showId: '1', registration: 'BR16186', name: 'VORMUND GLASTONBURY' }],
      [{ showId: '1', registration: 'RG/SPX/24/04395', name: 'KAZUO' }],
      kennel,
    );
    expect(gaps).toEqual(['VORMUND GLASTONBURY (BR16186) não voltou na exposição 1']);
  });
});
