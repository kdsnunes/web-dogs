import { supabase } from '@/lib/supabase';
import type { BreedProfile } from './breed';
import type { DogIdentity, PistaAward, PistaEvent, PistaResult } from './pista';

const PAGE_SIZE = 1000;

interface EventRow {
  id: string;
  source: string;
  source_event_id: string;
  name: string;
  event_date: string;
  city: string | null;
  state: string | null;
  has_results: boolean;
  registration_open: boolean;
  results_collected_at: string | null;
  last_seen_at: string;
}

/** Calendário coletado de todas as fontes, em um ano. */
export async function listPistaEvents(year: number): Promise<PistaEvent[]> {
  const { data, error } = await supabase
    .from('crawl_events')
    .select(
      'id, source, source_event_id, name, event_date, city, state, has_results, registration_open, results_collected_at, last_seen_at',
    )
    .gte('event_date', `${year}-01-01`)
    .lt('event_date', `${year + 1}-01-01`)
    .order('event_date')
    .order('name');
  if (error) throw error;
  return ((data ?? []) as EventRow[]).map((row) => ({
    id: row.id,
    source: row.source,
    sourceEventId: row.source_event_id,
    name: row.name,
    date: row.event_date,
    city: row.city,
    state: row.state,
    hasResults: row.has_results,
    registrationOpen: row.registration_open,
    resultsCollectedAt: row.results_collected_at,
    lastSeenAt: row.last_seen_at,
  }));
}

const RESULT_COLUMNS =
  'id, registration_number, dog_name, class_code, placement, awards_raw, awards, sex_awards, breed_awards, ' +
  'crawl_judgements!inner(show_name, judge, dogs_present, ' +
  'crawl_events!inner(source, source_event_id, name, event_date, city, state))';

interface ResultRow {
  id: string;
  registration_number: string | null;
  dog_name: string;
  class_code: string | null;
  placement: string | null;
  awards_raw: string;
  awards: PistaAward[] | null;
  sex_awards: string[] | null;
  breed_awards: string[] | null;
  crawl_judgements: {
    show_name: string;
    judge: string | null;
    dogs_present: number | null;
    crawl_events: {
      source: string;
      source_event_id: string;
      name: string;
      event_date: string;
      city: string | null;
      state: string | null;
    };
  };
}

function toResult(row: ResultRow): PistaResult {
  const judgement = row.crawl_judgements;
  const event = judgement.crawl_events;
  return {
    id: row.id,
    date: event.event_date,
    source: event.source,
    sourceEventId: event.source_event_id,
    eventName: event.name,
    city: event.city,
    state: event.state,
    showName: judgement.show_name,
    judge: judgement.judge,
    dogsPresent: judgement.dogs_present,
    registrationNumber: row.registration_number,
    dogName: row.dog_name,
    classCode: row.class_code,
    placement: row.placement,
    awardsRaw: row.awards_raw,
    awards: row.awards ?? [],
    sexAwards: row.sex_awards ?? [],
    breedAwards: row.breed_awards ?? [],
  };
}

/** Lê todas as páginas de uma consulta filtrada por uma coluna (o servidor limita a 1000 linhas). */
async function fetchResultsBy(column: 'registration_number' | 'dog_name', values: string[]) {
  const rows: ResultRow[] = [];
  if (values.length === 0) return rows;
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('crawl_results')
      .select(RESULT_COLUMNS)
      .in(column, values)
      .order('id')
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const page = (data ?? []) as unknown as ResultRow[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

/**
 * Resultados de pista dos cães informados. Busca pelo número de registro e, como reserva,
 * pelo nome registrado (a fonte às vezes grafa o registro de outra forma).
 */
export async function listPistaResults(dogs: DogIdentity[]): Promise<PistaResult[]> {
  const unique = (values: (string | null)[]) => [
    ...new Set(values.map((v) => v?.trim() ?? '').filter(Boolean)),
  ];
  const [byRegistration, byName] = await Promise.all([
    fetchResultsBy('registration_number', unique(dogs.map((d) => d.registration_number))),
    fetchResultsBy('dog_name', unique(dogs.map((d) => d.registered_name))),
  ]);
  const rows = new Map<string, ResultRow>();
  for (const row of [...byRegistration, ...byName]) rows.set(row.id, row);
  return [...rows.values()].map(toResult);
}

async function fetchByIds<T>(table: 'crawl_judgements' | 'crawl_results', column: string, ids: string[], columns: string) {
  const rows: T[] = [];
  for (let index = 0; index < ids.length; index += 150) {
    const slice = ids.slice(index, index + 150);
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await supabase
        .from(table)
        .select(columns)
        .in(column, slice)
        .order('id')
        .range(from, from + PAGE_SIZE - 1);
      if (error) throw error;
      const page = (data ?? []) as T[];
      rows.push(...page);
      if (page.length < PAGE_SIZE) break;
    }
  }
  return rows;
}

/**
 * Todos os cães da raça em um ano. Os títulos do canil não usam esta lista:
 * eles continuam em `listPistaResults`, restrita ao cadastro.
 */
export async function listBreedResults(year: number | null): Promise<PistaResult[]> {
  const eventIds = await listCollectedEventIds(year);
  if (eventIds.length === 0) return [];
  const judgements = await fetchByIds<{ id: string }>('crawl_judgements', 'event_id', eventIds, 'id');
  const judgementIds = judgements.map((judgement) => judgement.id);
  if (judgementIds.length === 0) return [];
  const rows = await fetchByIds<ResultRow>('crawl_results', 'judgement_id', judgementIds, RESULT_COLUMNS);
  return rows.map(toResult);
}

/** Anos que já têm resultado coletado, do mais recente ao mais antigo. */
export async function listBreedYears(): Promise<number[]> {
  const years = new Set<number>();
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('crawl_events')
      .select('event_date')
      .not('results_collected_at', 'is', null)
      .order('event_date', { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const page = (data ?? []) as { event_date: string }[];
    for (const row of page) {
      const year = Number(row.event_date.slice(0, 4));
      if (Number.isInteger(year)) years.add(year);
    }
    if (page.length < PAGE_SIZE) break;
  }
  return [...years].sort((a, b) => b - a);
}

async function listCollectedEventIds(year: number | null): Promise<string[]> {
  const ids: string[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = supabase
      .from('crawl_events')
      .select('id')
      .not('results_collected_at', 'is', null)
      .order('id')
      .range(from, from + PAGE_SIZE - 1);
    if (year != null) {
      query = query.gte('event_date', `${year}-01-01`).lt('event_date', `${year + 1}-01-01`);
    }
    const { data, error } = await query;
    if (error) throw error;
    const page = (data ?? []) as { id: string }[];
    ids.push(...page.map((event) => event.id));
    if (page.length < PAGE_SIZE) return ids;
  }
}

/** Cadastro dos cães vistos em pista. Lista vazia enquanto a migração 0015 não rodou. */
export async function listBreedProfiles(): Promise<BreedProfile[]> {
  const rows: BreedProfile[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('crawl_dogs')
      .select('registration_number, name, owner_name, breeder, handler_name, birth_date, sex')
      .order('registration_number')
      .range(from, from + PAGE_SIZE - 1);
    if (error) {
      if (/crawl_dogs|schema cache|PGRST205/i.test(error.message)) return [];
      throw error;
    }
    const page = (data ?? []) as {
      registration_number: string;
      name: string | null;
      owner_name: string | null;
      breeder: string | null;
      handler_name: string | null;
      birth_date: string | null;
      sex: string | null;
    }[];
    rows.push(
      ...page.map((row) => ({
        registrationNumber: row.registration_number,
        name: row.name,
        ownerName: row.owner_name,
        breeder: row.breeder,
        handlerName: row.handler_name,
        birthDate: row.birth_date,
        sex: row.sex,
      })),
    );
    if (page.length < PAGE_SIZE) return rows;
  }
}
