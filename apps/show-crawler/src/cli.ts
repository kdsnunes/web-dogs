import { parseArgs } from 'node:util';
import { loadConfig, loadEnvFile, type Config } from './config';
import type { BreedJudgement, DogTarget, ShowEvent } from './core/model';
import { collectResults, type Logger } from './core/pipeline';
import type { Source } from './core/source';
import { dryRun, type Sink } from './core/sink';
import { TargetMatcher } from './core/targets';
import { JsonSink } from './sinks/json';
import { createSupabase, loadSupabaseTargets, SupabaseSink } from './sinks/supabase';
import { collectCirculars } from './circulars/pipeline';
import { ArchiveImport } from './archive/import';
import { createPortugueseOcr } from './circulars/ocr';
import { MemoryCircularStore, SupabaseCircularStore } from './circulars/store';
import { createSource, sourceIds } from './sources';

const HELP = `Uso: npm run crawl -- <comando> [opções]

Comandos
  events     Coleta o calendário de eventos de um ano.
  results    Coleta o calendário e os resultados dos cães do canil.
  circulars  Lê as circulares em PDF e propõe títulos especiais para revisão.
  import     Grava o JSON da pasta crawler/data (todos os cães da raça).

Opções
  --source <id>         Fonte (padrão: dogshow). Disponíveis: ${sourceIds.join(', ')}.
  --year <ano>          Ano do calendário (padrão: ano atual).
  --sink <json|supabase>  Destino (padrão: supabase se configurado no .env, senão json).
  --dry-run             Coleta e mostra o resultado, sem gravar nada.

Opções de "results"
  --event <id>          Coleta só este evento (identificador na fonte).
  --from <aaaa-mm-dd>   Só eventos a partir desta data.
  --to <aaaa-mm-dd>     Só eventos até esta data.
  --force               Recoleta eventos já coletados.
  --recheck-days <n>    Eventos dos últimos n dias são sempre recoletados (padrão: 30).
  --all-dogs            Mantém todos os cães das raças configuradas, não só os do canil.

"circulars" lê, por padrão, as circulares dos eventos entre hoje menos --recheck-days e o fim
do ano. Para o ano inteiro: --from aaaa-01-01. O mesmo arquivo (mesmo hash) não é reprocessado.
A migração 0013_circulars.sql precisa estar aplicada no Supabase.

"import" chama ArchiveImport.run(): lê resultados_AAAA.json e caes.json.
Arquivo sem mudança é pulado. JSON ainda incompleto fica para a próxima passagem.
  --dir <pasta>         Pasta dos JSON (padrão: o crawler/data do sistema de gestão).
  --watch               Repete a leitura enquanto anos antigos ainda estão sendo gravados.
  --interval <segundos> Intervalo do --watch (padrão: 60, mínimo: 15).
  --force               Relê mesmo que o arquivo não tenha mudado.
A coleta diária não usa --watch: chama este comando uma vez, ao terminar.
A migração 0015_crawl_dogs.sql grava o cadastro da raça (proprietário e criador).
`;

const log: Logger = {
  info: (m) => console.log(m),
  warn: (m) => console.warn(`AVISO: ${m}`),
};

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      source: { type: 'string', default: 'dogshow' },
      year: { type: 'string' },
      sink: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      event: { type: 'string' },
      from: { type: 'string' },
      to: { type: 'string' },
      force: { type: 'boolean', default: false },
      'recheck-days': { type: 'string', default: '30' },
      'all-dogs': { type: 'boolean', default: false },
      dir: { type: 'string' },
      watch: { type: 'boolean', default: false },
      interval: { type: 'string', default: '60' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  const command = positionals[0];
  if (values.help || !command) {
    console.log(HELP);
    return values.help ? 0 : 1;
  }
  if (command !== 'events' && command !== 'results' && command !== 'circulars' && command !== 'import') {
    console.error(`Comando desconhecido: "${command}".\n\n${HELP}`);
    return 1;
  }

  loadEnvFile();
  const config = loadConfig();
  if (command === 'import') {
    const intervalSeconds = Number(values.interval);
    if (!Number.isFinite(intervalSeconds) || intervalSeconds <= 0) {
      console.error(`Intervalo inválido: "${values.interval}".`);
      return 1;
    }
    return ArchiveImport.run({
      dir: values.dir,
      dryRun: values['dry-run'],
      force: values.force,
      watch: values.watch,
      intervalMs: intervalSeconds * 1000,
    });
  }
  const today = new Date().toISOString().slice(0, 10);
  const year = Number(values.year ?? today.slice(0, 4));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    console.error(`Ano inválido: "${values.year}".`);
    return 1;
  }
  for (const key of ['from', 'to'] as const) {
    const v = values[key];
    if (v !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(v)) {
      console.error(`Data inválida em --${key}: "${v}" (use aaaa-mm-dd).`);
      return 1;
    }
  }
  const recheckDays = Number(values['recheck-days']);
  if (!Number.isInteger(recheckDays) || recheckDays < 0) {
    console.error(`Valor inválido em --recheck-days: "${values['recheck-days']}".`);
    return 1;
  }

  const source = createSource(values.source ?? 'dogshow', {
    userAgent: config.userAgent,
    minIntervalMs: config.minIntervalMs,
    onWarning: log.warn,
  });
  const realSink = createSink(config, values.sink);
  const sink = values['dry-run'] ? dryRun(realSink) : realSink;

  log.info(`Fonte: ${source.label} · Destino: ${sink.label}`);

  const events = await source.listEvents(year);
  const withResults = events.filter((e) => e.hasResults).length;
  log.info(`Calendário ${year}: ${events.length} evento(s), ${withResults} com resultados publicados.`);
  await sink.saveEvents(events);

  if (command === 'events') {
    if (values['dry-run']) printEvents(events);
    return 0;
  }

  if (command === 'circulars') {
    return collectEventCirculars(events, source, config, values, log);
  }

  let matcher: TargetMatcher | null = null;
  if (!values['all-dogs']) {
    const targets = await loadTargets(config);
    matcher = new TargetMatcher(targets);
    if (matcher.isEmpty) {
      console.error(
        'Nenhum cão do canil para acompanhar. Cadastre o número de registro dos cães no sistema ' +
          'de gestão (com o Supabase configurado no .env), informe CRAWLER_DOG_REGISTRATIONS, ' +
          'ou use --all-dogs para manter todos os cães da raça.',
      );
      return 1;
    }
    log.info(`Cães do canil acompanhados: ${targets.length}.`);
  }

  const selected = events.filter(
    (e) =>
      (!values.event || e.sourceEventId === values.event) &&
      (!values.from || e.date >= values.from) &&
      (!values.to || e.date <= values.to),
  );
  if (values.event && selected.length === 0) {
    console.error(`Evento "${values.event}" não está no calendário de ${year}.`);
    return 1;
  }

  const summary = await collectResults({
    source,
    sink,
    events: selected,
    breeds: config.breeds,
    matcher,
    // Pedir um evento específico é pedir para coletá-lo agora.
    force: values.force || Boolean(values.event),
    recheckDays,
    today,
    log,
    onCollected: printJudgements,
  });

  log.info(
    `\nResumo: ${summary.collected} evento(s) coletado(s), ${summary.skipped} já coletado(s) e ` +
      `pulado(s), ${summary.failed.length} com falha · ${summary.results} resultado(s) em ` +
      `${summary.judgements} julgamento(s).`,
  );
  for (const f of summary.failed) {
    log.warn(`${f.event.date} ${f.event.name} (${f.event.sourceEventId}): ${f.error}`);
  }
  return summary.failed.length > 0 || summary.aborted ? 2 : 0;
}

async function collectEventCirculars(
  events: ShowEvent[],
  source: Source,
  config: Config,
  values: { event?: string; from?: string; to?: string; 'dry-run': boolean; 'recheck-days': string },
  log: Logger,
): Promise<number> {
  const readable = source as Source & {
    readCirculars?: (event: ShowEvent) => Promise<{ pageUrl: string; files: { url: string; bytes: Uint8Array }[] }>;
  };
  if (!readable.readCirculars) {
    console.error(`A fonte ${source.label} não tem circulares neste coletor.`);
    return 1;
  }

  const today = new Date().toISOString().slice(0, 10);
  const recheckDays = Number(values['recheck-days']);
  const start = shiftDays(today, -recheckDays);
  const selected = events.filter((event) => {
    if (values.event) return event.sourceEventId === values.event;
    if (values.from || values.to) {
      return (!values.from || event.date >= values.from) && (!values.to || event.date <= values.to);
    }
    return event.date >= start;
  });
  if (values.event && selected.length === 0) {
    console.error(`Evento "${values.event}" não está no calendário.`);
    return 1;
  }
  const published = selected.filter((event) => event.hasCircular).length;
  log.info(
    `${selected.length} evento(s) no recorte, ${published} com circular publicada.` +
      (values['dry-run'] ? ' Simulação: nada será gravado.' : ''),
  );

  const store = values['dry-run']
    ? new MemoryCircularStore()
    : new SupabaseCircularStore(requireDb(config));
  if (!values['dry-run']) await store.setCircularFlags(events);

  const ocr = await createPortugueseOcr();
  try {
    const summary = await collectCirculars({
      events: selected,
      read: (event) => readable.readCirculars!(event),
      store,
      ocr,
      log,
    });
    log.info(
      `\nResumo: ${summary.read} circular(es) lida(s), ${summary.unchanged} sem alteração, ` +
        `${summary.failed.length} com falha · ${summary.offerings} trecho(s) para revisão.`,
    );
    return summary.failed.length > 0 ? 2 : 0;
  } finally {
    await ocr.close();
  }
}

function shiftDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function requireDb(config: Config) {
  if (!config.supabaseUrl || !config.supabaseServiceRoleKey) {
    throw new Error('Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no .env para gravar as circulares.');
  }
  return createSupabase(config.supabaseUrl, config.supabaseServiceRoleKey);
}

function createSink(config: Config, choice: string | undefined): Sink {
  const hasSupabase = Boolean(config.supabaseUrl && config.supabaseServiceRoleKey);
  const kind = choice ?? (hasSupabase ? 'supabase' : 'json');
  if (kind === 'json') return new JsonSink(config.dataDir);
  if (kind === 'supabase') {
    if (!config.supabaseUrl || !config.supabaseServiceRoleKey) {
      throw new Error('Para --sink supabase, defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no .env.');
    }
    return new SupabaseSink(createSupabase(config.supabaseUrl, config.supabaseServiceRoleKey));
  }
  throw new Error(`Destino desconhecido: "${kind}" (use json ou supabase).`);
}

async function loadTargets(config: Config): Promise<DogTarget[]> {
  const targets: DogTarget[] = config.dogRegistrations.map((registrationNumber) => ({
    registrationNumber,
    registeredName: null,
  }));
  if (config.supabaseUrl && config.supabaseServiceRoleKey) {
    const db = createSupabase(config.supabaseUrl, config.supabaseServiceRoleKey);
    targets.push(...(await loadSupabaseTargets(db)));
  }
  return targets;
}

function printEvents(events: ShowEvent[]): void {
  for (const e of [...events].sort((a, b) => a.date.localeCompare(b.date))) {
    const place = [e.city, e.state].filter(Boolean).join(' - ');
    const flags = [e.hasResults ? 'resultados' : '', e.registrationOpen ? 'inscrições' : '']
      .filter(Boolean)
      .join(', ');
    console.log(`  ${e.date}  ${e.sourceEventId}  ${e.name} · ${place || '—'}${flags ? ` [${flags}]` : ''}`);
  }
}

function printJudgements(_event: ShowEvent, judgements: BreedJudgement[]): void {
  for (const j of judgements) {
    console.log(`    ${j.showName} · ${j.breedName} · árbitro: ${j.judge ?? '—'} · presentes: ${j.dogsPresent ?? '—'}`);
    for (const r of j.results) {
      const extras = [...r.sexAwards, ...r.breedAwards].join(' ');
      console.log(
        `      ${r.dogName} (${r.registrationNumber ?? 'sem registro'}) · ${r.classCode ?? '—'} ` +
          `${r.placement ?? ''} · ${r.awardsRaw || '—'}${extras ? ` · ${extras}` : ''}`,
      );
    }
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  },
);
