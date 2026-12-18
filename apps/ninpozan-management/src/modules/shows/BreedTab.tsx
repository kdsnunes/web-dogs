import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useDogs } from '@/modules/dogs/hooks';
import { formatDateBR } from '@/lib/date';
import {
  classLabel,
  formatDogAge,
  openClassLabels,
  summarizeBreed,
  type BreedDog,
  type BreedScope,
} from './breed';
import { useBreedProfiles, useBreedResults, useBreedYears } from './hooks';
import type { PistaResult } from './pista';

const currentYear = new Date().getFullYear();

const scopes: { id: BreedScope; label: string }[] = [
  { id: 'rivais', label: 'Rivais' },
  { id: 'nossos', label: 'Nossos' },
  { id: 'todos', label: 'Todos' },
];

type YearFilter = number | 'all';

function todayInSaoPaulo(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

function formatSex(sex: string | null): string | null {
  if (!sex) return null;
  const key = sex
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (key === 'm' || key === 'macho') return 'Macho';
  if (key === 'f' || key === 'femea') return 'Fêmea';
  return sex;
}

export function BreedTab() {
  const { data: kennel, isLoading: loadingDogs } = useDogs();
  const { data: profiles, isLoading: loadingProfiles } = useBreedProfiles();
  const { data: years, isLoading: loadingYears } = useBreedYears();
  const [year, setYear] = useState<YearFilter>(currentYear);
  const [scope, setScope] = useState<BreedScope>('rivais');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const { data: results, isLoading, error } = useBreedResults(year);
  const today = todayInSaoPaulo();

  useEffect(() => {
    if (!years || years.length === 0 || year === 'all' || years.includes(year)) return;
    setYear(years.includes(currentYear) ? currentYear : years[0]);
  }, [years, year]);

  const summary = useMemo(
    () => summarizeBreed(results ?? [], kennel ?? [], profiles ?? [], scope, query),
    [results, kennel, profiles, scope, query],
  );
  const repeatedJudge = summary.dogs.some((dog) => dog.certs.some((cert) => cert.obtained > cert.valid));

  if (loadingDogs || loadingProfiles || loadingYears || isLoading) {
    return <p className="text-sm text-ink-muted">Carregando…</p>;
  }
  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
        Não foi possível ler a raça: {(error as Error).message}
      </div>
    );
  }

  const oldest = years && years.length > 0 ? years[years.length - 1] : null;
  const newest = years?.[0] ?? null;
  const spansYears = year === 'all' && oldest != null && newest != null && oldest !== newest;
  const period = spansYears
    ? `${oldest} a ${newest}`
    : year === 'all'
      ? oldest
        ? String(oldest)
        : 'todos os anos coletados'
      : String(year);

  return (
    <div>
      <p className="mb-4 max-w-3xl text-sm text-ink-soft">
        Shibas em pista {spansYears ? 'de' : 'em'} {period}. CAC, CCJ, CCF, CCI e CCV contam cada um para o seu título, e só
        uma vez por árbitro. CGC, reserva e os certificados pan-americano, latino e internacional não
        entram nessa conta. MR é o melhor da raça.
      </p>

      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5">
            <span className="text-xs font-medium text-ink-muted">Ano</span>
            <select
              value={year === 'all' ? 'all' : String(year)}
              onChange={(event) => {
                const value = event.target.value;
                setYear(value === 'all' ? 'all' : Number(value));
                setSelected(null);
              }}
              className="rounded-lg border border-black/10 bg-white px-2.5 py-1 text-sm text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            >
              <option value="all">Todos</option>
              {(years ?? []).map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <FilterGroup label="Cães">
            {scopes.map((item) => (
              <FilterButton
                key={item.id}
                active={item.id === scope}
                onClick={() => {
                  setScope(item.id);
                  setSelected(null);
                }}
              >
                {item.label}
              </FilterButton>
            ))}
          </FilterGroup>
        </div>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Cão, registro ou proprietário"
          aria-label="Buscar por cão, registro ou proprietário"
          className="w-full rounded-lg border border-black/10 bg-white px-3 py-1.5 text-sm text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 sm:w-64"
        />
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
        {summary.shown} cão(ões) · {(results ?? []).length} participação(ões) {spansYears ? 'de' : 'em'} {period}
      </p>

      {summary.dogs.length === 0 ? (
        <p className="text-sm text-ink-muted">Nenhum Shiba neste recorte.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-black/5 bg-paper-card shadow-sm">
          <table className="w-full min-w-[52rem] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-ink-muted">
              <tr className="border-b border-black/5">
                <th className="px-4 py-3 font-semibold">Cão</th>
                <th className="px-4 py-3 font-semibold">Proprietário</th>
                <th className="px-4 py-3 font-semibold">Idade</th>
                <th className="px-4 py-3 font-semibold">Última classe</th>
                <th className="px-4 py-3 text-right font-semibold">Exp.</th>
                <th className="px-4 py-3 text-right font-semibold">Certificados</th>
                <th className="px-4 py-3 text-right font-semibold">MR</th>
              </tr>
            </thead>
            <tbody>
              {summary.dogs.map((dog) => {
                const open = selected === dog.key;
                return (
                  <Fragment key={dog.key}>
                    <tr
                      onClick={() => setSelected((current) => (current === dog.key ? null : dog.key))}
                      className={`cursor-pointer border-b border-black/5 ${open ? 'bg-brand/5' : 'hover:bg-paper-alt'}`}
                      aria-expanded={open}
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
                      <td className="px-4 py-3 text-ink-soft">
                        {dog.birthDate ? formatDogAge(dog.birthDate, today) : '—'}
                      </td>
                      <td className="px-4 py-3 text-ink-soft">
                        <span className="text-ink">{classLabel(dog.lastClass)}</span>
                        {dog.lastClassDate && (
                          <p className="text-xs text-ink-muted">{formatDateBR(dog.lastClassDate)}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-ink">{dog.appearances}</td>
                      <td className="px-4 py-3">
                        <CertPills dog={dog} />
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums font-medium text-ink">{dog.mr}</td>
                    </tr>
                    {open && (
                      <tr className="border-b border-black/5 bg-paper-alt/60">
                        <td colSpan={7} className="px-4 py-4">
                          <DogDetail dog={dog} today={today} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {repeatedJudge && (
        <p className="mt-2 text-xs text-ink-muted">
          Quando o mesmo árbitro assina dois certificados do mesmo tipo, só um conta para o título. O
          detalhe do cão mostra os obtidos e os que contam.
        </p>
      )}
    </div>
  );
}

function FilterGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-xs font-medium text-ink-muted">{label}</span>
      <div className="flex gap-0.5 rounded-lg border border-black/10 bg-paper-card p-0.5">{children}</div>
    </div>
  );
}

function FilterButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md px-2.5 py-1 text-sm font-medium transition ${
        active ? 'bg-brand text-white' : 'text-ink-soft hover:bg-paper-alt'
      }`}
    >
      {children}
    </button>
  );
}

function resultsByYear(results: PistaResult[]): { year: number; showYear: boolean; rows: PistaResult[] }[] {
  const groups = new Map<number, PistaResult[]>();
  for (const row of [...results].reverse()) {
    const year = Number(row.date.slice(0, 4));
    const list = groups.get(year) ?? [];
    list.push(row);
    groups.set(year, list);
  }
  const ordered = [...groups.entries()].sort((a, b) => b[0] - a[0]);
  return ordered.map(([year, rows]) => ({ year, showYear: ordered.length > 1, rows }));
}

function CertPills({ dog }: { dog: BreedDog }) {
  const visible = dog.certs.filter((cert) => cert.valid > 0 || cert.obtained > 0);
  if (visible.length === 0) return <p className="text-right text-ink-muted">—</p>;
  return (
    <div className="flex flex-wrap justify-end gap-1">
      {visible.map((cert) => (
        <span
          key={cert.code}
          className="rounded-md bg-paper-alt px-1.5 py-0.5 text-xs tabular-nums text-ink"
          title={
            cert.obtained > cert.valid
              ? `${cert.obtained} obtidos, ${cert.valid} com árbitros diferentes`
              : `${cert.valid} com árbitros diferentes`
          }
        >
          {cert.code} {cert.valid}
        </span>
      ))}
    </div>
  );
}

function DogDetail({ dog, today }: { dog: BreedDog; today: string }) {
  const sex = formatSex(dog.sex);
  const open = openClassLabels(dog.birthDate, today);
  const facts = [
    dog.registration,
    sex,
    dog.birthDate && `nascido em ${formatDateBR(dog.birthDate)}`,
    dog.ownerName && `proprietário: ${dog.ownerName}`,
    dog.breeder && `criador: ${dog.breeder}`,
    dog.handlerName && `responsável: ${dog.handlerName}`,
  ].filter(Boolean);

  return (
    <div>
      <p className="text-xs text-ink-muted">{facts.join(' · ')}</p>
      <p className="mt-2 text-sm text-ink-soft">
        Última classe disputada:{' '}
        <span className="font-medium text-ink">
          {classLabel(dog.lastClass)}
          {dog.lastClass && classLabel(dog.lastClass) !== dog.lastClass ? ` (${dog.lastClass})` : ''}
        </span>
        {dog.lastClassDate ? ` em ${formatDateBR(dog.lastClassDate)}` : ''}.
        {dog.birthDate && (
          <>
            {' '}
            Pela idade, hoje{' '}
            {open.length > 0 ? `pode disputar ${open.join(' ou ')}` : 'ainda está antes da classe Inicial'}.
          </>
        )}
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        {dog.certs
          .filter((cert) => cert.obtained > 0)
          .map((cert) => (
            <p key={cert.code} className="rounded-lg bg-white px-3 py-2 text-xs text-ink-soft">
              <span className="font-semibold text-ink">{cert.code}</span> {cert.valid}{' '}
              {cert.valid === 1 ? 'conta' : 'contam'}
              {cert.obtained > cert.valid ? ` (${cert.obtained} obtidos, um por árbitro)` : ''}
            </p>
          ))}
      </div>

      <div className="mt-3 space-y-3">
        {resultsByYear(dog.results).map((group) => (
          <section key={group.year}>
            {group.showYear && (
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                {group.year} · {group.rows.length} {group.rows.length === 1 ? 'exposição' : 'exposições'}
              </p>
            )}
            <ul className="space-y-1.5">
              {group.rows.map((row) => (
                <li key={row.id} className="text-sm text-ink-soft">
                  <span className="font-medium text-ink">{formatDateBR(row.date)}</span>
                  {' · '}
                  {row.showName}
                  {' · '}
                  {classLabel(row.classCode)}
                  {row.placement && row.placement !== '---' ? ` ${row.placement}` : ''}
                  {row.judge ? ` · ${row.judge}` : ''}
                  {row.awards.length > 0 ? ` · ${row.awards.map((award) => award.code).join(' ')}` : ''}
                  {row.breedAwards.length > 0 ? ` · ${row.breedAwards.join(' ')}` : ''}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
