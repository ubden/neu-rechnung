import type { DocKind } from './types.ts'

/** Zuschaltbare Teile des Programms. Abschalten blendet nur aus, vorhandene Belege bleiben erhalten und erreichbar. */
export const MODULES = ['quotes', 'orders', 'recurring', 'progress', 'self_billing', 'bank', 'expenses', 'stock', 'labels', 'quick_sale', 'time', 'measure'] as const
export type ModuleId = (typeof MODULES)[number]

/** Welche Belegart zu welchem Modul gehört. Ohne Eintrag gehört sie zum festen Kern. */
export const KIND_MODULE: Partial<Record<DocKind, ModuleId>> = {
  quote: 'quotes', order: 'orders', delivery: 'orders', proforma: 'orders', recurring_invoice: 'recurring',
  partial: 'progress', prepayment: 'progress', part_invoice: 'progress', partial_final: 'progress', final: 'progress', self_billing: 'self_billing',
}
export const kindOn = (k: DocKind, on: readonly ModuleId[]): boolean => { const m = KIND_MODULE[k]; return !m || on.includes(m) }

/** Vorschläge für die Einrichtung. Jeder Schalter lässt sich danach einzeln ändern. */
export const TRADES = {
  service: ['quotes', 'recurring', 'bank', 'expenses', 'time'],
  craft: ['quotes', 'orders', 'progress', 'bank', 'expenses', 'time', 'measure'],
  trade: ['quotes', 'orders', 'bank', 'expenses', 'stock', 'labels', 'quick_sale'],
  all: [...MODULES],
} as const satisfies Record<string, readonly ModuleId[]>
export type Trade = keyof typeof TRADES
export const tradeOf = (on: readonly ModuleId[]): Trade | undefined => (Object.keys(TRADES) as Trade[]).find((k) => TRADES[k].length === on.length && TRADES[k].every((m) => on.includes(m)))
