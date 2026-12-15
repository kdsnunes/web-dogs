import { compareResults, normalizeKey, type DogIdentity, type PistaResult } from './pista';

/** Certificado de campeonato da classe. CGC, CACIB e reserva não entram. */
const CHAMPIONSHIP = new Set(['CAC', 'CCJ', 'CCF', 'CCI', 'CCV']);

export interface BreedProfile {
  registrationNumber: string;
  name: string | null;
  ownerName: string | null;
  breeder: string | null;
  handlerName: string | null;
}

export interface BreedDog {
  key: string;
  registration: string | null;
  name: string;
  ownerName: string | null;
  breeder: string | null;
  ours: boolean;
  appearances: number;
  cc: number;
  mr: number;
  results: PistaResult[];
}

export interface BreedRecord {
  label: string;
  value: string;
  detail: string;
}

export type BreedScope = 'todos' | 'nossos' | 'rivais';

export function championshipCount(result: PistaResult): number {
  const seen = new Set<string>();
  for (const award of result.awards) {
    const key = normalizeKey(award.code);
    if (CHAMPIONSHIP.has(key)) seen.add(key);
  }
  return seen.size;
}

export function summarizeBreed(
  results: PistaResult[],
  kennel: DogIdentity[],
  profiles: BreedProfile[],
  scope: BreedScope,
  query: string,
): { dogs: BreedDog[]; records: BreedRecord[]; shown: number } {
  const kennelByReg = new Map<string, string>();
  const kennelByName = new Set<string>();
  for (const dog of kennel) {
    const reg = dog.registration_number ? normalizeKey(dog.registration_number) : '';
    const name = dog.registered_name ? normalizeKey(dog.registered_name) : '';
    if (reg) kennelByReg.set(reg, dog.id);
    if (name) kennelByName.add(name);
  }
  const profileByReg = new Map(profiles.map((profile) => [normalizeKey(profile.registrationNumber), profile]));

  const byDog = new Map<string, BreedDog>();
  for (const result of results) {
    const reg = result.registrationNumber ? normalizeKey(result.registrationNumber) : '';
    const nameKey = normalizeKey(result.dogName);
    const key = reg || nameKey;
    if (!key) continue;
    const ours = (reg !== '' && kennelByReg.has(reg)) || kennelByName.has(nameKey);
    const profile = reg ? profileByReg.get(reg) : undefined;
    let dog = byDog.get(key);
    if (!dog) {
      dog = {
        key,
        registration: result.registrationNumber,
        name: profile?.name?.trim() || result.dogName,
        ownerName: profile?.ownerName ?? null,
        breeder: profile?.breeder ?? null,
        ours,
        appearances: 0,
        cc: 0,
        mr: 0,
        results: [],
      };
      byDog.set(key, dog);
    }
    dog.appearances += 1;
    dog.cc += championshipCount(result);
    if (result.breedAwards.includes('MR')) dog.mr += 1;
    dog.results.push(result);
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
    .sort((a, b) => b.mr - a.mr || b.cc - a.cc || a.name.localeCompare(b.name, 'pt-BR'));

  for (const dog of dogs) dog.results.sort(compareResults);

  return { dogs, records: buildRecords(results, dogs), shown: dogs.length };
}

function buildRecords(results: PistaResult[], dogs: BreedDog[]): BreedRecord[] {
  const mr = leader(dogs, (dog) => dog.mr);
  const cc = leader(dogs, (dog) => dog.cc);
  const shows = leader(dogs, (dog) => dog.appearances);
  const biggest = biggestEntry(results);
  return [
    record('Recorde de MR', mr ? String(mr.dog.mr) : '—', mr ? mr.text : 'Nenhum melhor da raça no recorte'),
    record('Recorde de CC', cc ? String(cc.dog.cc) : '—', cc ? cc.text : 'Nenhum CC no recorte'),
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
