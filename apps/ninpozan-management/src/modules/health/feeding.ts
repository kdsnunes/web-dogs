import { differenceInCalendarDays, parseISO } from 'date-fns';
import { FOOD_CATEGORY, KIBBLE_SUBCATEGORY } from '@/modules/taxonomy';
import type { HealthEvent } from './types';

export interface FeedingPoint {
  date: string;
  quantity: number;
}

export interface FeedingLine {
  dogId: string;
  dogName: string;
  unit: string | null;
  points: FeedingPoint[];
  total: number;
}

/** Últimos 30 dias, incluindo hoje. A conta é em data civil, sem fuso. */
export function defaultFeedingRange(today: string): { from: string; to: string } {
  const [year, month, day] = today.split('-').map(Number);
  const date = new Date(Date.UTC(year ?? 2026, (month ?? 1) - 1, day ?? 1));
  date.setUTCDate(date.getUTCDate() - 29);
  return { from: date.toISOString().slice(0, 10), to: today };
}

/** Quantidade de ração por cão e por dia, somando mais de um registro no mesmo dia. */
export function feedingLines(
  events: HealthEvent[],
  from: string,
  to: string,
  dogId: string,
): FeedingLine[] {
  const byDog = new Map<string, { name: string; units: Set<string>; days: Map<string, number> }>();

  for (const event of events) {
    if (event.category !== FOOD_CATEGORY || event.subcategory !== KIBBLE_SUBCATEGORY) continue;
    if (dogId && event.dog_id !== dogId) continue;
    if (event.event_date < from || event.event_date > to) continue;
    if (event.quantity == null || event.quantity <= 0) continue;

    const bucket = byDog.get(event.dog_id) ?? {
      name: event.dogs?.name ?? 'Cão',
      units: new Set<string>(),
      days: new Map<string, number>(),
    };
    const unit = event.inventory_items?.unit;
    if (unit) bucket.units.add(unit);
    bucket.days.set(event.event_date, (bucket.days.get(event.event_date) ?? 0) + event.quantity);
    byDog.set(event.dog_id, bucket);
  }

  return [...byDog.entries()]
    .map(([id, bucket]) => {
      const points = [...bucket.days.entries()]
        .map(([date, quantity]) => ({ date, quantity }))
        .sort((a, b) => a.date.localeCompare(b.date));
      return {
        dogId: id,
        dogName: bucket.name,
        unit: bucket.units.size === 1 ? ([...bucket.units][0] ?? null) : null,
        points,
        total: points.reduce((sum, point) => sum + point.quantity, 0),
      };
    })
    .sort((a, b) => a.dogName.localeCompare(b.dogName, 'pt-BR'));
}

export function chartSpan(from: string, to: string): number {
  return Math.max(differenceInCalendarDays(parseISO(to), parseISO(from)), 1);
}
