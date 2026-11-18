import { useMemo, useState } from 'react';
import { CalendarDays, Check, ExternalLink, MapPin, Plus } from 'lucide-react';
import { useDogs } from '@/modules/dogs/hooks';
import { Button } from '@/components/ui';
import { formatDateBR, formatDateTimeBR, todayISO } from '@/lib/date';
import { CircularQueue, circularLabel, circularProgram } from './CircularQueue';
import { useCircularOverview, useCreateShow, usePistaEvents, usePistaResults } from './hooks';
import { groupResultsByDog, sourceLabel, sourceResultsUrl, type PistaEvent } from './pista';
import type { Show } from './types';

type Period = 'proximos' | 'todos';

/** Calendário coletado das fontes (somente leitura), com atalho para os shows do canil. */
export function SourceCalendar({
  year,
  orgId,
  shows,
}: {
  year: number;
  orgId: string | undefined;
  /** Shows já cadastrados pelo canil no ano, para marcar os eventos adicionados. */
  shows: Show[];
}) {
  const { data: events, isLoading, error } = usePistaEvents(year);
  const circulars = useCircularOverview(year);
  const { data: dogs } = useDogs();
  const { data: results } = usePistaResults(dogs);
  const createShow = useCreateShow(orgId ?? '');

  const today = todayISO();
  const [period, setPeriod] = useState<Period>('proximos');
  const [adding, setAdding] = useState<string | null>(null);

  const added = useMemo(
    () => new Set(shows.map((s) => s.source_code).filter(Boolean)),
    [shows],
  );

  // Resultados dos cães do canil em cada evento.
  const kennelResults = useMemo(() => {
    const counts = new Map<string, number>();
    const matched = groupResultsByDog(dogs ?? [], results ?? []).byDog;
    for (const list of matched.values()) {
      for (const r of list) {
        const key = `${r.source}:${r.sourceEventId}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    return counts;
  }, [dogs, results]);

  const upcoming = (events ?? []).filter((e) => e.date >= today);
  const activePeriod: Period = upcoming.length === 0 ? 'todos' : period;
  const visible = activePeriod === 'proximos' ? upcoming : (events ?? []);
  const lastSeen = (events ?? [])
    .map((e) => e.lastSeenAt)
    .sort()
    .pop();

  async function addToMyShows(event: PistaEvent) {
    setAdding(event.id);
    try {
      await createShow.mutateAsync({
        event_date: event.date,
        club: event.name,
        city: [event.city, event.state].filter(Boolean).join(' - '),
        source_code: event.sourceEventId,
      });
    } finally {
      setAdding(null);
    }
  }

  if (isLoading) return <p className="text-sm text-ink-muted">Carregando…</p>;

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
        Não foi possível ler o calendário coletado: {(error as Error).message}
      </div>
    );
  }

  if ((events ?? []).length === 0) {
    return (
      <div className="grid place-items-center rounded-2xl border border-dashed border-black/10 py-16 text-center">
        <div className="max-w-sm">
          <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-paper-alt text-ink-muted">
            <CalendarDays size={22} />
          </div>
          <p className="text-sm text-ink-soft">Nenhum evento coletado para {year}.</p>
          <p className="mt-1 text-xs text-ink-muted">
            O calendário aparece aqui depois que o coletor de exposições roda para esse ano.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-lg border border-black/10 bg-paper-card p-1">
          {(
            [
              ['proximos', `Próximos (${upcoming.length})`],
              ['todos', `Todos de ${year} (${events?.length ?? 0})`],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setPeriod(value)}
              disabled={value === 'proximos' && upcoming.length === 0}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition disabled:opacity-50 ${
                value === activePeriod ? 'bg-brand text-white' : 'text-ink-soft hover:bg-paper-alt'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {lastSeen && (
          <p className="text-xs text-ink-muted">Calendário coletado em {formatDateTimeBR(lastSeen)}</p>
        )}
      </div>

      <CircularQueue year={year} />

      <ul className="space-y-2">
        {visible.map((event) => {
          const past = event.date < today;
          const mine = kennelResults.get(`${event.source}:${event.sourceEventId}`) ?? 0;
          const isAdded = added.has(event.sourceEventId);
          const url = event.hasResults ? sourceResultsUrl(event.source, event.sourceEventId) : null;
          const circular = circularLabel(circulars.data, event.sourceEventId);
          const program = circularProgram(circulars.data, event.sourceEventId);
          return (
            <li
              key={event.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/5 bg-paper-card px-4 py-3 shadow-sm"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <span className="shrink-0 rounded-lg bg-paper-alt px-2 py-1 text-xs font-medium text-ink-soft">
                    {formatDateBR(event.date)}
                  </span>
                  <span className={`truncate ${past ? 'text-ink-soft' : ''}`}>{event.name}</span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                  {(event.city || event.state) && (
                    <span className="flex items-center gap-1">
                      <MapPin size={12} /> {[event.city, event.state].filter(Boolean).join(' – ')}
                    </span>
                  )}
                  <span>{sourceLabel(event.source)}</span>
                  {circular && (
                    <span
                      className="rounded-full bg-paper-alt px-2 py-0.5 font-medium text-ink-soft"
                      title={circular.hint}
                    >
                      {circular.label}
                    </span>
                  )}
                  {event.registrationOpen && (
                    <span className="rounded-full bg-brand/10 px-2 py-0.5 font-medium text-brand">
                      Inscrições abertas
                    </span>
                  )}
                  {mine > 0 && (
                    <span className="rounded-full bg-gold/10 px-2 py-0.5 font-medium text-gold">
                      {mine} resultado(s) dos seus cães
                    </span>
                  )}
                  {url && (
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-brand hover:underline"
                    >
                      Resultados <ExternalLink size={12} />
                    </a>
                  )}
                </div>
                {program.length > 0 && (
                  <ul className="mt-2 space-y-0.5">
                    <li className="text-xs text-ink-muted">Programação da circular. Não é oferta de título especial.</li>
                      {program.map((show, index) => (
                        <li key={`${show.name}-${index}`} className="text-xs text-ink-soft">
                        {show.name}
                        {show.judges.length > 0 &&
                          ` · ${show.judges
                            .map((judge) => (judge.country ? `${judge.name} (${judge.country})` : judge.name))
                            .join(', ')}`}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {isAdded ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-brand">
                  <Check size={14} /> Nos meus shows
                </span>
              ) : (
                <Button
                  variant="ghost"
                  className="shrink-0 border border-black/10"
                  disabled={!orgId || adding === event.id}
                  onClick={() => void addToMyShows(event)}
                  title="Adicionar aos meus shows, para planejar os cães"
                >
                  <Plus size={16} /> {adding === event.id ? 'Adicionando…' : 'Adicionar'}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
