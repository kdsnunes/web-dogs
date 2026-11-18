import { useMemo, useState } from 'react';
import { Award, Pencil, Plus, Trash2, Trophy } from 'lucide-react';
import { Button } from '@/components/ui';
import { useDogs } from '@/modules/dogs/hooks';
import { sexLabels } from '@/modules/dogs/types';
import { formatDateBR, todayISO } from '@/lib/date';
import { useDeleteDogTitle, useDogTitles, usePistaResults } from './hooks';
import { groupResultsByDog } from './pista';
import { evaluateDog, type DogProgress, type TrackProgress } from './progress';
import { TitleFormDialog } from './TitleFormDialog';
import { DogCircularNotes } from './CircularQueue';
import { TrackProgressList } from './TrackProgressList';
import { titleById } from './titleCatalog';
import type { DogTitleFormValues } from './titlesApi';
import {
  classifyTitle,
  computeTotals,
  countsForKennelRanking,
  eligibilityLabels,
  homologationLabels,
  rankingLabels,
  remainingToGoal,
  type DogTitle,
  type TitleBucket,
} from './titles';

const META_KEY = 'ninpozan.rankingGoal';
const currentYear = new Date().getFullYear();
const yearOptions = [currentYear, currentYear + 1];
const defaultTargetYear = currentYear + 1; // cenário 2027 (simulação)

const bucketStyle: Record<Exclude<TitleBucket, 'NONE'>, { label: string; className: string }> = {
  H: { label: 'Homologado (conta no ano)', className: 'bg-emerald-100 text-emerald-800' },
  P: { label: 'Pronto (aguarda homologação)', className: 'bg-amber-100 text-amber-800' },
  R: { label: 'Em revisão', className: 'bg-violet-100 text-violet-800' },
  E: { label: 'Em evolução (potencial)', className: 'bg-sky-100 text-sky-800' },
};

type Scope = 'campanha' | 'todos';

/** Sugestão de registro a partir do que foi calculado em pista; o usuário confere e salva. */
function presetFromTrack(track: TrackProgress): Partial<DogTitleFormValues> {
  const granted = track.state === 'GRANTED_BY_CLASS';
  const notes = [
    granted && track.impliedBy
      ? `Inscrito na classe ${track.impliedBy.classCode} desde ${formatDateBR(track.impliedBy.date)} (resultados coletados).`
      : '',
    track.completedOn
      ? `Contagens fechadas em pista em ${formatDateBR(track.completedOn)} (resultados coletados).`
      : '',
  ].filter(Boolean);
  return {
    title_catalog_id: track.titleId,
    eligibility:
      granted || track.state === 'COMPLETE'
        ? 'ELIGIBLE'
        : track.state === 'PENDING_CHECK'
          ? 'UNKNOWN'
          : 'IN_PROGRESS',
    declared_completed_on: track.completedOn ?? '',
    notes: notes.join(' '),
  };
}

export function TitlesTab({ orgId }: { orgId: string | undefined }) {
  const { data: dogs } = useDogs();
  const { data: titles } = useDogTitles();
  const { data: results, error: resultsError } = usePistaResults(dogs);
  const deleteTitle = useDeleteDogTitle();

  const [targetYear, setTargetYear] = useState(defaultTargetYear);
  const [goal, setGoal] = useState<string>(() => localStorage.getItem(META_KEY) ?? '');
  const [scope, setScope] = useState<Scope>('campanha');
  const [dialog, setDialog] = useState<{
    dogId: string;
    dogName: string;
    title: DogTitle | null;
    preset?: Partial<DogTitleFormValues>;
  } | null>(null);

  const titlesByDog = useMemo(() => {
    const map = new Map<string, DogTitle[]>();
    for (const t of titles ?? []) {
      const arr = map.get(t.dog_id) ?? [];
      arr.push(t);
      map.set(t.dog_id, arr);
    }
    return map;
  }, [titles]);

  const resultsByDog = useMemo(
    () => groupResultsByDog(dogs ?? [], results ?? []).byDog,
    [dogs, results],
  );

  // Requisitos em pista de cada cão, a partir dos resultados coletados. Um título com
  // homologação registrada entra como concedido, mesmo sem os resultados históricos.
  const progressByDog = useMemo(() => {
    const today = todayISO();
    const map = new Map<string, DogProgress>();
    for (const dog of dogs ?? []) {
      map.set(
        dog.id,
        evaluateDog({
          sex: dog.sex === 'macho' ? 'M' : 'F',
          birthDate: dog.birth_date,
          results: resultsByDog.get(dog.id) ?? [],
          homologated: (titlesByDog.get(dog.id) ?? [])
            .filter((t) => t.homologation === 'APPROVED')
            .map((t) => ({
              titleId: t.title_catalog_id,
              date: t.homologated_on ?? t.accepted_completed_on ?? t.declared_completed_on,
            })),
          today,
        }),
      );
    }
    return map;
  }, [dogs, resultsByDog, titlesByDog]);

  const campaignDogs = (dogs ?? []).filter((d) => d.in_campaign);
  const trackedDogs = (dogs ?? []).filter(
    (d) => d.in_campaign || resultsByDog.has(d.id) || titlesByDog.has(d.id),
  );
  const activeScope: Scope = campaignDogs.length === 0 ? 'todos' : scope;
  const visibleDogs = activeScope === 'campanha' ? campaignDogs : trackedDogs;

  const visibleTitles = useMemo(
    () => (titles ?? []).filter((t) => visibleDogs.some((d) => d.id === t.dog_id)),
    [titles, visibleDogs],
  );

  const coverage = useMemo(() => {
    const dates = (results ?? []).map((r) => r.date).sort();
    return dates.length > 0 ? { from: dates[0]!, to: dates[dates.length - 1]! } : null;
  }, [results]);

  const kennelTitles = useMemo(
    () =>
      visibleTitles.filter((title) =>
        countsForKennelRanking((dogs ?? []).find((dog) => dog.id === title.dog_id) ?? {}),
      ),
    [visibleTitles, dogs],
  );
  const orgTotals = computeTotals(kennelTitles, targetYear);
  const goalNum = Number(goal) || 0;
  const remaining = remainingToGoal(orgTotals, goalNum);

  function saveGoal(v: string) {
    setGoal(v);
    if (v) localStorage.setItem(META_KEY, v);
    else localStorage.removeItem(META_KEY);
  }

  async function handleDelete(t: DogTitle) {
    const name = titleById(t.title_catalog_id)?.titulo ?? 'título';
    if (window.confirm(`Remover "${name}" deste cão?`)) {
      await deleteTitle.mutateAsync(t.id);
    }
  }

  if (visibleDogs.length === 0) {
    return (
      <div className="grid place-items-center rounded-2xl border border-dashed border-black/10 py-16 text-center">
        <div className="max-w-sm">
          <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-paper-alt text-ink-muted">
            <Trophy size={22} />
          </div>
          <p className="text-sm text-ink-soft">Nenhum cão em campanha nem com resultados de pista.</p>
          <p className="mt-1 text-xs text-ink-muted">
            Marque um cão como <strong>em campanha</strong> no cadastro de Cães para gerenciar títulos
            aqui. Cães com resultados coletados aparecem automaticamente.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Banner de simulação */}
      <div className="mb-4 flex items-start gap-3 rounded-xl border border-amber-300/50 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <Award size={18} className="mt-0.5 shrink-0" />
        <div>
          <strong>Simulação com regras de 2026 — aguardando o regulamento 2027.</strong> Os pontos
          são da tabela do art. 2 (edição 2026) e valem como projeção. Pontos só contam quando o
          título está <em>homologado</em> e <em>elegível no ano</em>, e o cão está marcado como da
          sua criação no cadastro. Título de outro cão fica registrado, mas não entra nesta soma.
          Títulos incompletos aparecem como potencial e não somam ao ranking.
        </div>
      </div>

      {/* De onde vêm os requisitos em pista */}
      <div className="mb-4 rounded-xl border border-black/5 bg-paper-card px-4 py-3 text-sm text-ink-soft">
        {resultsError ? (
          <span className="text-red-700">
            Não foi possível ler os resultados coletados: {(resultsError as Error).message}
          </span>
        ) : coverage ? (
          <>
            <strong className="text-ink">Requisitos em pista</strong> calculados com os resultados
            coletados de {formatDateBR(coverage.from)} a {formatDateBR(coverage.to)}. Certificados e
            títulos anteriores a esse período não entram na conta: registre os títulos já homologados
            para o cálculo partir deles. O país de filiação dos árbitros ainda não é conhecido, então
            os títulos que dependem dele ficam como <em>a confirmar</em>.
          </>
        ) : (
          <>
            <strong className="text-ink">Requisitos em pista:</strong> ainda não há resultados
            coletados para os cães do cadastro.
          </>
        )}
      </div>

      {/* Controles + resumo */}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-ink-soft">Ano do ranking</span>
            <div className="flex gap-1 rounded-lg border border-black/10 bg-paper-card p-1">
              {yearOptions.map((y) => (
                <button
                  key={y}
                  type="button"
                  onClick={() => setTargetYear(y)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                    y === targetYear ? 'bg-brand text-white' : 'text-ink-soft hover:bg-paper-alt'
                  }`}
                >
                  {y}
                </button>
              ))}
            </div>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-ink-soft">Meta de pontos</span>
            <input
              type="number"
              value={goal}
              onChange={(e) => saveGoal(e.target.value)}
              placeholder="opcional"
              className="w-28 rounded-lg border border-black/10 bg-white px-3 py-2 text-sm text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            />
          </label>
        </div>
        {campaignDogs.length > 0 && trackedDogs.length > campaignDogs.length && (
          <div className="flex gap-1 rounded-lg border border-black/10 bg-paper-card p-1">
            {(
              [
                ['campanha', `Em campanha (${campaignDogs.length})`],
                ['todos', `Todos com resultados (${trackedDogs.length})`],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setScope(value)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  value === activeScope ? 'bg-brand text-white' : 'text-ink-soft hover:bg-paper-alt'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Homologados (contam)" value={orgTotals.H} tone="emerald" />
        <StatCard label="Prontos (pendentes)" value={orgTotals.P} tone="amber" />
        <StatCard label={`Projeção ${targetYear} (H+P)`} value={orgTotals.projection} tone="brand" />
        <StatCard label="Potencial em evolução" value={orgTotals.E} tone="sky" />
      </div>

      {goalNum > 0 && (
        <div className="mb-6 rounded-xl border border-black/5 bg-paper-card px-4 py-3 text-sm text-ink-soft">
          Meta de <strong className="text-ink">{goalNum}</strong> pts: faltam{' '}
          <strong className="text-emerald-700">{remaining.faltamParaMeta}</strong> em pontos
          homologados
          {remaining.faltamAposPendentes > 0 ? (
            <>
              {' '}
              (ou <strong className="text-amber-700">{remaining.faltamAposPendentes}</strong>{' '}
              considerando os pendentes)
            </>
          ) : (
            <> — a projeção com pendentes já atinge a meta.</>
          )}
        </div>
      )}

      {/* Cães */}
      <div className="space-y-4">
        {visibleDogs.map((dog) => {
          const dogTitles = titlesByDog.get(dog.id) ?? [];
          const bred = countsForKennelRanking(dog);
          const dogTotals = computeTotals(dogTitles, targetYear);
          const progress = progressByDog.get(dog.id);
          const resultCount = resultsByDog.get(dog.id)?.length ?? 0;
          return (
            <div key={dog.id} className="rounded-2xl border border-black/5 bg-paper-card p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Trophy size={16} className="text-gold" />
                    <span className="font-medium text-ink">{dog.name}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {[dog.registered_name, sexLabels[dog.sex], `${resultCount} resultado(s) em pista`]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {bred
                      ? `Ranking ${targetYear}: ${dogTotals.H} homologados · ${dogTotals.P} prontos · ${dogTotals.E} potencial`
                      : `Fora da soma do canil em ${targetYear}: ${dogTotals.H} homologados neste cão. Ele não está marcado como da sua criação.`}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  className="border border-black/10"
                  disabled={!orgId}
                  onClick={() => setDialog({ dogId: dog.id, dogName: dog.name, title: null })}
                >
                  <Plus size={16} /> Título
                </Button>
              </div>

              <DogCircularNotes
                year={coverage ? Number(coverage.to.slice(0, 4)) : targetYear}
                results={resultsByDog.get(dog.id) ?? []}
              />

              {progress && (
                <TrackProgressList
                  progress={progress}
                  records={dogTitles}
                  onRegister={(track) =>
                    setDialog({
                      dogId: dog.id,
                      dogName: dog.name,
                      title: null,
                      preset: presetFromTrack(track),
                    })
                  }
                />
              )}

              {dogTitles.length > 0 && (
                <div className="mt-3 overflow-x-auto">
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                    Títulos registrados
                  </p>
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-black/5 text-xs uppercase tracking-wide text-ink-muted">
                        <th className="py-2 pr-3 font-medium">Título</th>
                        <th className="py-2 pr-3 font-medium">Pts</th>
                        <th className="py-2 pr-3 font-medium">Situação</th>
                        <th className="py-2 pr-3 font-medium">Requisitos</th>
                        <th className="py-2 pr-3 font-medium">Homologação</th>
                        <th className="py-2 pr-3 font-medium">Ranking</th>
                        <th className="py-2 pr-3" />
                      </tr>
                    </thead>
                    <tbody>
                      {dogTitles.map((t) => {
                        const cat = titleById(t.title_catalog_id);
                        const bucket = classifyTitle(t, targetYear);
                        const chip =
                          !bred && bucket === 'H'
                            ? { label: 'Homologado (não soma no canil)', className: 'bg-paper-alt text-ink-soft' }
                            : bucket === 'NONE'
                              ? null
                              : bucketStyle[bucket];
                        return (
                          <tr key={t.id} className="border-b border-black/5 last:border-0">
                            <td className="py-2 pr-3 text-ink">{cat?.titulo ?? t.title_catalog_id}</td>
                            <td className="py-2 pr-3 text-ink-soft">{cat?.pontos ?? '—'}</td>
                            <td className="py-2 pr-3">
                              {chip ? (
                                <span
                                  className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${chip.className}`}
                                >
                                  {chip.label}
                                </span>
                              ) : (
                                <span className="text-xs text-ink-muted">Sem crédito</span>
                              )}
                            </td>
                            <td className="py-2 pr-3 text-xs text-ink-soft">
                              {eligibilityLabels[t.eligibility]}
                            </td>
                            <td className="py-2 pr-3 text-xs text-ink-soft">
                              {homologationLabels[t.homologation]}
                              {t.entity ? ` · ${t.entity}` : ''}
                            </td>
                            <td className="py-2 pr-3 text-xs text-ink-soft">
                              {rankingLabels[t.ranking]}
                              {t.ranking_year ? ` · ${t.ranking_year}` : ''}
                            </td>
                            <td className="py-2 pr-3">
                              <div className="flex justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDialog({ dogId: dog.id, dogName: dog.name, title: t })
                                  }
                                  className="rounded-lg p-1.5 text-ink-soft transition hover:bg-paper-alt"
                                  title="Editar"
                                >
                                  <Pencil size={14} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(t)}
                                  className="rounded-lg p-1.5 text-red-600 transition hover:bg-red-50"
                                  title="Remover"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {dogTitles.length === 0 && (
                <p className="mt-3 text-xs text-ink-muted">
                  Nenhum título registrado ainda. Pontos do ranking só contam com o título registrado
                  e homologado.
                </p>
              )}
            </div>
          );
        })}
      </div>

      {orgId && dialog && (
        <TitleFormDialog
          open={!!dialog}
          onClose={() => setDialog(null)}
          title={dialog.title}
          preset={dialog.preset}
          dogId={dialog.dogId}
          dogName={dialog.dogName}
          organizationId={orgId}
        />
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'emerald' | 'amber' | 'brand' | 'sky';
}) {
  const tones: Record<string, string> = {
    emerald: 'text-emerald-700',
    amber: 'text-amber-700',
    brand: 'text-brand',
    sky: 'text-sky-700',
  };
  return (
    <div className="rounded-2xl border border-black/5 bg-paper-card p-4 shadow-sm">
      <p className="text-xs text-ink-muted">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${tones[tone]}`}>{value}</p>
    </div>
  );
}
