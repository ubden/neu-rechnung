import type { DocKind } from './types.ts'

/** Zuschaltbare Teile des Programms. Abschalten blendet nur aus, vorhandene Belege bleiben erhalten und erreichbar. */
export const MODULES = ['quotes', 'orders', 'recurring', 'progress', 'self_billing', 'bank', 'expenses', 'vat', 'stock', 'labels', 'quick_sale', 'time', 'measure', 'shops', 'cashbook', 'till'] as const
/** Bleibt aus, bis es jemand ausdrücklich einschaltet. Eine Kasse mit Bargeld bringt Pflichten mit sich (TSE, Kassenmeldung), auch ein Kassenbuch muss man täglich führen, Onlineshops brauchen einen Zugang. */
export const OPT_IN: readonly ModuleId[] = ['shops', 'cashbook', 'till']
export const USUAL: readonly ModuleId[] = MODULES.filter((m) => !OPT_IN.includes(m))
export type ModuleId = (typeof MODULES)[number]

/** Welche Belegart zu welchem Modul gehört. Ohne Eintrag gehört sie zum festen Kern. */
export const KIND_MODULE: Partial<Record<DocKind, ModuleId>> = {
  quote: 'quotes', order: 'orders', delivery: 'orders', proforma: 'orders', recurring_invoice: 'recurring',
  partial: 'progress', prepayment: 'progress', part_invoice: 'progress', partial_final: 'progress', final: 'progress', self_billing: 'self_billing',
}
export const kindOn = (k: DocKind, on: readonly ModuleId[]): boolean => { const m = KIND_MODULE[k]; return !m || on.includes(m) }

/** Vorschläge für die Einrichtung. Jeder Schalter lässt sich danach einzeln ändern. */
export const TRADES = {
  service: ['quotes', 'recurring', 'bank', 'expenses', 'vat', 'time'],
  craft: ['quotes', 'orders', 'progress', 'bank', 'expenses', 'vat', 'time', 'measure'],
  trade: ['quotes', 'orders', 'bank', 'expenses', 'vat', 'stock', 'labels', 'quick_sale'],
  all: USUAL,
} as const satisfies Record<string, readonly ModuleId[]>
export type Trade = keyof typeof TRADES
export const tradeOf = (all: readonly ModuleId[]): Trade | undefined => { const on = all.filter((m) => !OPT_IN.includes(m)); return (Object.keys(TRADES) as Trade[]).find((k) => TRADES[k].length === on.length && TRADES[k].every((m) => on.includes(m))) }
/** Module einer Branche. Was nur ausdrücklich eingeschaltet wird, bleibt dabei, wie es ist. */
export const tradeModules = (t: Trade, now: readonly ModuleId[]): ModuleId[] => MODULES.filter((m) => (OPT_IN.includes(m) ? now : TRADES[t]).includes(m))
/** Schaltet ein Modul um. Die Kasse braucht den Verkaufsbildschirm. */
export const toggled = (now: readonly ModuleId[], m: ModuleId, on: boolean): ModuleId[] => MODULES.filter((x) => (x === m ? on : now.includes(x) || (on && m === 'till' && x === 'quick_sale')) && !(x === 'till' && m === 'quick_sale' && !on))
