import { describe, expect, it } from 'vitest';
import { sortMovementsNewestFirst } from './order';
import type { InventoryMovement } from './types';

function mov(id: string, movement_date: string, created_at: string): InventoryMovement {
  return {
    id,
    organization_id: 'org',
    item_id: 'item',
    kind: 'entrada',
    quantity: 1,
    movement_date,
    note: null,
    created_at,
  };
}

describe('sortMovementsNewestFirst', () => {
  it('coloca a data mais nova no topo e desempata pelo horário do registro', () => {
    const sorted = sortMovementsNewestFirst([
      mov('old', '2026-01-02', '2026-01-02T10:00:00Z'),
      mov('same-day-later', '2026-03-01', '2026-03-01T08:00:00Z'),
      mov('same-day-earlier', '2026-03-01', '2026-03-01T07:00:00Z'),
    ]);
    expect(sorted.map((row) => row.id)).toEqual(['same-day-later', 'same-day-earlier', 'old']);
  });
});
