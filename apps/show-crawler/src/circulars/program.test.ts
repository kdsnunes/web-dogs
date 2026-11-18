import { describe, expect, it } from 'vitest';
import { parseShowProgram } from './program';

const poster = `
EXPOSIÇÃO DE ANIVERSÁRIO 79 ANOS
3º EXPOSIÇÃO LATINOANAMERICANA
Juiz: Mariano Di Chicco - ITA (BIS)
Juiza: Maria Edith Pinheiro Pereira da Costa - BRA
Raça Cane Corso Italiano
17º EXPOSIÇÃO PANAMERICANA
Juiz: Luiz Otávio de Novoa Cavalcante - BRA (BIS)
18º EXPOSIÇÃO PANAMERICANA
Juiza: Renata de Oliveira Mendonça - BRA (BIS)
Juiza: Maria Edith Pinheiro Pereira da Costa - BRA
EXPOSIÇÃO ESPECIALIZADA DA RAÇA
V CANE CORSO ITALIANO
Juiz: Mariano Di Chicco - ITA
EXPOSIÇÃO ESPECIALIZADA
Juiza: Renata de Oliveira Mendonça - BRA
`;

describe('parseShowProgram', () => {
  it('lista as exposições e o país do juiz sem criar título', () => {
    const shows = parseShowProgram(poster);
    expect(shows.map((show) => show.kind)).toEqual([
      'latinoamericana',
      'panamericana',
      'panamericana',
      'especializada',
      'especializada',
    ]);
    expect(shows[0]?.judges.map((judge) => [judge.name, judge.country])).toEqual([
      ['Mariano Di Chicco', 'Itália'],
      ['Maria Edith Pinheiro Pereira da Costa', 'Brasil'],
    ]);
    expect(shows[1]?.judges[0]?.country).toBe('Brasil');
    expect(shows[3]?.name).toBe('EXPOSIÇÃO ESPECIALIZADA DA RAÇA CANE CORSO ITALIANO');
    expect(shows.some((show) => /anivers/i.test(show.name))).toBe(false);
  });
});
