// Resultados de pista coletados pelo show-crawler (tabelas crawl_*), já no formato que o
// sistema de gestão usa. Aqui ficam só tipos e funções puras; o acesso ao banco está em
// pistaApi.ts.

export interface PistaAward {
  code: string;
  points: number | null;
}

/** A linha de um cão em um julgamento de raça, com os dados da exposição e do evento. */
export interface PistaResult {
  id: string;
  /** Data do evento (yyyy-mm-dd). A fonte publica a data do evento, não a de cada exposição. */
  date: string;
  source: string;
  sourceEventId: string;
  eventName: string;
  city: string | null;
  state: string | null;
  showName: string;
  judge: string | null;
  dogsPresent: number | null;
  registrationNumber: string | null;
  dogName: string;
  classCode: string | null;
  placement: string | null;
  awardsRaw: string;
  awards: PistaAward[];
  sexAwards: string[];
  breedAwards: string[];
}

/** Um evento do calendário de uma fonte. */
export interface PistaEvent {
  id: string;
  source: string;
  sourceEventId: string;
  name: string;
  date: string;
  city: string | null;
  state: string | null;
  hasResults: boolean;
  registrationOpen: boolean;
  /** Última vez em que os resultados do evento foram coletados por completo. */
  resultsCollectedAt: string | null;
  /** Última vez em que o evento foi visto no calendário da fonte. */
  lastSeenAt: string;
}

/** Chave de comparação: sem acentos, maiúscula, só letras e números (igual à do crawler). */
export function normalizeKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '');
}

export interface DogIdentity {
  id: string;
  registration_number: string | null;
  registered_name: string | null;
}

/**
 * Distribui os resultados entre os cães do canil. O número de registro é o critério
 * principal; o nome registrado serve de reserva. Resultados que não casam com nenhum cão
 * voltam em `unmatched`, para nunca sumirem em silêncio.
 */
export function groupResultsByDog(
  dogs: DogIdentity[],
  results: PistaResult[],
): { byDog: Map<string, PistaResult[]>; unmatched: PistaResult[] } {
  const byRegistration = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const dog of dogs) {
    const reg = dog.registration_number ? normalizeKey(dog.registration_number) : '';
    const name = dog.registered_name ? normalizeKey(dog.registered_name) : '';
    if (reg) byRegistration.set(reg, dog.id);
    if (name) byName.set(name, dog.id);
  }

  const byDog = new Map<string, PistaResult[]>();
  const unmatched: PistaResult[] = [];
  for (const result of results) {
    const reg = result.registrationNumber ? normalizeKey(result.registrationNumber) : '';
    const dogId = (reg && byRegistration.get(reg)) || byName.get(normalizeKey(result.dogName));
    if (!dogId) {
      unmatched.push(result);
      continue;
    }
    const list = byDog.get(dogId) ?? [];
    list.push(result);
    byDog.set(dogId, list);
  }
  for (const list of byDog.values()) list.sort(compareResults);
  return { byDog, unmatched };
}

/** Ordem cronológica; dentro do mesmo dia, pelo nome da exposição. */
export function compareResults(a: PistaResult, b: PistaResult): number {
  return a.date.localeCompare(b.date) || a.showName.localeCompare(b.showName, 'pt-BR', { numeric: true });
}

/** Endereço público dos resultados de um evento na fonte, quando a fonte tem um. */
export function sourceResultsUrl(source: string, sourceEventId: string): string | null {
  if (source === 'dogshow') {
    return `https://www.dogshow.com.br/Resultados/ativaresultadoget.asp?Evento=${encodeURIComponent(sourceEventId)}`;
  }
  return null;
}

export const sourceLabels: Record<string, string> = {
  dogshow: 'DogShow',
};

export function sourceLabel(source: string): string {
  return sourceLabels[source] ?? source;
}
