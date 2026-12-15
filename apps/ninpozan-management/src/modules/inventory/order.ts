import type { InventoryMovement } from './types';

/** Mais recente primeiro: data do movimento, e o horário de registro no desempate. */
export function sortMovementsNewestFirst(movements: InventoryMovement[]): InventoryMovement[] {
  return [...movements].sort((a, b) => {
    const byDate = b.movement_date.localeCompare(a.movement_date);
    if (byDate !== 0) return byDate;
    return b.created_at.localeCompare(a.created_at);
  });
}
