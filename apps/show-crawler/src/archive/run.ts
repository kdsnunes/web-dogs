import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { appRoot, type Config } from '../config';
import { normalizeKey } from '../core/text';
import { createSupabase, loadSupabaseTargets } from '../sinks/supabase';
import {
  groupEntries,
  kennelGaps,
  mapDog,
  type ArchiveDog,
  type ArchiveEntry,
  type ArchivedDogRow,
  type ArchivedEvent,
  type KennelAppearance,
} from './map';

const SOURCE = 'dogshow';
const BREED_ID = '127';
const BREED_NAME = 'SHIBA';
const STATE_FILE = '.import-state.json';

export interface ImportOptions {
  config: Config;
  /** Pasta `crawler/data`. Padrão: o arquivo do sistema de gestão. */
  dir?: string;
  dryRun?: boolean;
  force?: boolean;
  watch?: boolean;
  intervalMs?: number;
  log?: { info(message: string): void; warn(message: string): void };
}

interface ImportState {
  files: Record<string, { sha256: string; importedAt: string }>;
}

export function defaultArchiveDir(): string {
  return join(appRoot, '../ninpozan-management/crawler/data');
}

/** Lê o arquivo JSON local e grava nas tabelas `crawl_*`. Repetir o comando não duplica. */
export async function runArchiveImport(options: ImportOptions): Promise<number> {
  const log = options.log ?? consoleLog;
  const dir = options.dir ?? defaultArchiveDir();
  if (!options.config.supabaseUrl || !options.config.supabaseServiceRoleKey) {
    log.warn('Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no .env do coletor.');
    return 1;
  }
  const db = createSupabase(options.config.supabaseUrl, options.config.supabaseServiceRoleKey);
  const interval = Math.max(options.intervalMs ?? 60_000, 15_000);

  for (;;) {
    const code = await importOnce(db, dir, options, log);
    if (!options.watch) return code;
    if (code === 1) return code;
    await sleep(interval);
  }
}

async function importOnce(
  db: SupabaseClient,
  dir: string,
  options: ImportOptions,
  log: NonNullable<ImportOptions['log']>,
): Promise<number> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    log.warn(`Pasta não encontrada: ${dir}`);
    return 1;
  }

  const state = await readState(join(dir, STATE_FILE));
  const targets = await loadSupabaseTargets(db);
  const kennelKeys = new Set<string>();
  for (const target of targets) {
    if (target.registrationNumber) kennelKeys.add(normalizeKey(target.registrationNumber));
    if (target.registeredName) kennelKeys.add(normalizeKey(target.registeredName));
  }

  let failed = false;
  const dogFile = names.includes('caes.json') ? 'caes.json' : null;
  if (dogFile) {
    const outcome = await importDogs(db, dir, dogFile, state, options, log);
    if (outcome === 'failed') failed = true;
  }

  const resultFiles = names.filter((name) => /^resultados_\d{4}\.json$/.test(name)).sort();
  if (resultFiles.length === 0) log.info('Nenhum resultados_AAAA.json na pasta.');
  for (const file of resultFiles) {
    const outcome = await importResults(db, dir, file, state, kennelKeys, options, log);
    if (outcome === 'failed') failed = true;
  }

  if (!options.dryRun) await writeState(join(dir, STATE_FILE), state);
  return failed ? 2 : 0;
}

type Outcome = 'imported' | 'unchanged' | 'failed';

async function importDogs(
  db: SupabaseClient,
  dir: string,
  file: string,
  state: ImportState,
  options: ImportOptions,
  log: NonNullable<ImportOptions['log']>,
): Promise<Outcome> {
  const full = join(dir, file);
  const bytes = await readFile(full);
  const hash = sha256(bytes);
  if (!options.force && state.files[file]?.sha256 === hash) {
    log.info(`${file}: sem alteração.`);
    return 'unchanged';
  }
  let parsed: Record<string, ArchiveDog>;
  try {
    parsed = JSON.parse(bytes.toString('utf8')) as Record<string, ArchiveDog>;
  } catch {
    log.warn(`${file}: JSON incompleto; fica para a próxima passagem.`);
    return 'failed';
  }
  const rows = Object.entries(parsed)
    .map(([rg, dog]) => mapDog({ ...dog, rg: dog.rg ?? rg }))
    .filter((row): row is ArchivedDogRow => row !== null);
  log.info(`${file}: ${rows.length} cão(ões) da raça.`);
  if (options.dryRun) return 'unchanged';

  const missing = await dogsTableMissing(db);
  if (missing) {
    log.warn(
      'A tabela crawl_dogs ainda não existe. Rode a migração 0015_crawl_dogs.sql no Supabase. ' +
        'Os resultados seguem; o proprietário de cada cão entra depois que a tabela existir.',
    );
    return 'failed';
  }
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await db.from('crawl_dogs').upsert(rows.slice(i, i + 200), {
      onConflict: 'registration_number',
    });
    if (error) {
      log.warn(`${file}: ${error.message}`);
      return 'failed';
    }
  }
  await remember(db, file, hash, rows.length);
  state.files[file] = { sha256: hash, importedAt: new Date().toISOString() };
  return 'imported';
}

async function importResults(
  db: SupabaseClient,
  dir: string,
  file: string,
  state: ImportState,
  kennelKeys: Set<string>,
  options: ImportOptions,
  log: NonNullable<ImportOptions['log']>,
): Promise<Outcome> {
  const full = join(dir, file);
  const bytes = await readFile(full);
  const hash = sha256(bytes);
  if (!options.force && state.files[file]?.sha256 === hash) {
    log.info(`${file}: sem alteração.`);
    return 'unchanged';
  }
  let entries: ArchiveEntry[];
  try {
    entries = JSON.parse(bytes.toString('utf8')) as ArchiveEntry[];
    if (!Array.isArray(entries)) throw new Error('não é uma lista');
  } catch {
    log.warn(`${file}: JSON incompleto; fica para a próxima passagem.`);
    return 'failed';
  }

  const { events, warnings } = groupEntries(entries);
  for (const warning of warnings) log.warn(`${file}: ${warning}`);
  const shows = events.reduce((sum, event) => sum + event.shows.length, 0);
  const results = events.reduce(
    (sum, event) => sum + event.shows.reduce((inner, show) => inner + show.results.length, 0),
    0,
  );
  log.info(`${file}: ${events.length} evento(s), ${shows} exposição(ões), ${results} participação(ões).`);
  if (options.dryRun) return 'unchanged';

  let failed = false;
  for (const event of events) {
    try {
      await saveEvent(db, event, kennelKeys, log);
    } catch (error) {
      failed = true;
      log.warn(`${event.date} ${event.name} (${event.sourceEventId}): ${messageOf(error)}`);
    }
  }
  if (failed) return 'failed';
  await remember(db, file, hash, results);
  state.files[file] = { sha256: hash, importedAt: new Date().toISOString() };
  log.info(`${file}: gravado.`);
  return 'imported';
}

async function saveEvent(
  db: SupabaseClient,
  event: ArchivedEvent,
  kennelKeys: Set<string>,
  log: NonNullable<ImportOptions['log']>,
): Promise<void> {
  const now = new Date().toISOString();
  const { data: row, error: upsertError } = await db
    .from('crawl_events')
    .upsert(
      {
        source: SOURCE,
        source_event_id: event.sourceEventId,
        name: event.name,
        event_date: event.date,
        city: event.city,
        country: 'BR',
        has_results: true,
        results_collected_at: null,
        last_seen_at: now,
      },
      { onConflict: 'source,source_event_id' },
    )
    .select('id')
    .single();
  if (upsertError) throw new Error(upsertError.message);
  const eventId = (row as { id: string }).id;

  const before = await appearancesOf(db, eventId);
  const { error: deleteError } = await db.from('crawl_judgements').delete().eq('event_id', eventId);
  if (deleteError) throw new Error(deleteError.message);

  const after: KennelAppearance[] = [];
  if (event.shows.length > 0) {
    const { data: inserted, error: insertError } = await db
      .from('crawl_judgements')
      .insert(
        event.shows.map((show) => ({
          event_id: eventId,
          source_show_id: show.sourceShowId,
          show_name: show.showName,
          breed_id: BREED_ID,
          breed_name: BREED_NAME,
          judge: show.judge,
          dogs_present: show.dogsPresent,
        })),
      )
      .select('id, source_show_id');
    if (insertError) throw new Error(insertError.message);
    const ids = new Map(
      ((inserted ?? []) as { id: string; source_show_id: string }[]).map((item) => [item.source_show_id, item.id]),
    );
    const resultRows = [];
    for (const show of event.shows) {
      const judgementId = ids.get(show.sourceShowId);
      if (!judgementId) throw new Error(`exposição ${show.sourceShowId} não voltou do banco`);
      for (const result of show.results) {
        after.push({
          showId: show.sourceShowId,
          registration: result.registrationNumber,
          name: result.dogName,
        });
        resultRows.push({
          judgement_id: judgementId,
          registration_number: result.registrationNumber,
          dog_name: result.dogName,
          catalog_number: result.catalogNumber,
          sex: result.sex,
          class_code: result.classCode,
          placement: result.placement,
          awards_raw: result.awardsRaw,
          awards: result.awards,
          sex_awards: result.sexAwards,
          breed_awards: result.breedAwards,
          points: result.points,
        });
      }
    }
    for (let i = 0; i < resultRows.length; i += 200) {
      const { error } = await db.from('crawl_results').insert(resultRows.slice(i, i + 200));
      if (error) throw new Error(error.message);
    }
  }

  for (const gap of kennelGaps(before, after, kennelKeys)) {
    log.warn(`${event.sourceEventId}: ${gap}`);
  }

  const { error: markError } = await db
    .from('crawl_events')
    .update({ results_collected_at: new Date().toISOString() })
    .eq('id', eventId);
  if (markError) throw new Error(markError.message);
}

async function appearancesOf(db: SupabaseClient, eventId: string): Promise<KennelAppearance[]> {
  const { data: judgements, error } = await db
    .from('crawl_judgements')
    .select('id, source_show_id')
    .eq('event_id', eventId);
  if (error) throw new Error(error.message);
  const rows = (judgements ?? []) as { id: string; source_show_id: string }[];
  if (rows.length === 0) return [];
  const showOf = new Map(rows.map((row) => [row.id, row.source_show_id]));
  const { data: results, error: resultsError } = await db
    .from('crawl_results')
    .select('judgement_id, registration_number, dog_name')
    .in(
      'judgement_id',
      rows.map((row) => row.id),
    );
  if (resultsError) throw new Error(resultsError.message);
  return ((results ?? []) as { judgement_id: string; registration_number: string | null; dog_name: string }[]).map(
    (row) => ({
      showId: showOf.get(row.judgement_id) ?? '',
      registration: row.registration_number,
      name: row.dog_name,
    }),
  );
}

async function dogsTableMissing(db: SupabaseClient): Promise<boolean> {
  const { error } = await db.from('crawl_dogs').select('registration_number').limit(1);
  if (!error) return false;
  return /crawl_dogs|schema cache|PGRST205/i.test(error.message);
}

async function remember(db: SupabaseClient, path: string, hash: string, entryCount: number): Promise<void> {
  const { error } = await db.from('crawl_imports').upsert(
    { path, content_hash: hash, entry_count: entryCount, imported_at: new Date().toISOString() },
    { onConflict: 'path' },
  );
  if (error && !/crawl_imports|schema cache|PGRST205/i.test(error.message)) {
    throw new Error(error.message);
  }
}

async function readState(file: string): Promise<ImportState> {
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8')) as ImportState;
    return parsed.files ? parsed : { files: {} };
  } catch {
    return { files: {} };
  }
}

async function writeState(file: string, state: ImportState): Promise<void> {
  await writeFile(file, `${JSON.stringify(state, null, 2)}\n`);
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const consoleLog = {
  info: (message: string) => console.log(message),
  warn: (message: string) => console.warn(`AVISO: ${message}`),
};
