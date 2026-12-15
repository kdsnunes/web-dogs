import { useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Users,
  CalendarDays,
  MapPin,
  Trophy,
  Award,
  PawPrint,
} from 'lucide-react';
import { useOrganization } from '@/modules/organization/useOrganization';
import { Button } from '@/components/ui';
import { formatDateBR, todayISO } from '@/lib/date';
import { useShows, useShowPlans, useDeleteShow } from './hooks';
import { ResultsTab } from './ResultsTab';
import { ShowFormDialog } from './ShowFormDialog';
import { ShowPlansDialog } from './ShowPlansDialog';
import { SourceCalendar } from './SourceCalendar';
import { TitlesTab } from './TitlesTab';
import { BreedTab } from './BreedTab';
import { showPlanStatusLabels, type Show, type ShowPlan } from './types';

type Tab = 'calendario' | 'resultados' | 'titulos' | 'raca';
type CalendarView = 'meus' | 'fontes';

const currentYear = new Date().getFullYear();
const yearOptions = [currentYear - 1, currentYear, currentYear + 1];

export function ShowsPage() {
  const { data: org } = useOrganization();
  const [tab, setTab] = useState<Tab>('calendario');

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-ink">Shows</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Calendário, títulos do canil e o movimento da raça em pista.
        </p>
      </header>

      <div className="mb-6 flex gap-1 rounded-xl bg-paper-alt p-1 text-sm">
        <TabButton active={tab === 'calendario'} onClick={() => setTab('calendario')}>
          <CalendarDays size={16} /> Calendário
        </TabButton>
        <TabButton active={tab === 'titulos'} onClick={() => setTab('titulos')}>
          <Award size={16} /> Títulos
        </TabButton>
        <TabButton active={tab === 'resultados'} onClick={() => setTab('resultados')}>
          <Trophy size={16} /> Resultados
        </TabButton>
        <TabButton active={tab === 'raca'} onClick={() => setTab('raca')}>
          <PawPrint size={16} /> Raça
        </TabButton>
      </div>

      {tab === 'calendario' && <CalendarTab orgId={org?.organizationId} />}
      {tab === 'titulos' && <TitlesTab orgId={org?.organizationId} />}
      {tab === 'resultados' && <ResultsTab />}
      {tab === 'raca' && <BreedTab />}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 font-medium transition ${
        active ? 'bg-paper-card text-ink shadow-sm' : 'text-ink-soft hover:text-ink'
      }`}
    >
      {children}
    </button>
  );
}

function planChipClass(status: ShowPlan['status']): string {
  return status === 'confirmado' ? 'bg-brand/10 text-brand' : 'bg-amber-100 text-amber-800';
}

function CalendarTab({ orgId }: { orgId: string | undefined }) {
  const [year, setYear] = useState(currentYear);
  const { data: shows, isLoading } = useShows(year);
  const { data: plans } = useShowPlans();
  const deleteShow = useDeleteShow();

  const [view, setView] = useState<CalendarView>('meus');
  const [dialog, setDialog] = useState(false);
  const [editing, setEditing] = useState<Show | null>(null);
  const [plansFor, setPlansFor] = useState<Show | null>(null);

  const plansByShow = useMemo(() => {
    const map = new Map<string, ShowPlan[]>();
    for (const p of plans ?? []) {
      const arr = map.get(p.show_id) ?? [];
      arr.push(p);
      map.set(p.show_id, arr);
    }
    return map;
  }, [plans]);

  const today = todayISO();

  function openNew() {
    setEditing(null);
    setDialog(true);
  }

  async function handleDelete(show: Show) {
    if (window.confirm(`Remover o show "${show.club}" de ${formatDateBR(show.event_date)}?`)) {
      await deleteShow.mutateAsync(show.id);
    }
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-lg border border-black/10 bg-paper-card p-1">
          {yearOptions.map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => setYear(y)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                y === year ? 'bg-brand text-white' : 'text-ink-soft hover:bg-paper-alt'
              }`}
            >
              {y}
            </button>
          ))}
        </div>
        <div className="flex gap-1 rounded-lg border border-black/10 bg-paper-card p-1">
          {(
            [
              ['meus', 'Meus shows'],
              ['fontes', 'Calendário DogShow'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setView(value)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                value === view ? 'bg-brand text-white' : 'text-ink-soft hover:bg-paper-alt'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {view === 'meus' && (
          <Button onClick={openNew} disabled={!orgId}>
            <Plus size={18} /> Novo show
          </Button>
        )}
      </div>

      {view === 'fontes' && <SourceCalendar year={year} orgId={orgId} shows={shows ?? []} />}

      {view === 'meus' && isLoading && <p className="text-sm text-ink-muted">Carregando…</p>}

      {view === 'meus' && !isLoading && shows && shows.length === 0 && (
        <div className="grid place-items-center rounded-2xl border border-dashed border-black/10 py-16 text-center">
          <div className="max-w-sm">
            <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-paper-alt text-ink-muted">
              <CalendarDays size={22} />
            </div>
            <p className="text-sm text-ink-soft">Nenhum show cadastrado em {year}.</p>
            <p className="mt-1 text-xs text-ink-muted">
              Adicione manualmente ou escolha um evento em{' '}
              <button
                type="button"
                className="font-medium text-brand hover:underline"
                onClick={() => setView('fontes')}
              >
                Calendário DogShow
              </button>
              .
            </p>
          </div>
        </div>
      )}

      {view === 'meus' && !isLoading && shows && shows.length > 0 && (
        <ul className="space-y-3">
          {shows.map((show) => {
            const past = show.event_date < today;
            const showPlans = plansByShow.get(show.id) ?? [];
            return (
              <li
                key={show.id}
                className={`rounded-2xl border border-black/5 bg-paper-card p-4 shadow-sm transition ${
                  past ? 'opacity-70' : ''
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                      <span className="rounded-lg bg-paper-alt px-2 py-1 text-xs font-medium text-ink-soft">
                        {formatDateBR(show.event_date)}
                      </span>
                      <span className="truncate">{show.club}</span>
                    </div>
                    {show.city && (
                      <p className="mt-1 flex items-center gap-1 text-xs text-ink-muted">
                        <MapPin size={12} /> {show.city}
                      </p>
                    )}
                    {showPlans.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {showPlans.map((p) => (
                          <span
                            key={p.id}
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${planChipClass(
                              p.status,
                            )}`}
                            title={showPlanStatusLabels[p.status]}
                          >
                            {p.dogs?.name ?? 'Cão'}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <Button variant="ghost" className="border border-black/10" onClick={() => setPlansFor(show)}>
                      <Users size={16} /> Cães
                    </Button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(show);
                        setDialog(true);
                      }}
                      className="rounded-lg p-2 text-ink-soft transition hover:bg-paper-alt"
                      title="Editar"
                    >
                      <Pencil size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(show)}
                      className="rounded-lg p-2 text-red-600 transition hover:bg-red-50"
                      title="Remover"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {orgId && (
        <>
          <ShowFormDialog
            open={dialog}
            onClose={() => setDialog(false)}
            show={editing}
            organizationId={orgId}
          />
          <ShowPlansDialog
            open={!!plansFor}
            onClose={() => setPlansFor(null)}
            show={plansFor}
            organizationId={orgId}
          />
        </>
      )}
    </div>
  );
}
