import type { DogResult } from '../core/model';
import { normalizeKey } from '../core/text';
import { parseAwards, parseSiglas } from '../sources/dogshow/parse';

/** Uma linha de `resultados_AAAA.json`, no formato de `crawler/data/schema.json`. */
export interface ArchiveEntry {
  event_code?: string;
  club?: string | null;
  event_date_iso?: string | null;
  city?: string | null;
  show_id?: string;
  show_name?: string | null;
  judge?: string | null;
  catalog_no?: string | null;
  dog_name?: string | null;
  dog_rg?: string | null;
  sex?: string | null;
  class?: string | null;
  placing?: string | null;
  titles?: string[] | null;
  titles_raw?: string | null;
  awards?: string[] | null;
  award_sex_column_raw?: string | null;
  award_breed_column_raw?: string | null;
  points?: Record<string, number | null> | null;
  dogs_present?: number | null;
}

/** Um cão de `caes.json`. */
export interface ArchiveDog {
  rg?: string;
  nome?: string | null;
  raca?: string | null;
  sexo?: string | null;
  nascimento?: string | null;
  microchip?: string | null;
  pai?: string | null;
  mae?: string | null;
  criador?: string | null;
  proprietario?: string | null;
  responsavel_dogshow?: string | null;
  record_available?: boolean;
  source_file?: string | null;
  first_seen_event?: string | null;
  events_seen?: string[] | null;
}

export interface ArchivedShow {
  sourceShowId: string;
  showName: string;
  judge: string | null;
  dogsPresent: number | null;
  results: DogResult[];
}

export interface ArchivedEvent {
  sourceEventId: string;
  name: string;
  date: string;
  city: string | null;
  shows: ArchivedShow[];
}

export interface ArchivedDogRow {
  registration_number: string;
  name: string | null;
  breed: string;
  sex: string | null;
  birth_date: string | null;
  microchip: string | null;
  sire: string | null;
  dam: string | null;
  breeder: string | null;
  owner_name: string | null;
  handler_name: string | null;
  record_available: boolean;
  source_file: string | null;
  first_seen_event: string | null;
  events_seen: string[];
}

/** As colunas de ponto do DogShow, com os mesmos nomes que o coletor ao vivo grava. */
const POINT_KEYS: Record<string, string> = {
  cbkc: 'cbkc',
  ds_geral: 'dsgeral',
  ds_grupo: 'dsgrupo',
  ds_raca: 'dsraca',
  ds_criador: 'dscri',
};

const BREED_AWARDS = new Set(['MI', 'MF', 'MJ', 'MV', 'MR']);

export function groupEntries(entries: ArchiveEntry[]): { events: ArchivedEvent[]; warnings: string[] } {
  const warnings: string[] = [];
  const events = new Map<string, ArchivedEvent>();
  const shows = new Map<string, ArchivedShow>();

  for (const entry of entries) {
    const eventId = entry.event_code?.trim() ?? '';
    const showId = entry.show_id?.trim() ?? '';
    const date = entry.event_date_iso?.trim() ?? '';
    if (!eventId || !showId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      warnings.push(
        `linha ignorada: evento "${eventId || '—'}", exposição "${showId || '—'}", data "${date || '—'}"`,
      );
      continue;
    }
    const dogName = entry.dog_name?.trim() || 'Cão sem nome';

    let event = events.get(eventId);
    if (!event) {
      event = {
        sourceEventId: eventId,
        name: entry.club?.trim() || eventId,
        date,
        city: entry.city?.trim() || null,
        shows: [],
      };
      events.set(eventId, event);
    }

    const showKey = `${eventId}:${showId}`;
    let show = shows.get(showKey);
    if (!show) {
      show = {
        sourceShowId: showId,
        showName: entry.show_name?.trim() || `Exposição ${showId}`,
        judge: entry.judge?.trim() || null,
        dogsPresent: entry.dogs_present ?? null,
        results: [],
      };
      shows.set(showKey, show);
      event.shows.push(show);
    } else if (entry.dogs_present != null) {
      show.dogsPresent = Math.max(show.dogsPresent ?? 0, entry.dogs_present);
    }

    show.results.push(toDogResult(entry, dogName));
  }

  for (const event of events.values()) {
    event.shows.sort((a, b) => a.sourceShowId.localeCompare(b.sourceShowId, 'pt-BR', { numeric: true }));
  }
  return {
    events: [...events.values()].sort((a, b) => a.date.localeCompare(b.date) || a.sourceEventId.localeCompare(b.sourceEventId)),
    warnings,
  };
}

export function toDogResult(entry: ArchiveEntry, dogName: string): DogResult {
  const sex = entry.sex?.toUpperCase();
  const listed = (entry.awards ?? []).map((code) => code.toUpperCase());
  const breed = new Set<string>([
    ...parseSiglas(entry.award_breed_column_raw ?? ''),
    ...listed.filter((code) => BREED_AWARDS.has(code)),
  ]);
  const sexAwards = new Set<string>([
    ...parseSiglas(entry.award_sex_column_raw ?? ''),
    ...listed.filter((code) => code === 'MSO'),
  ]);
  const points: Record<string, number | null> = {};
  for (const [from, to] of Object.entries(POINT_KEYS)) {
    const value = entry.points?.[from];
    if (value !== undefined) points[to] = value;
  }
  const raw = entry.titles_raw?.trim() || (entry.titles ?? []).join(' ');
  return {
    registrationNumber: entry.dog_rg?.trim() || null,
    dogName,
    catalogNumber: entry.catalog_no?.trim() || null,
    sex: sex === 'M' || sex === 'F' ? sex : null,
    classCode: entry.class?.trim() || null,
    placement: entry.placing?.trim() || null,
    awardsRaw: raw,
    awards: parseAwards(raw),
    sexAwards: [...sexAwards],
    breedAwards: [...breed],
    points,
  };
}

export function mapDog(raw: ArchiveDog): ArchivedDogRow | null {
  const registration = (raw.rg ?? '').trim();
  if (!registration) return null;
  const birth = raw.nascimento?.trim() ?? '';
  return {
    registration_number: registration,
    name: raw.nome?.trim() || null,
    breed: raw.raca?.trim() || 'SHIBA',
    sex: raw.sexo?.trim() || null,
    birth_date: /^\d{4}-\d{2}-\d{2}$/.test(birth) ? birth : null,
    microchip: raw.microchip?.trim() || null,
    sire: raw.pai?.trim() || null,
    dam: raw.mae?.trim() || null,
    breeder: raw.criador?.trim() || null,
    owner_name: raw.proprietario?.trim() || null,
    handler_name: raw.responsavel_dogshow?.trim() || null,
    record_available: raw.record_available === true,
    source_file: raw.source_file?.trim() || null,
    first_seen_event: raw.first_seen_event?.trim() || null,
    events_seen: (raw.events_seen ?? []).filter((id) => id.trim()),
  };
}

export interface KennelAppearance {
  showId: string;
  registration: string | null;
  name: string;
}

/**
 * Aparições de cães do canil que existiam antes e não voltaram no arquivo novo.
 * A chave é a mesma da tela: registro, e o nome registrado como reserva.
 */
export function kennelGaps(
  before: KennelAppearance[],
  after: KennelAppearance[],
  kennelKeys: Set<string>,
): string[] {
  const kept = new Set(after.filter((row) => isKennel(row, kennelKeys)).map(appearanceKey));
  const gaps: string[] = [];
  const seen = new Set<string>();
  for (const row of before) {
    if (!isKennel(row, kennelKeys)) continue;
    const key = appearanceKey(row);
    if (kept.has(key) || seen.has(key)) continue;
    seen.add(key);
    gaps.push(
      `${row.name} (${row.registration ?? 'sem registro'}) não voltou na exposição ${row.showId}`,
    );
  }
  return gaps;
}

function isKennel(row: KennelAppearance, kennelKeys: Set<string>): boolean {
  const reg = row.registration ? normalizeKey(row.registration) : '';
  if (reg && kennelKeys.has(reg)) return true;
  return kennelKeys.has(normalizeKey(row.name));
}

function appearanceKey(row: KennelAppearance): string {
  const id = row.registration ? normalizeKey(row.registration) : normalizeKey(row.name);
  return `${row.showId}|${id}`;
}
