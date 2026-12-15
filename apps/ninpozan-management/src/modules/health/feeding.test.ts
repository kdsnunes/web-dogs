import { describe, expect, it } from 'vitest';
import { healthEventFormSchema } from './schema';
import { defaultFeedingRange, feedingLines } from './feeding';
import {
  healthSubcategoriesFor,
  hidesNextDue,
  consumesStock,
  subcategoriesFor,
} from '@/modules/taxonomy';
import type { HealthEvent } from './types';

function event(partial: Partial<HealthEvent> & Pick<HealthEvent, 'id' | 'dog_id' | 'event_date'>): HealthEvent {
  return {
    organization_id: 'org',
    category: 'Alimentação',
    subcategory: 'Ração',
    item_id: 'item',
    quantity: 80,
    description: null,
    next_due_date: null,
    created_at: '',
    updated_at: '',
    dogs: { name: 'Kaori' },
    inventory_items: { name: 'Ração', unit: 'g' },
    ...partial,
  };
}

describe('grooming e ração', () => {
  it('mostra Banho na saúde e mantém shampoo no estoque', () => {
    expect(healthSubcategoriesFor('Grooming')).toEqual(['Banho']);
    expect(subcategoriesFor('Grooming')).toEqual(['Shampoo', 'Condicionador', 'Protetor térmico']);
    expect(consumesStock('Grooming', 'Banho')).toBe(false);
  });

  it('esconde o vencimento só na ração', () => {
    expect(hidesNextDue('Alimentação', 'Ração')).toBe(true);
    expect(hidesNextDue('Alimentação', 'Suplemento')).toBe(false);
    expect(consumesStock('Alimentação', 'Ração')).toBe(true);
  });

  it('aceita banho sem item e recusa ração sem quantidade', () => {
    const bath = healthEventFormSchema.safeParse({
      dog_id: '11111111-1111-4111-8111-111111111111',
      category: 'Grooming',
      subcategory: 'Banho',
      event_date: '2026-12-15',
    });
    expect(bath.success).toBe(true);

    const meal = healthEventFormSchema.safeParse({
      dog_id: '11111111-1111-4111-8111-111111111111',
      category: 'Alimentação',
      subcategory: 'Ração',
      item_id: '22222222-2222-4222-8222-222222222222',
      event_date: '2026-12-15',
      next_due_date: '2026-12-20',
    });
    expect(meal.success).toBe(false);
  });
});

describe('feedingLines', () => {
  it('soma o mesmo dia e ignora o que está fora do período', () => {
    const lines = feedingLines(
      [
        event({ id: '1', dog_id: 'a', event_date: '2026-12-01', quantity: 70, dogs: { name: 'Kaori' } }),
        event({ id: '2', dog_id: 'a', event_date: '2026-12-01', quantity: 10, dogs: { name: 'Kaori' } }),
        event({ id: '3', dog_id: 'b', event_date: '2026-12-02', quantity: 90, dogs: { name: 'Banger' } }),
        event({ id: '4', dog_id: 'a', event_date: '2026-11-01', quantity: 100, dogs: { name: 'Kaori' } }),
        event({ id: '5', dog_id: 'a', event_date: '2026-12-03', category: 'Grooming', subcategory: 'Banho', quantity: null }),
      ],
      '2026-12-01',
      '2026-12-15',
      '',
    );
    expect(lines.map((line) => line.dogName)).toEqual(['Banger', 'Kaori']);
    expect(lines.find((line) => line.dogId === 'a')?.points).toEqual([{ date: '2026-12-01', quantity: 80 }]);
    expect(defaultFeedingRange('2026-12-15').from).toBe('2026-11-16');
  });
});
