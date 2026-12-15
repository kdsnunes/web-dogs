import { useMemo, useState } from 'react';
import { useDogs } from '@/modules/dogs/hooks';
import { formatDateBR } from '@/lib/date';
import { summarizeBreed, type BreedScope } from './breed';
import { useBreedProfiles, useBreedResults } from './hooks';

const currentYear = new Date().getFullYear();
const yearOptions = [currentYear - 1, currentYear, currentYear + 1];

const scopes: { id: BreedScope; label: string }[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'nossos', label: 'Nossos' },
  { id: 'rivais', label: 'Rivais' },
];

export function BreedTab() {
  const { data: kennel, isLoading: loadingDogs } = useDogs();
  const { data: profiles, isLoading: loadingProfiles } = useBreedProfiles();
  const [year, setYear] = useState(currentYear);
  const [scope, setScope] = useState<BreedScope>('rivais');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const { data: results, isLoading, error } = useBreedResults(year);

  const summary = useMemo(
    () => summarizeBreed(results ?? [], kennel ?? [], profiles ?? [], scope, query),
    [results, kennel, profiles, scope, query],
  );
  const open = summary.dogs.find((dog) => dog.key === selected) ?? null;

  if (loadingDogs || loadingProfiles || isLoading) {
    return <p className="text-sm text-ink-muted">Carregando…</p>;
  }
  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
        Não foi possível ler a raça: {(error as Error).message}
      </div>
    );
  }

  return (
    <div>
      <p className="mb-4 text-sm text-ink-soft">
        Shibas que entraram em pista em {year}. CC reúne CAC, CCJ, CCF, CCI e CCV. MR é o melhor da
        raça. Os títulos do canil continuam só com os cães do cadastro.
      </p>

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="flex gap-1 rounded-lg border border-black/10 bg-paper-card p-1">
          {yearOptions.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => {
                setYear(option);
                setSelected(null);
              }}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                option === year ? 'bg-brand text-white' : 'text-ink-soft hover:bg-paper-alt'
              }`}
            >
              {option}
            </button>
          ))}
        </div>
        <div className="flex gap-1 rounded-lg border border-black/10 bg-paper-card p-1">
          {scopes.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setScope(item.id);
                setSelected(null);
              }}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                item.id === scope ? 'bg-brand text-white' : 'text-ink-soft hover:bg-paper-alt'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <label className="block min-w-56 flex-1">
          <span className="mb-1 block text-xs font-medium text-ink-soft">Cão, registro ou proprietário</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar"
            className="w-full rounded-lg border border-black/10 bg-white px-3 py-2 text-sm text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
        </label>
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {summary.records.map((item) => (
          <div key={item.label} className="rounded-2xl border border-black/5 bg-paper-card p-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{item.label}</p>
            <p className="mt-1 text-2xl font-semibold text-ink">{item.value}</p>
            <p className="mt-1 text-xs text-ink-soft">{item.detail}</p>
          </div>
        ))}
      </div>

      <p className="mb-2 text-xs text-ink-muted">
        {summary.shown} cão(ões) · {(results ?? []).length} participação(ões) no ano
      </p>

      {summary.dogs.length === 0 ? (
        <p className="text-sm text-ink-muted">Nenhum Shiba neste recorte.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-black/5 bg-paper-card shadow-sm">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-ink-muted">
              <tr className="border-b border-black/5">
                <th className="px-4 py-3 font-semibold">Cão</th>
                <th className="px-4 py-3 font-semibold">Proprietário</th>
                <th className="px-4 py-3 text-right font-semibold">Exposições</th>
                <th className="px-4 py-3 text-right font-semibold">CC</th>
                <th className="px-4 py-3 text-right font-semibold">MR</th>
              </tr>
            </thead>
            <tbody>
              {summary.dogs.map((dog) => (
                <tr
                  key={dog.key}
                  onClick={() => setSelected((current) => (current === dog.key ? null : dog.key))}
                  className={`cursor-pointer border-b border-black/5 last:border-0 ${
                    selected === dog.key ? 'bg-brand/5' : 'hover:bg-paper-alt'
                  }`}
                >
                  <td className="px-4 py-3">
                    <span className="font-medium text-ink">{dog.name}</span>
                    {dog.ours && (
                      <span className="ml-2 rounded-md bg-brand/10 px-1.5 py-0.5 text-xs font-medium text-brand">
                        nosso
                      </span>
                    )}
                    {dog.registration && <p className="text-xs text-ink-muted">{dog.registration}</p>}
                  </td>
                  <td className="px-4 py-3 text-ink-soft">{dog.ownerName ?? '—'}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-ink">{dog.appearances}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-ink">{dog.cc}</td>
                  <td className="px-4 py-3 text-right tabular-nums font-medium text-ink">{dog.mr}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {open && (
        <div className="mt-4 rounded-2xl border border-black/5 bg-paper-card p-4 shadow-sm">
          <h2 className="text-sm font-semibold text-ink">{open.name}</h2>
          <p className="mt-1 text-xs text-ink-muted">
            {[open.registration, open.ownerName && `proprietário: ${open.ownerName}`, open.breeder && `criador: ${open.breeder}`]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <ul className="mt-3 space-y-2">
            {open.results.map((row) => (
              <li key={row.id} className="text-sm text-ink-soft">
                <span className="font-medium text-ink">{formatDateBR(row.date)}</span>
                {' · '}
                {row.showName}
                {' · '}
                {row.classCode ?? '—'}
                {row.placement && row.placement !== '---' ? ` ${row.placement}` : ''}
                {row.awards.length > 0 ? ` · ${row.awards.map((award) => award.code).join(' ')}` : ''}
                {row.breedAwards.length > 0 ? ` · ${row.breedAwards.join(' ')}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
