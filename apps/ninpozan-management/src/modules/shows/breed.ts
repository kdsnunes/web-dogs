import { differenceInMonths, parseISO } from 'date-fns';
import { compareResults, normalizeKey, type PistaResult } from './pista';
import { readCertificates, stageWindow, tallyCertificates, type Stage } from './progress';

/**
 * Certificado de cada classe nacional. O regulamento não deixa um virar o outro:
 * CCJ não conta como CAC, e o segundo certificado com o mesmo árbitro não conta.
 * CGC, reserva e os certificados pan-americano, latino e internacional ficam de fora.
 */
export const CLASS_CERTIFICATES = ['CAC', 'CCJ', 'CCF', 'CCI', 'CCV'] as const;
export type ClassCertificate = (typeof CLASS_CERTIFICATES)[number];

export interface BreedProfile {
  registrationNumber: string;
  name: string | null;
  ownerName: string | null;
  breeder: string | null;
  handlerName: string | null;
  birthDate: string | null;
  sex: string | null;
}

export interface BreedKennel {
  id: string;
  registration_number: string | null;
  registered_name: string | null;
  birth_date?: string | null;
  sex?: string | null;
}

export interface ClassCertCount {
  code: ClassCertificate;
  /** Certificados publicados. Reserva não entra. */
  obtained: number;
  /** Os que contam para o título: no máximo um por árbitro. */
  valid: number;
}

export interface BreedDog {
  key: string;
  registration: string | null;
  name: string;
  ownerName: string | null;
  breeder: string | null;
  handlerName: string | null;
  birthDate: string | null;
  sex: string | null;
  ours: boolean;
  appearances: number;
  certs: ClassCertCount[];
  mr: number;
  lastClass: string | null;
  lastClassDate: string | null;
  results: PistaResult[];
}

export interface BreedRecord {
  label: string;
  value: string;
  detail: string;
}

export type BreedScope = 'todos' | 'nossos' | 'rivais';

const CLASS_NAMES: Record<string, string> = {
  AB: 'Aberta',
  CH: 'Campeonato',
  INIC: 'Inicial',
  FILH: 'Filhote',
  JOV: 'Jovem',
  GRCH: 'Grande Campeonato',
  INTERM: 'Intermediária',
  JCH: 'Jovem Campeão',
  JGRCH: 'Jovem Grande Campeão',
  VET: 'Veterano',
};

const OPEN_CLASS: Record<Stage, string> = {
  inicial: 'Inicial',
  filhote: 'Filhote',
  jovem: 'Jovem',
  adulto: 'Aberta',
  veterano: 'Veterano',
};

/** Nome da classe como o regulamento a chama. Sem mapa, fica o código publicado. */
export function classLabel(code: string | null): string {
  if (!code) return '—';
  return CLASS_NAMES[normalizeKey(code)] ?? code;
}

/** Idade em anos e meses de calendário. */
export function formatDogAge(birthDate: string, today: string): string {
  const months = differenceInMonths(parseISO(today), parseISO(birthDate));
  if (months < 0) return '—';
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (years === 0) return rest === 1 ? '1 mês' : `${rest} meses`;
  const yearLabel = years === 1 ? '1 ano' : `${years} anos`;
  if (rest === 0) return yearLabel;
  return `${yearLabel} e ${rest === 1 ? '1 mês' : `${rest} meses`}`;
}

/** Classes cuja janela de idade está aberta hoje. Jovem e Aberta se sobrepõem dos 15 aos 18 meses. */
export function openClassLabels(birthDate: string | null, today: string): string[] {
  if (!birthDate) return [];
  return (Object.keys(OPEN_CLASS) as Stage[])
    .filter((stage) => stageWindow(stage, birthDate, today) === 'open')
    .map((stage) => OPEN_CLASS[stage]);
}

export function countClassCertificates(results: PistaResult[]): ClassCertCount[] {
  const ledger = readCertificates(results);
  const tallies = new Map(tallyCertificates(ledger.certificates).map((tally) => [tally.kind, tally]));
  return CLASS_CERTIFICATES.map((code) => {
    const tally = tallies.get(code);
    return { code, obtained: tally?.count ?? 0, valid: tally?.judges ?? 0 };
  });
}

export function validCertificates(dog: BreedDog, code: ClassCertificate): number {
  return dog.certs.find((cert) => cert.code === code)?.valid ?? 0;
}

export function summarizeBreed(
  results: PistaResult[],
  kennel: BreedKennel[],
  profiles: BreedProfile[],
  scope: BreedScope,
  query: string,
): { dogs: BreedDog[]; records: BreedRecord[]; shown: number } {
  const kennelByReg = new Map<string, BreedKennel>();
  const kennelByName = new Map<string, BreedKennel>();
  for (const dog of kennel) {
    const reg = dog.registration_number ? normalizeKey(dog.registration_number) : '';
    const name = dog.registered_name ? normalizeKey(dog.registered_name) : '';
    if (reg) kennelByReg.set(reg, dog);
    if (name) kennelByName.set(name, dog);
  }
  const profileByReg = new Map(profiles.map((profile) => [normalizeKey(profile.registrationNumber), profile]));

  const byDog = new Map<string, BreedDog>();
  for (const result of results) {
    const reg = result.registrationNumber ? normalizeKey(result.registrationNumber) : '';
    const nameKey = normalizeKey(result.dogName);
    const key = reg || nameKey;
    if (!key) continue;
    const kennelDog = (reg && kennelByReg.get(reg)) || kennelByName.get(nameKey);
    const profile = reg ? profileByReg.get(reg) : undefined;
    let dog = byDog.get(key);
    if (!dog) {
      dog = {
        key,
        registration: result.registrationNumber,
        name: profile?.name?.trim() || result.dogName,
        ownerName: profile?.ownerName ?? null,
        breeder: profile?.breeder ?? null,
        handlerName: profile?.handlerName ?? null,
        birthDate: profile?.birthDate ?? kennelDog?.birth_date ?? null,
        sex: profile?.sex ?? kennelDog?.sex ?? null,
        ours: Boolean(kennelDog),
        appearances: 0,
        certs: [],
        mr: 0,
        lastClass: null,
        lastClassDate: null,
        results: [],
      };
      byDog.set(key, dog);
    }
    dog.appearances += 1;
    if (result.breedAwards.includes('MR')) dog.mr += 1;
    dog.results.push(result);
  }

  for (const dog of byDog.values()) {
    dog.results.sort(compareResults);
    const latest = dog.results[dog.results.length - 1];
    dog.lastClass = latest?.classCode ?? null;
    dog.lastClassDate = latest?.date ?? null;
    dog.certs = countClassCertificates(dog.results);
  }

  const needle = normalizeKey(query);
  const dogs = [...byDog.values()]
    .filter((dog) => (scope === 'nossos' ? dog.ours : scope === 'rivais' ? !dog.ours : true))
    .filter((dog) => {
      if (!needle) return true;
      return (
        normalizeKey(dog.name).includes(needle) ||
        normalizeKey(dog.registration ?? '').includes(needle) ||
        normalizeKey(dog.ownerName ?? '').includes(needle)
      );
    })
    .sort(
      (a, b) =>
        b.mr - a.mr ||
        validCertificates(b, 'CAC') - validCertificates(a, 'CAC') ||
        a.name.localeCompare(b.name, 'pt-BR'),
    );

  return { dogs, records: buildRecords(results, dogs), shown: dogs.length };
}

function buildRecords(results: PistaResult[], dogs: BreedDog[]): BreedRecord[] {
  const mr = leader(dogs, (dog) => dog.mr);
  const cac = leader(dogs, (dog) => validCertificates(dog, 'CAC'));
  const shows = leader(dogs, (dog) => dog.appearances);
  const biggest = biggestEntry(results);
  return [
    record('Recorde de MR', mr ? String(mr.dog.mr) : '—', mr ? mr.text : 'Nenhum melhor da raça no recorte'),
    record(
      'Mais CAC',
      cac ? String(validCertificates(cac.dog, 'CAC')) : '—',
      cac ? `${cac.text} · um por árbitro` : 'Nenhum CAC no recorte',
    ),
    record(
      'Mais exposições',
      shows ? String(shows.dog.appearances) : '—',
      shows ? shows.text : 'Nenhuma participação no recorte',
    ),
    record('Maior entrada', biggest ? String(biggest.count) : '—', biggest ? biggest.text : 'Nenhuma exposição'),
  ];
}

function leader(
  dogs: BreedDog[],
  value: (dog: BreedDog) => number,
): { dog: BreedDog; text: string } | null {
  const ranked = dogs.filter((dog) => value(dog) > 0).sort((a, b) => value(b) - value(a) || a.name.localeCompare(b.name, 'pt-BR'));
  const top = ranked[0];
  if (!top) return null;
  const ties = ranked.filter((dog) => value(dog) === value(top)).length - 1;
  const extra = ties > 0 ? ` e mais ${ties}` : '';
  return { dog: top, text: `${top.name}${extra}` };
}

function biggestEntry(results: PistaResult[]): { count: number; text: string } | null {
  const shows = new Map<string, { rows: number; present: number | null; text: string }>();
  for (const result of results) {
    const key = `${result.sourceEventId}|${result.showName}`;
    const current = shows.get(key) ?? {
      rows: 0,
      present: null,
      text: `${result.showName} · ${result.eventName}`,
    };
    current.rows += 1;
    if (result.dogsPresent != null) current.present = Math.max(current.present ?? 0, result.dogsPresent);
    shows.set(key, current);
  }
  const ranked = [...shows.values()]
    .map((show) => ({ count: show.present ?? show.rows, text: show.text }))
    .sort((a, b) => b.count - a.count);
  return ranked[0] ?? null;
}

function record(label: string, value: string, detail: string): BreedRecord {
  return { label, value, detail };
}
