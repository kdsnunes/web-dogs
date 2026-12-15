// Taxonomia compartilhada entre Estoque e Saúde & Protocolos.
// Categorias de estoque (consomem itens) + categoria Clínico (sem estoque).

export const stockTaxonomy = {
  Alimentação: ['Ração', 'Suplemento'],
  Grooming: ['Shampoo', 'Condicionador', 'Protetor térmico'],
  Saúde: [
    'Vacina',
    'Probiótico',
    'Corticóide',
    'Antiinflamatório',
    'Cicatrizantes',
    'Hidratantes de pele',
    'Antiparasitário',
    'Vermífugo',
  ],
} as const;

export type StockCategory = keyof typeof stockTaxonomy;

export const stockCategories = Object.keys(stockTaxonomy) as StockCategory[];

export const CLINICAL_CATEGORY = 'Clínico';

export const clinicalSubcategories = ['Cio', 'Troca de pelagem', 'Consulta', 'Peso'] as const;

/** Categorias disponíveis na tela de Saúde (estoque + clínico). */
export const healthCategories: string[] = [...stockCategories, CLINICAL_CATEGORY];

export const BATH_SUBCATEGORY = 'Banho';
export const FOOD_CATEGORY = 'Alimentação';
export const KIBBLE_SUBCATEGORY = 'Ração';

export function isStockCategory(category: string): boolean {
  return (stockCategories as string[]).includes(category);
}

export function subcategoriesFor(category: string): readonly string[] {
  if (category === CLINICAL_CATEGORY) return clinicalSubcategories;
  return stockTaxonomy[category as StockCategory] ?? [];
}

/**
 * Subcategorias da tela de Saúde. Grooming aqui é só o banho: shampoo e
 * condicionador ficam no estoque e não são lançados como uso.
 */
export function healthSubcategoriesFor(category: string): readonly string[] {
  if (category === 'Grooming') return [BATH_SUBCATEGORY];
  return subcategoriesFor(category);
}

/** O registro tira item do estoque. Banho não: ele só marca a data. */
export function consumesStock(category: string, subcategory: string): boolean {
  return isStockCategory(category) && subcategory !== BATH_SUBCATEGORY;
}

/** Ração é o que o cão comeu naquele dia; não tem próximo vencimento. */
export function hidesNextDue(category: string, subcategory: string): boolean {
  return category === FOOD_CATEGORY && subcategory === KIBBLE_SUBCATEGORY;
}
