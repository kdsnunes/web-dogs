import { describe, expect, it } from 'vitest';
import { groupResultsByDog, type PistaResult } from './pista';
import {
  evaluateDog,
  readCertificates,
  stageWindow,
  tallyCertificates,
  trackTitleIds as T,
  type EvaluateInput,
  type TrackProgress,
} from './progress';

let seq = 0;

/** Uma linha de resultado; `awards` no formato publicado ("CGC 5p. CACPAB"). */
function row(partial: {
  date?: string;
  judge?: string | null;
  classCode?: string;
  awards?: string;
  breed?: string[];
}): PistaResult {
  seq += 1;
  const awards: PistaResult['awards'] = [];
  for (const token of (partial.awards ?? '').split(' ').filter(Boolean)) {
    const pts = /^(\d+)p\.?$/.exec(token);
    const last = awards[awards.length - 1];
    if (pts && last) last.points = Number(pts[1]);
    else awards.push({ code: token, points: null });
  }
  return {
    id: `r${seq}`,
    date: partial.date ?? `2026-03-${String((seq % 27) + 1).padStart(2, '0')}`,
    source: 'dogshow',
    sourceEventId: `E${seq}`,
    eventName: 'Kennel Clube',
    city: null,
    state: null,
    showName: `${seq}ª Exposição`,
    judge: partial.judge === undefined ? `Árbitro ${seq}` : partial.judge,
    dogsPresent: 3,
    registrationNumber: 'BR1',
    dogName: 'NINPOZAN TESTE',
    classCode: partial.classCode ?? 'Ab.',
    placement: '1o.',
    awardsRaw: partial.awards ?? '',
    awards,
    sexAwards: [],
    breedAwards: partial.breed ?? [],
  };
}

/** `n` linhas iguais, cada uma sob um árbitro diferente. */
const rows = (n: number, partial: Parameters<typeof row>[0]) =>
  Array.from({ length: n }, () => row(partial));

function evaluate(partial: Partial<EvaluateInput>) {
  const progress = evaluateDog({
    sex: 'M',
    birthDate: '2024-01-01',
    results: [],
    homologated: [],
    today: '2026-11-14',
    ...partial,
  });
  const track = (titleId: string): TrackProgress => {
    const found = progress.tracks.find((t) => t.titleId === titleId);
    if (!found) throw new Error(`título ${titleId} não avaliado`);
    return found;
  };
  return { progress, track };
}

describe('readCertificates', () => {
  it('lê os certificados e os pontos publicados', () => {
    const { certificates } = readCertificates([row({ awards: 'CGC 5p. CACPAB' })]);
    expect(certificates.map((c) => [c.kind, c.points])).toEqual([
      ['CGC', 5],
      ['CACPAB', null],
    ]);
  });

  it('reserva não é certificado e N/C não é nada', () => {
    const ledger = readCertificates([row({ awards: 'RES.CACIB' }), row({ awards: 'N/C' })]);
    expect(ledger.certificates).toEqual([]);
    expect(ledger.reserves.map((r) => r.code)).toEqual(['RES.CACIB']);
    expect(ledger.unknownCodes).toEqual([]);
  });

  it('reconhece as variantes jovens com hífen', () => {
    const { certificates } = readCertificates([row({ awards: 'CGC-J 4p. CACPAB-J CACLAB-J CACIB-J' })]);
    expect(certificates.map((c) => c.kind)).toEqual(['CGCJ', 'CACPABJ', 'CACLABJ', 'CACIBJ']);
  });

  it('código desconhecido aparece em vez de sumir', () => {
    expect(readCertificates([row({ awards: 'XPTO CAC' })]).unknownCodes).toEqual(['XPTO']);
  });

  it('totaliza por tipo, com árbitros e pontos', () => {
    const { certificates } = readCertificates([
      row({ awards: 'CGC 5p.', judge: 'A' }),
      row({ awards: 'CGC 3p.', judge: 'a' }),
      row({ awards: 'CAC', judge: 'B' }),
    ]);
    expect(tallyCertificates(certificates)).toEqual([
      { kind: 'CAC', count: 1, judges: 1, points: null },
      { kind: 'CGC', count: 2, judges: 1, points: 8 },
    ]);
  });
});

describe('Campeão Nacional de Beleza', () => {
  it('macho com 7 CAC de 6 árbitros e Melhor da Raça não fecha (critério 3)', () => {
    const results = [
      ...rows(5, { awards: 'CAC', breed: ['MR'] }),
      row({ awards: 'CAC', judge: 'Árbitro repetido' }),
      row({ awards: 'CAC', judge: 'ÁRBITRO REPETIDO' }),
    ];
    const { track } = evaluate({ results });
    const nacional = track(T.NACIONAL);
    expect(nacional.state).toBe('IN_PROGRESS');
    const cac = nacional.routes[0]!.requirements[0]!;
    expect([cac.achieved, cac.required]).toEqual([6, 7]);
    expect(cac.missingText).toBe('falta 1 CAC sob outro árbitro');
    expect(cac.note).toContain('7 obtidos; 6 aproveitáveis');
  });

  it('fêmea com 5 CAC de 5 árbitros e Melhor da Raça fecha (critério 4)', () => {
    const results = [...rows(4, { awards: 'CAC' }), row({ awards: 'CAC', breed: ['MR'], date: '2026-09-30' })];
    const { track } = evaluate({ sex: 'F', results });
    expect(track(T.NACIONAL).state).toBe('COMPLETE');
    expect(track(T.NACIONAL).completedOn).toBe('2026-09-30');
  });

  it('sem Melhor da Raça, 5 CAC de fêmea não fecham; a rota dobrada pede 10 (critério 5)', () => {
    const { track } = evaluate({ sex: 'F', results: rows(5, { awards: 'CAC' }) });
    const nacional = track(T.NACIONAL);
    expect(nacional.state).toBe('IN_PROGRESS');
    expect(nacional.routes[0]!.missingText).toBe('falta 1 Melhor da Raça');
    expect(nacional.routes[1]!.missingText).toBe('faltam 5 CAC sob outros árbitros');
  });

  it('a rota alternativa fecha sem Melhor da Raça', () => {
    const { track } = evaluate({ sex: 'F', results: rows(10, { awards: 'CAC' }) });
    expect(track(T.NACIONAL).state).toBe('COMPLETE');
  });

  it('Melhor da Raça em outra classe fica a confirmar, não é contado nem negado', () => {
    const results = [...rows(7, { awards: 'CAC' }), row({ classCode: 'JGrCh', awards: 'CACPAB-J', breed: ['MR'] })];
    const { track } = evaluate({ results });
    expect(track(T.NACIONAL).state).toBe('PENDING_CHECK');
  });

  it('CCJ não vira CAC (critério 12)', () => {
    const { track } = evaluate({ results: rows(7, { classCode: 'Jov.', awards: 'CCJ', breed: ['MR'] }) });
    expect(track(T.NACIONAL).state).toBe('NOT_STARTED');
    expect(track(T.JOVEM).state).toBe('COMPLETE');
  });
});

describe('Grande Campeão Nacional de Beleza', () => {
  const ch = (n: number, extra: Parameters<typeof row>[0] = {}) =>
    rows(n, { classCode: 'Ch.', awards: 'CGC 5p.', ...extra });

  it('70 CGC, 5 árbitros e 1 Melhor da Raça não fecha a rota padrão (critério 6)', () => {
    const results = [...ch(13), ...ch(1, { breed: ['MR'] })];
    const grande = evaluate({ results }).track(T.GRANDE_NACIONAL);
    expect(grande.routes[0]!.status).toBe('FAIL');
    expect(grande.routes[0]!.missingText).toBe('falta 1 Melhor da Raça sob outro árbitro');
    expect(grande.routes[1]!.missingText).toBe('faltam 70 pontos de CGC');
    expect(grande.state).toBe('IN_PROGRESS');
  });

  it('140 CGC, 5 árbitros e nenhum Melhor da Raça fecha a alternativa (critério 7)', () => {
    const grande = evaluate({ results: ch(28) }).track(T.GRANDE_NACIONAL);
    expect(grande.routes[1]!.status).toBe('PASS');
    expect(grande.state).toBe('COMPLETE');
    expect(grande.prerequisite?.status).toBe('PASS');
  });

  it('o mesmo árbitro pode dar vários CGC, mas são precisos 5 árbitros (critério 8)', () => {
    const results = ['A', 'B', 'C', 'D'].flatMap((judge) =>
      rows(7, { classCode: 'Ch.', awards: 'CGC 5p.', judge }),
    );
    const grande = evaluate({ results }).track(T.GRANDE_NACIONAL);
    const [points, judges] = grande.routes[1]!.requirements;
    expect([points!.achieved, points!.status]).toEqual([140, 'PASS']);
    expect([judges!.achieved, judges!.missingText]).toEqual([4, 'falta 1 árbitro diferente']);
  });

  it('CGC sem pontuação publicada não é estimado (critério 20)', () => {
    const results = [...ch(3), row({ classCode: 'Ch.', awards: 'CGC' })];
    const points = evaluate({ results }).track(T.GRANDE_NACIONAL).routes[0]!.requirements[0]!;
    expect(points.achieved).toBe(15);
    expect(points.note).toContain('1 CGC sem pontuação publicada');
  });

  it('classe Grande Campeonato indica o título já concedido', () => {
    const results = [row({ classCode: 'Gr.Ch.', awards: 'CACPAB', date: '2026-10-03' })];
    const { track } = evaluate({ results });
    expect(track(T.GRANDE_NACIONAL).state).toBe('GRANTED_BY_CLASS');
    expect(track(T.GRANDE_NACIONAL).impliedBy).toEqual({ classCode: 'Gr.Ch.', date: '2026-10-03' });
    expect(track(T.NACIONAL).state).toBe('GRANTED_BY_CLASS');
  });
});

describe('Pan-americanos', () => {
  it('quantidade completa com país do árbitro desconhecido fica a confirmar (critério 9)', () => {
    const pan = evaluate({ results: rows(5, { awards: 'CACPAB' }) }).track(T.PAN);
    expect(pan.state).toBe('PENDING_CHECK');
    expect(pan.routes[0]!.missingText).toBe('confirmar 1 árbitro não brasileiro');
    expect(pan.completedOn).not.toBeNull();
  });

  it('um resultado com CAC e CACPAB avança as duas trilhas (critério 11)', () => {
    const { track } = evaluate({ results: rows(3, { awards: 'CAC CACPAB' }) });
    expect(track(T.NACIONAL).routes[0]!.requirements[0]!.achieved).toBe(3);
    expect(track(T.PAN).routes[0]!.requirements[0]!.achieved).toBe(3);
  });

  it('o Grande Pan só conta certificados posteriores ao Pan (critério 10)', () => {
    const results = [
      ...rows(5, { awards: 'CACPAB', date: '2026-04-10' }),
      ...rows(2, { awards: 'CACPAB', date: '2026-08-20' }),
    ];
    const { track } = evaluate({ results });
    const grande = track(T.GRANDE_PAN);
    expect(track(T.PAN).completedOn).toBe('2026-04-10');
    expect(grande.routes[0]!.requirements[0]!.achieved).toBe(2);
    expect(grande.prerequisite?.status).toBe('UNKNOWN');
    expect(grande.state).toBe('IN_PROGRESS');
  });

  it('com o Pan homologado, o corte é a data registrada', () => {
    const results = [
      ...rows(6, { awards: 'CACPAB', date: '2026-04-10' }),
      ...rows(3, { awards: 'CACPAB', date: '2026-08-20' }),
    ];
    const { track } = evaluate({ results, homologated: [{ titleId: T.PAN, date: '2026-03-01' }] });
    expect(track(T.PAN).state).toBe('HOMOLOGATED');
    expect(track(T.GRANDE_PAN).routes[0]!.requirements[0]!.achieved).toBe(9);
    expect(track(T.GRANDE_PAN).prerequisite?.status).toBe('PASS');
  });

  it('sem o Pan fechado, o Grande Pan não começa', () => {
    const { track } = evaluate({ results: rows(2, { awards: 'CACPAB' }) });
    expect(track(T.GRANDE_PAN).state).toBe('NOT_STARTED');
    expect(track(T.GRANDE_PAN).relevant).toBe(false);
  });
});

describe('outros títulos', () => {
  it('Latino adulto: 5 pontos por árbitro, até 25', () => {
    const results = [...rows(3, { awards: 'CACLAB' }), ...rows(2, { awards: 'CACLAB', judge: 'Repetido' })];
    const points = evaluate({ results }).track(T.LATINO).routes[0]!.requirements[0]!;
    expect([points.achieved, points.required]).toEqual([20, 25]);
  });

  it('C.I.B. mostra o acumulado, sem veredito', () => {
    const cib = evaluate({ results: rows(4, { awards: 'CACIB' }) }).track(T.INTERNACIONAL);
    expect(cib.routes[0]!.requirements[0]!.status).toBe('PASS');
    expect(cib.state).toBe('PENDING_CHECK');
  });

  it('Campeão Inicial: 2 CCI de 2 árbitros', () => {
    const { track } = evaluate({
      birthDate: '2026-05-30',
      results: [row({ classCode: 'Inic.', awards: 'CCI', judge: 'A' }), row({ classCode: 'Inic.', awards: 'CCI', judge: 'A' })],
    });
    expect(track(T.INICIAL).state).toBe('IN_PROGRESS');
    expect(track(T.INICIAL).routes[0]!.missingText).toBe('falta 1 CCI sob outro árbitro');
  });

  it('certificados de classe com a idade já ultrapassada', () => {
    const { track } = evaluate({
      birthDate: '2026-02-26',
      today: '2026-11-14',
      results: [row({ classCode: 'Inic.', awards: 'CCI' })],
    });
    expect(track(T.INICIAL).state).toBe('WINDOW_CLOSED');
  });

  it('título homologado no sistema prevalece sobre a falta de resultados', () => {
    const { track } = evaluate({ homologated: [{ titleId: T.JOVEM, date: null }] });
    expect(track(T.JOVEM).state).toBe('HOMOLOGATED');
    expect(track(T.JOVEM).relevant).toBe(true);
  });

  it('sem resultados, só aparecem os títulos da idade atual', () => {
    const { progress } = evaluate({ birthDate: '2026-03-16', today: '2026-11-14' });
    const relevant = progress.tracks.filter((t) => t.relevant).map((t) => t.titleId);
    expect(relevant).toEqual([T.FILHOTE]);
  });
});

describe('stageWindow', () => {
  it('usa meses de calendário, com "mais 1 dia" no início', () => {
    expect(stageWindow('filhote', '2026-02-26', '2026-08-26')).toBe('before');
    expect(stageWindow('filhote', '2026-02-26', '2026-08-27')).toBe('open');
    expect(stageWindow('filhote', '2026-02-26', '2026-11-26')).toBe('open');
    expect(stageWindow('filhote', '2026-02-26', '2026-11-27')).toBe('closed');
    expect(stageWindow('adulto', null, '2026-11-27')).toBe('unknown');
  });
});

describe('groupResultsByDog', () => {
  const dogs = [
    { id: 'a', registration_number: 'RG/RSA/26/01136', registered_name: 'Ninpozan Calm Down Calabreso' },
    { id: 'b', registration_number: null, registered_name: 'VORMUND GLASTONBURY' },
  ];

  it('casa pelo registro, mesmo com grafia diferente, e pelo nome como reserva', () => {
    const results = [
      { ...row({}), registrationNumber: 'rg-rsa-26-01136', dogName: 'OUTRO NOME' },
      { ...row({}), registrationNumber: 'BR16186', dogName: 'Vormund Glastonbury' },
      { ...row({}), registrationNumber: 'BR999', dogName: 'DESCONHECIDO' },
    ];
    const { byDog, unmatched } = groupResultsByDog(dogs, results);
    expect(byDog.get('a')).toHaveLength(1);
    expect(byDog.get('b')).toHaveLength(1);
    expect(unmatched.map((r) => r.dogName)).toEqual(['DESCONHECIDO']);
  });
});
