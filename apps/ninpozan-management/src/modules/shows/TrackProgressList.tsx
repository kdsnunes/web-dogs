import { Check, CircleHelp, Plus } from 'lucide-react';
import { formatDateBR } from '@/lib/date';
import { titleById } from './titleCatalog';
import {
  certLabels,
  type DogProgress,
  type RequirementProgress,
  type TrackProgress,
  type TrackState,
} from './progress';
import { homologationLabels, type DogTitle } from './titles';

const stateStyle: Record<TrackState, { label: string; className: string }> = {
  HOMOLOGATED: { label: 'Homologado', className: 'bg-emerald-100 text-emerald-800' },
  GRANTED_BY_CLASS: { label: 'Já concedido (pela classe)', className: 'bg-emerald-50 text-emerald-800' },
  COMPLETE: { label: 'Requisitos completos', className: 'bg-amber-100 text-amber-800' },
  PENDING_CHECK: { label: 'Contagem completa · a confirmar', className: 'bg-violet-100 text-violet-800' },
  IN_PROGRESS: { label: 'Em evolução', className: 'bg-sky-100 text-sky-800' },
  WINDOW_CLOSED: { label: 'Idade da classe ultrapassada', className: 'bg-black/5 text-ink-soft' },
  NOT_STARTED: { label: 'Não iniciado', className: 'bg-black/5 text-ink-soft' },
};

function RequirementChip({ req }: { req: RequirementProgress }) {
  const tone =
    req.status === 'PASS'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
      : req.status === 'UNKNOWN'
        ? 'border-violet-200 bg-violet-50 text-violet-800'
        : 'border-black/10 bg-white text-ink-soft';
  return (
    <span
      title={req.note}
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs ${tone}`}
    >
      {req.status === 'PASS' && <Check size={12} />}
      {req.status === 'UNKNOWN' && <CircleHelp size={12} />}
      <span>{req.label}</span>
      {req.type === 'judgeOrigin' ? (
        <strong>a confirmar</strong>
      ) : (
        <strong>
          {req.achieved}/{req.required}
        </strong>
      )}
    </span>
  );
}

function TrackRow({
  track,
  record,
  onRegister,
}: {
  track: TrackProgress;
  record: DogTitle | undefined;
  onRegister: (track: TrackProgress) => void;
}) {
  const title = titleById(track.titleId);
  const style = stateStyle[track.state];
  // A rota em destaque é a mais adiantada: a cumprida, senão a que só depende de
  // confirmação, senão a padrão. As demais aparecem como alternativa.
  const standard =
    track.routes.find((r) => r.status === 'PASS') ??
    track.routes.find((r) => r.status === 'UNKNOWN') ??
    track.routes[0];
  const alternatives = track.routes.filter((r) => r !== standard);
  // Título já concedido: o que interessa é o registro, não uma lista do que "falta".
  const granted = track.state === 'HOMOLOGATED' || track.state === 'GRANTED_BY_CLASS';
  // Fora da idade da classe não há mais o que buscar: fica só o que foi obtido.
  const closed = track.state === 'WINDOW_CLOSED';
  const open = !granted && !closed;
  const showRequirements = !granted || track.evidence > 0;
  // A falta do país dos árbitros já é explicada uma vez, no topo da aba.
  const requirementNotes = (standard?.requirements ?? [])
    .filter((r) => r.type !== 'judgeOrigin')
    .map((r) => r.note)
    .filter(Boolean);
  const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

  return (
    <li className="border-t border-black/5 py-3 first:border-0 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-ink">{title?.titulo ?? track.titleId}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${style.className}`}>
              {style.label}
            </span>
            {title && <span className="text-xs text-ink-muted">{title.pontos} pts no ranking</span>}
          </div>

          {showRequirements && standard && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {standard.requirements.map((req) => (
                <RequirementChip key={req.label} req={req} />
              ))}
            </div>
          )}

          <div className="mt-1.5 space-y-0.5 text-xs text-ink-soft">
            {showRequirements && standard && standard.id !== 'padrao' && (
              <p className="text-ink-muted">{standard.label}.</p>
            )}
            {open && standard?.missingText && (
              <p className="font-medium text-ink">
                {track.state === 'PENDING_CHECK'
                  ? `Pendente: ${standard.missingText}`
                  : capitalize(standard.missingText)}
                .
              </p>
            )}
            {open &&
              track.state !== 'COMPLETE' &&
              alternatives.map((route) => (
                <p key={route.id} className="text-ink-muted">
                  {route.label}: {route.missingText || 'cumprida'}
                </p>
              ))}
            {track.completedOn && (
              <p>
                Contagens fechadas em pista em{' '}
                <strong className="font-medium text-ink">{formatDateBR(track.completedOn)}</strong>.
              </p>
            )}
            {track.impliedBy && track.state === 'GRANTED_BY_CLASS' && (
              <p>
                Inscrito na classe <strong className="font-medium text-ink">{track.impliedBy.classCode}</strong>{' '}
                desde {formatDateBR(track.impliedBy.date)}, o que pressupõe este título. Registre a
                homologação para ele contar.
              </p>
            )}
            {track.state === 'WINDOW_CLOSED' && (
              <p>O cão já passou da idade desta classe; os certificados ficam como histórico.</p>
            )}
            {open && track.prerequisite && track.prerequisite.status !== 'PASS' && (
              <p className="text-ink-muted">
                Pré-requisito ({titleById(track.prerequisite.titleId)?.titulo}): {track.prerequisite.note}.
              </p>
            )}
            {open &&
              [...requirementNotes, ...track.notes].map((note) => (
                <p key={note} className="text-ink-muted">
                  {note}
                </p>
              ))}
            {record && (
              <p>
                Registro no sistema: homologação{' '}
                <strong className="font-medium text-ink">
                  {homologationLabels[record.homologation].toLowerCase()}
                </strong>
                {record.homologated_on ? ` em ${formatDateBR(record.homologated_on)}` : ''}.
              </p>
            )}
          </div>
        </div>

        {!record && track.state !== 'NOT_STARTED' && track.state !== 'WINDOW_CLOSED' && (
          <button
            type="button"
            onClick={() => onRegister(track)}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-black/10 px-2.5 py-1.5 text-xs font-medium text-ink-soft transition hover:bg-paper-alt"
            title="Criar o registro deste título (homologação e ranking)"
          >
            <Plus size={14} /> Registrar
          </button>
        )}
      </div>
    </li>
  );
}

/** Requisitos em pista de um cão, calculados a partir dos resultados coletados. */
export function TrackProgressList({
  progress,
  records,
  onRegister,
}: {
  progress: DogProgress;
  records: DogTitle[];
  onRegister: (track: TrackProgress) => void;
}) {
  const tracks = progress.tracks.filter((t) => t.relevant);
  const recordByTitle = new Map(records.map((r) => [r.title_catalog_id, r]));

  return (
    <div className="mt-3 rounded-xl border border-black/5 bg-paper-alt/50 p-3">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Em pista</span>
        {progress.tally.length === 0 && (
          <span className="text-xs text-ink-muted">Nenhum certificado coletado.</span>
        )}
        {progress.tally.map((t) => (
          <span key={t.kind} className="text-xs text-ink-soft" title={`${t.judges} árbitro(s) diferente(s)`}>
            <strong className="text-ink">{t.count}</strong> {certLabels[t.kind]}
            {t.points !== null ? ` (${t.points} pts)` : ''}
          </span>
        ))}
        {progress.ledger.reserves.length > 0 && (
          <span
            className="text-xs text-ink-muted"
            title="Reserva não é certificado efetivo; só conta se houver conversão oficial."
          >
            {progress.ledger.reserves.length} reserva(s), fora das contagens
          </span>
        )}
      </div>

      {progress.ledger.unknownCodes.length > 0 && (
        <p className="mb-3 text-xs text-amber-800">
          Códigos não reconhecidos (fora das contagens): {progress.ledger.unknownCodes.join(', ')}
        </p>
      )}

      {tracks.length === 0 ? (
        <p className="text-xs text-ink-muted">Nenhum título em andamento para a idade atual.</p>
      ) : (
        <ul>
          {tracks.map((track) => (
            <TrackRow
              key={track.titleId}
              track={track}
              record={recordByTitle.get(track.titleId)}
              onRegister={onRegister}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
