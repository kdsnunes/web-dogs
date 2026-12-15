import { useMemo, useState } from 'react';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import { formatDateBR, todayISO } from '@/lib/date';
import type { Dog } from '@/modules/dogs/types';
import { chartSpan, defaultFeedingRange, feedingLines, type FeedingLine } from './feeding';
import type { HealthEvent } from './types';

const COLORS = ['#8C4A2F', '#2F6B4F', '#3D5A80', '#C47B2B', '#6B3FA0', '#1F6F8B', '#A33B3B', '#4F6F3A'];

export function FeedingReport({ events, dogs }: { events: HealthEvent[]; dogs: Dog[] }) {
  const initial = defaultFeedingRange(todayISO());
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [dogId, setDogId] = useState('');

  const lines = useMemo(() => feedingLines(events, from, to, dogId), [events, from, to, dogId]);
  const unit = lines.every((line) => line.unit && line.unit === lines[0]?.unit) ? lines[0]?.unit : null;

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="block text-sm text-ink-soft">
          De
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="mt-1 block rounded-lg border border-black/10 bg-white px-3 py-1.5 text-ink outline-none focus:border-brand"
          />
        </label>
        <label className="block text-sm text-ink-soft">
          Até
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="mt-1 block rounded-lg border border-black/10 bg-white px-3 py-1.5 text-ink outline-none focus:border-brand"
          />
        </label>
        <label className="block text-sm text-ink-soft">
          Cão
          <select
            value={dogId}
            onChange={(e) => setDogId(e.target.value)}
            className="mt-1 block rounded-lg border border-black/10 bg-white px-3 py-1.5 text-ink outline-none focus:border-brand"
          >
            <option value="">Todos</option>
            {dogs.map((dog) => (
              <option key={dog.id} value={dog.id}>
                {dog.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {lines.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-black/10 py-16 text-center text-sm text-ink-soft">
          Nenhuma ração registrada neste período.
        </p>
      ) : (
        <>
          <FeedingChart lines={lines} from={from} to={to} unit={unit ?? null} />
          <ul className="mt-4 flex flex-wrap gap-3">
            {lines.map((line, index) => (
              <li key={line.dogId} className="flex items-center gap-2 text-sm text-ink-soft">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: COLORS[index % COLORS.length] }}
                />
                <span className="font-medium text-ink">{line.dogName}</span>
                <span>
                  {trimQuantity(line.total)}
                  {line.unit ? ` ${line.unit}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function FeedingChart({
  lines,
  from,
  to,
  unit,
}: {
  lines: FeedingLine[];
  from: string;
  to: string;
  unit: string | null;
}) {
  const width = 720;
  const height = 280;
  const pad = { top: 16, right: 16, bottom: 32, left: 44 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const span = chartSpan(from, to);
  const max = Math.max(...lines.flatMap((line) => line.points.map((point) => point.quantity)), 1);

  function xOf(date: string): number {
    const days = differenceInCalendarDays(parseISO(date), parseISO(from));
    return pad.left + (days / span) * innerW;
  }
  function yOf(quantity: number): number {
    return pad.top + innerH - (quantity / max) * innerH;
  }

  const ticks = [0, Math.round(max / 2), max];

  return (
    <div className="overflow-x-auto rounded-2xl border border-black/5 bg-paper-card p-4">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-72 w-full min-w-[36rem]" role="img">
        <title>
          Quantidade de ração por cão{unit ? `, em ${unit}` : ''}
        </title>
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={yOf(tick)}
              y2={yOf(tick)}
              stroke="currentColor"
              className="text-black/10"
            />
            <text x={pad.left - 8} y={yOf(tick) + 4} textAnchor="end" className="fill-ink-muted text-[11px]">
              {trimQuantity(tick)}
            </text>
          </g>
        ))}
        {lines.map((line, index) => {
          const color = COLORS[index % COLORS.length];
          const d = line.points
            .map((point, i) => `${i === 0 ? 'M' : 'L'} ${xOf(point.date)} ${yOf(point.quantity)}`)
            .join(' ');
          return (
            <g key={line.dogId}>
              <path d={d} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
              {line.points.map((point) => (
                <circle key={point.date} cx={xOf(point.date)} cy={yOf(point.quantity)} r="3.5" fill={color}>
                  <title>
                    {line.dogName}: {trimQuantity(point.quantity)}
                    {line.unit ? ` ${line.unit}` : ''} em {formatDateBR(point.date)}
                  </title>
                </circle>
              ))}
            </g>
          );
        })}
        <text x={pad.left} y={height - 8} className="fill-ink-muted text-[11px]">
          {formatDateBR(from)}
        </text>
        <text x={width - pad.right} y={height - 8} textAnchor="end" className="fill-ink-muted text-[11px]">
          {formatDateBR(to)}
        </text>
      </svg>
    </div>
  );
}

function trimQuantity(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 10) / 10);
}
