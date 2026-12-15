import { useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, CalendarClock, HeartPulse, Droplets, Utensils } from 'lucide-react';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import { useHealthEvents, useDeleteHealthEvent } from './hooks';
import { useOrganization } from '@/modules/organization/useOrganization';
import { useDogs } from '@/modules/dogs/hooks';
import { useItems } from '@/modules/inventory/hooks';
import { HealthEventFormDialog } from './HealthEventFormDialog';
import { FeedingReport } from './FeedingReport';
import { BATH_SUBCATEGORY } from '@/modules/taxonomy';
import type { HealthEvent } from './types';
import { Button } from '@/components/ui';
import { formatDateBR } from '@/lib/date';

function dueInfo(dueDate: string): { label: string; className: string } {
  const days = differenceInCalendarDays(parseISO(dueDate), new Date());
  if (days < 0) {
    return { label: `Atrasado ${Math.abs(days)}d`, className: 'bg-red-100 text-red-700' };
  }
  if (days === 0) {
    return { label: 'Hoje', className: 'bg-amber-100 text-amber-800' };
  }
  if (days <= 15) {
    return { label: `Em ${days}d`, className: 'bg-amber-100 text-amber-800' };
  }
  return { label: `Em ${days}d`, className: 'bg-brand/10 text-brand' };
}

function eventLabel(event: HealthEvent): string {
  const sub = event.subcategory ?? event.category ?? '—';
  return event.inventory_items?.name ? `${sub} · ${event.inventory_items.name}` : sub;
}

export function HealthPage() {
  const { data: org } = useOrganization();
  const { data: events, isLoading, isError } = useHealthEvents();
  const { data: dogs } = useDogs();
  const { data: items } = useItems();
  const deleteEvent = useDeleteHealthEvent();

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<HealthEvent | null>(null);
  const [dogFilter, setDogFilter] = useState('');
  const [tab, setTab] = useState<'registros' | 'racao'>('registros');

  const filtered = useMemo(
    () => (events ?? []).filter((e) => !dogFilter || e.dog_id === dogFilter),
    [events, dogFilter],
  );

  const lastBaths = useMemo(() => {
    const latest = new Map<string, HealthEvent>();
    for (const event of filtered) {
      if (event.subcategory !== BATH_SUBCATEGORY) continue;
      const current = latest.get(event.dog_id);
      if (!current || event.event_date > current.event_date) latest.set(event.dog_id, event);
    }
    return [...latest.values()].sort((a, b) => b.event_date.localeCompare(a.event_date));
  }, [filtered]);

  const upcoming = useMemo(
    () =>
      filtered
        .filter((e) => e.next_due_date)
        .sort((a, b) => (a.next_due_date! < b.next_due_date! ? -1 : 1)),
    [filtered],
  );

  function openNew() {
    setEditing(null);
    setOpen(true);
  }

  function openEdit(event: HealthEvent) {
    setEditing(event);
    setOpen(true);
  }

  async function handleDelete(event: HealthEvent) {
    if (
      window.confirm(
        'Remover este registro? Se ele gerou uma saída de estoque, ela também será desfeita.',
      )
    ) {
      await deleteEvent.mutateAsync(event.id);
    }
  }

  const hasDogs = (dogs?.length ?? 0) > 0;

  return (
    <div>
      <header className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-ink">Saúde &amp; Protocolos</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Protocolos, banhos e a ração que cada cão comeu.
          </p>
        </div>
        <Button onClick={openNew} disabled={!org || !hasDogs}>
          <Plus size={18} />
          Novo registro
        </Button>
      </header>

      {!hasDogs && (
        <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Cadastre um cão primeiro (menu <strong>Cães</strong>) para registrar eventos de saúde.
        </p>
      )}

      {hasDogs && (
        <div className="mb-6 flex gap-1 rounded-xl bg-paper-alt p-1 text-sm">
          <button
            type="button"
            onClick={() => setTab('registros')}
            className={`inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 font-medium transition ${
              tab === 'registros' ? 'bg-paper-card text-ink shadow-sm' : 'text-ink-soft hover:text-ink'
            }`}
          >
            <HeartPulse size={16} /> Registros
          </button>
          <button
            type="button"
            onClick={() => setTab('racao')}
            className={`inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 font-medium transition ${
              tab === 'racao' ? 'bg-paper-card text-ink shadow-sm' : 'text-ink-soft hover:text-ink'
            }`}
          >
            <Utensils size={16} /> Ração
          </button>
        </div>
      )}

      {hasDogs && tab === 'registros' && (
        <div className="mb-6">
          <label className="inline-flex items-center gap-2 text-sm text-ink-soft">
            Filtrar por cão:
            <select
              value={dogFilter}
              onChange={(e) => setDogFilter(e.target.value)}
              className="rounded-lg border border-black/10 bg-white px-3 py-1.5 text-ink outline-none focus:border-brand"
            >
              <option value="">Todos</option>
              {dogs?.map((dog) => (
                <option key={dog.id} value={dog.id}>
                  {dog.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {isLoading && <p className="text-sm text-ink-muted">Carregando…</p>}
      {isError && (
        <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          Não foi possível carregar os registros.
        </p>
      )}

      {!isLoading && !isError && tab === 'racao' && dogs && (
        <FeedingReport events={events ?? []} dogs={dogs} />
      )}

      {!isLoading && !isError && tab === 'registros' && (
        <>
          {lastBaths.length > 0 && (
            <section className="mb-8">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-ink-muted">
                <Droplets size={16} />
                Último banho
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {lastBaths.map((event) => (
                  <button
                    key={event.id}
                    type="button"
                    onClick={() => openEdit(event)}
                    className="rounded-xl border border-black/5 bg-paper-card p-4 text-left transition hover:border-brand/30"
                  >
                    <span className="text-sm font-medium text-ink">{event.dogs?.name ?? 'Cão'}</span>
                    <p className="mt-1 text-sm text-ink-soft">{formatDateBR(event.event_date)}</p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {upcoming.length > 0 && (
            <section className="mb-8">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-ink-muted">
                <CalendarClock size={16} />
                Próximos vencimentos
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {upcoming.map((event) => {
                  const info = dueInfo(event.next_due_date!);
                  return (
                    <button
                      key={event.id}
                      type="button"
                      onClick={() => openEdit(event)}
                      className="rounded-xl border border-black/5 bg-paper-card p-4 text-left transition hover:border-brand/30"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-ink">
                          {event.dogs?.name ?? 'Cão'}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${info.className}`}
                        >
                          {info.label}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-ink-soft">{eventLabel(event)}</p>
                      <p className="mt-1 text-xs text-ink-muted">
                        Previsto: {formatDateBR(event.next_due_date)}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <section>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-muted">
              Histórico
            </h2>

            {filtered.length === 0 ? (
              <div className="grid place-items-center rounded-2xl border border-dashed border-black/10 py-16 text-center">
                <div className="max-w-sm">
                  <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-paper-alt text-ink-muted">
                    <HeartPulse size={22} />
                  </div>
                  <p className="text-sm text-ink-soft">Nenhum registro de saúde ainda.</p>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-black/5 bg-paper-card">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="border-b border-black/5 text-left text-xs uppercase tracking-wide text-ink-muted">
                      <th className="px-4 py-3 font-medium">Cão</th>
                      <th className="px-4 py-3 font-medium">Grupo</th>
                      <th className="px-4 py-3 font-medium">Item</th>
                      <th className="px-4 py-3 font-medium">Data</th>
                      <th className="px-4 py-3 font-medium">Próximo</th>
                      <th className="px-4 py-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((event) => (
                      <tr key={event.id} className="border-b border-black/5 last:border-0">
                        <td className="px-4 py-3 font-medium text-ink">
                          {event.dogs?.name ?? '—'}
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-ink-soft">{event.subcategory ?? '—'}</div>
                          {event.category && (
                            <div className="text-xs text-ink-muted">{event.category}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-ink-soft">
                          {event.inventory_items?.name ?? '—'}
                          {event.quantity != null && event.inventory_items?.unit
                            ? ` (${event.quantity} ${event.inventory_items.unit})`
                            : ''}
                        </td>
                        <td className="px-4 py-3 text-ink-soft">{formatDateBR(event.event_date)}</td>
                        <td className="px-4 py-3 text-ink-soft">
                          {formatDateBR(event.next_due_date)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openEdit(event)}
                              className="rounded-lg p-2 text-ink-soft transition hover:bg-paper-alt"
                              title="Editar"
                            >
                              <Pencil size={16} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(event)}
                              className="rounded-lg p-2 text-red-600 transition hover:bg-red-50"
                              title="Remover"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {org && dogs && items && (
        <HealthEventFormDialog
          open={open}
          onClose={() => setOpen(false)}
          event={editing}
          dogs={dogs}
          items={items}
          organizationId={org.organizationId}
        />
      )}
    </div>
  );
}
