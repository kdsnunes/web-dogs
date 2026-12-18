import { useMemo, useState } from 'react';
import { ExternalLink, Trophy } from 'lucide-react';
import { useDogs } from '@/modules/dogs/hooks';
import type { Dog } from '@/modules/dogs/types';
import { formatDateBR, formatDateTimeBR } from '@/lib/date';
import { usePistaEvents, usePistaResults } from './hooks';
import {
  compareResults,
  groupResultsByDog,
  sourceLabel,
  sourceResultsUrl,
  type PistaResult,
} from './pista';
import { certLabels, readCertificates, tallyCertificates } from './progress';

/** Siglas de vitória publicadas nas colunas "Sexo" e "Raça". */
const awardTitles: Record<string, string> = {
  MR: 'Melhor da Raça',
  MSO: 'Melhor do Sexo Oposto',
  MJ: 'Melhor Jovem da Raça',
  MF: 'Melhor Filhote da Raça',
  MI: 'Melhor Inicial da Raça',
};

interface EventGroup {
  key: string;
  date: string;
  eventName: string;
  place: string | null;
  url: string | null;
  source: string;
  shows: { key: string; showName: string; judge: string | null; dogsPresent: number | null; rows: PistaResult[] }[];
}

function groupByEvent(results: PistaResult[]): EventGroup[] {
  const events = new Map<string, EventGroup>();
  for (const result of [...results].sort(compareResults)) {
    const key = `${result.source}:${result.sourceEventId}`;
    let event = events.get(key);
    if (!event) {
      event = {
        key,
        date: result.date,
        eventName: result.eventName,
        place: [result.city, result.state].filter(Boolean).join(' – ') || null,
        url: sourceResultsUrl(result.source, result.sourceEventId),
        source: result.source,
        shows: [],
      };
      events.set(key, event);
    }
    const showKey = `${result.showName}|${result.judge ?? ''}`;
    let show = event.shows.find((s) => s.key === showKey);
    if (!show) {
      show = {
        key: showKey,
        showName: result.showName,
        judge: result.judge,
        dogsPresent: result.dogsPresent,
        rows: [],
      };
      event.shows.push(show);
    }
    show.rows.push(result);
  }
  // Mais recentes primeiro.
  return [...events.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export function ResultsTab() {
  const { data: dogs, isLoading: loadingDogs } = useDogs();
  const { data: results, isLoading: loadingResults, error } = usePistaResults(dogs);

  const [dogId, setDogId] = useState<string>('todos');
  const [year, setYear] = useState<number | null>(null);

  const grouped = useMemo(() => groupResultsByDog(dogs ?? [], results ?? []), [dogs, results]);
  const dogsWithResults = useMemo(
    () => (dogs ?? []).filter((d) => grouped.byDog.has(d.id)),
    [dogs, grouped],
  );
  const dogByResult = useMemo(() => {
    const map = new Map<string, Dog>();
    for (const dog of dogsWithResults) {
      for (const r of grouped.byDog.get(dog.id) ?? []) map.set(r.id, dog);
    }
    return map;
  }, [dogsWithResults, grouped]);

  const years = useMemo(
    () => [...new Set((results ?? []).map((r) => Number(r.date.slice(0, 4))))].sort((a, b) => b - a),
    [results],
  );
  const activeYear = year ?? years[0] ?? new Date().getFullYear();
  const { data: events } = usePistaEvents(activeYear);

  const visible = useMemo(() => {
    const ids =
      dogId === 'todos'
        ? new Set(dogByResult.keys())
        : new Set((grouped.byDog.get(dogId) ?? []).map((r) => r.id));
    return (results ?? []).filter((r) => ids.has(r.id) && r.date.startsWith(String(activeYear)));
  }, [results, dogId, dogByResult, grouped, activeYear]);

  const eventGroups = useMemo(() => {
    const groups = groupByEvent(visible);
    // Dentro de cada exposição, os cães sempre na mesma ordem.
    const nameOf = (r: PistaResult) => dogByResult.get(r.id)?.name ?? r.dogName;
    for (const event of groups) {
      for (const show of event.shows) {
        show.rows.sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'pt-BR'));
      }
    }
    return groups;
  }, [visible, dogByResult]);
  const ledger = useMemo(() => readCertificates(visible), [visible]);
  const tally = useMemo(() => tallyCertificates(ledger.certificates), [ledger]);

  const lastCollected = (events ?? [])
    .map((e) => e.resultsCollectedAt)
    .filter((v): v is string => !!v)
    .sort()
    .pop();
  const pendingEvents = (events ?? []).filter((e) => e.hasResults && !e.resultsCollectedAt).length;

  if (loadingDogs || loadingResults) return <p className="text-sm text-ink-muted">Carregando…</p>;

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
        Não foi possível ler os resultados coletados: {(error as Error).message}
      </div>
    );
  }

  if ((results ?? []).length === 0) {
    return (
      <div className="grid place-items-center rounded-2xl border border-dashed border-black/10 py-16 text-center">
        <div className="max-w-md">
          <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-paper-alt text-ink-muted">
            <Trophy size={22} />
          </div>
          <p className="text-sm text-ink-soft">Nenhum resultado de pista coletado para os seus cães.</p>
          <p className="mt-1 text-xs text-ink-muted">
            Os resultados vêm do coletor de exposições e são casados pelo{' '}
            <strong>número de registro</strong> (ou pelo nome registrado) do cadastro de Cães.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-ink-soft">Cão</span>
            <select
              value={dogId}
              onChange={(e) => setDogId(e.target.value)}
              className="rounded-lg border border-black/10 bg-white px-3 py-2 text-sm text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            >
              <option value="todos">Todos ({dogsWithResults.length})</option>
              {dogsWithResults.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          {years.length > 1 && (
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-soft">Ano</span>
              <select
                value={activeYear}
                onChange={(event) => setYear(Number(event.target.value))}
                className="rounded-lg border border-black/10 bg-white px-3 py-2 text-sm text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
              >
                {years.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <p className="text-xs text-ink-muted">
          {visible.length} resultado(s) em {eventGroups.length} evento(s) de {activeYear}
          {lastCollected ? ` · última coleta em ${formatDateTimeBR(lastCollected)}` : ''}
        </p>
      </div>

      {pendingEvents > 0 && (
        <div className="mb-4 rounded-xl border border-amber-300/50 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {pendingEvents} evento(s) de {activeYear} já têm resultados publicados na fonte e ainda não
          foram coletados. Rode o coletor para atualizar.
        </div>
      )}

      {grouped.unmatched.length > 0 && (
        <div className="mb-4 rounded-xl border border-amber-300/50 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {grouped.unmatched.length} resultado(s) coletado(s) não casam com nenhum cão do cadastro (
          {[...new Set(grouped.unmatched.map((r) => r.dogName))].join(', ')}). Confira o número de
          registro no cadastro de Cães.
        </div>
      )}

      {tally.length > 0 && (
        <div className="mb-6 rounded-2xl border border-black/5 bg-paper-card p-4 shadow-sm">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">
            Certificados obtidos em {activeYear}
          </p>
          <div className="flex flex-wrap gap-2">
            {tally.map((t) => (
              <span
                key={t.kind}
                className="inline-flex items-baseline gap-1.5 rounded-lg bg-paper-alt px-2.5 py-1 text-sm"
                title={`${t.judges} árbitro(s) diferente(s)`}
              >
                <strong className="text-ink">{t.count}</strong>
                <span className="text-ink-soft">{certLabels[t.kind]}</span>
                {t.points !== null && <span className="text-xs text-ink-muted">({t.points} pts)</span>}
              </span>
            ))}
            {ledger.reserves.length > 0 && (
              <span
                className="inline-flex items-baseline gap-1.5 rounded-lg border border-dashed border-black/15 px-2.5 py-1 text-sm text-ink-muted"
                title="Reserva não é certificado efetivo; só conta se houver conversão oficial."
              >
                <strong>{ledger.reserves.length}</strong> reserva(s)
              </span>
            )}
          </div>
          {ledger.unknownCodes.length > 0 && (
            <p className="mt-2 text-xs text-amber-800">
              Códigos não reconhecidos (fora das contagens): {ledger.unknownCodes.join(', ')}
            </p>
          )}
        </div>
      )}

      {eventGroups.length === 0 && (
        <p className="text-sm text-ink-muted">Nenhum resultado para este filtro.</p>
      )}

      <ul className="space-y-3">
        {eventGroups.map((event) => (
          <li key={event.key} className="rounded-2xl border border-black/5 bg-paper-card p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <span className="shrink-0 rounded-lg bg-paper-alt px-2 py-1 text-xs font-medium text-ink-soft">
                    {formatDateBR(event.date)}
                  </span>
                  <span className="truncate">{event.eventName}</span>
                </div>
                {event.place && <p className="mt-1 text-xs text-ink-muted">{event.place}</p>}
              </div>
              {event.url && (
                <a
                  href={event.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-brand hover:underline"
                >
                  {sourceLabel(event.source)} <ExternalLink size={12} />
                </a>
              )}
            </div>

            <div className="mt-3 space-y-3">
              {event.shows.map((show) => (
                <div key={show.key} className="border-t border-black/5 pt-3">
                  <p className="text-xs text-ink-soft">
                    <strong className="font-medium text-ink">{show.showName}</strong>
                    {show.judge ? ` · árbitro: ${show.judge}` : ' · árbitro não informado'}
                    {show.dogsPresent !== null ? ` · ${show.dogsPresent} presente(s) na raça` : ''}
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {show.rows.map((row) => (
                      <li key={row.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                        <span className="w-28 shrink-0 truncate font-medium text-ink" title={row.dogName}>
                          {dogByResult.get(row.id)?.name ?? row.dogName}
                        </span>
                        <span className="w-24 shrink-0 text-xs text-ink-soft">
                          {row.classCode ?? '—'}
                          {row.placement && row.placement !== '---' ? ` · ${row.placement}` : ''}
                        </span>
                        <span className="flex flex-wrap gap-1">
                          {row.awards.length === 0 && (
                            <span className="text-xs text-ink-muted">sem certificado</span>
                          )}
                          {row.awards.map((a, i) => {
                            const reserve = a.code.toUpperCase().startsWith('RES');
                            const none = a.code.toUpperCase() === 'N/C';
                            return (
                              <span
                                key={`${a.code}-${i}`}
                                className={`rounded-md px-1.5 py-0.5 text-xs font-medium ${
                                  none
                                    ? 'text-ink-muted'
                                    : reserve
                                      ? 'border border-dashed border-black/20 text-ink-soft'
                                      : 'bg-brand/10 text-brand'
                                }`}
                              >
                                {a.code}
                                {a.points !== null ? ` ${a.points} pts` : ''}
                              </span>
                            );
                          })}
                          {[...row.sexAwards, ...row.breedAwards].map((sigla) => (
                            <span
                              key={sigla}
                              title={awardTitles[sigla] ?? sigla}
                              className="rounded-md bg-gold/10 px-1.5 py-0.5 text-xs font-medium text-gold"
                            >
                              {sigla}
                            </span>
                          ))}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
