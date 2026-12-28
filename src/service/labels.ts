import { dec, m2 } from '../core/calc.ts'
import { barcode } from '../core/barcode.ts'
import { AppError } from '../core/errors.ts'
import { basePrice, shelf } from '../core/goods.ts'
import { BUILTIN_DESIGNS, formatOf, moduleWidth, pageSize, perPage, sanitizeDesign, sanitizeFormat, TIGHT, type LabelDesign, type LabelPrefs } from '../core/labels.ts'
import { codeOf, renderLabels, type LabelItem } from '../pdf/labels.ts'
import type { App } from './app.ts'
import type { Product } from './types.ts'

/** Höchstens so viele Etiketten auf einmal, damit ein Tippfehler nicht die ganze Rolle kostet */
export const MAX_LABELS = 2000
export interface LabelRequest extends LabelPrefs {
  items: { productId: number; copies: number }[]; start?: number | null
  /** Ungespeicherter Entwurf aus dem Gestalter */ draft?: Partial<LabelDesign> | null
  guides?: boolean | null
}
export interface LabelResult { bytes: Uint8Array; pages: number; labels: number; size: { width: number; height: number }; hints: { code: 'base_missing' | 'tight' | 'too_small' | 'was_none'; names: string[] }[] }

export const listDesigns = (app: App): LabelDesign[] => [...BUILTIN_DESIGNS, ...app.db.all<{ id: string; data: string }>('SELECT id, data FROM label_designs ORDER BY name COLLATE NOCASE').map((r) => ({ ...sanitizeDesign(JSON.parse(r.data) as LabelDesign), id: r.id }))]
const designRow = (app: App, id: string): object | null => { const r = app.db.get<{ data: string }>('SELECT data FROM label_designs WHERE id = ?', id); return r ? (JSON.parse(r.data) as object) : null }
export function saveDesign(app: App, x: Partial<LabelDesign>): LabelDesign {
  const d = sanitizeDesign(x), id = d.id && !BUILTIN_DESIGNS.some((b) => b.id === d.id) ? d.id : `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  if (!d.boxes.length) throw new AppError('label_empty')
  app.db.tx(() => {
    const was = designRow(app, id)
    app.db.run('INSERT INTO label_designs (id, name, data, updated_at) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, data = excluded.data, updated_at = excluded.updated_at', id, d.name, JSON.stringify({ ...d, id }), new Date().toISOString())
    app.db.change('label_design', id, was, { ...d, id })
  })
  return { ...d, id }
}
export const deleteDesign = (app: App, id: string): void => app.db.tx(() => { const was = designRow(app, id); if (!was) return; app.db.run('DELETE FROM label_designs WHERE id = ?', id); app.db.change('label_design', id, was, null) })

/**
 * Niedrigster Endpreis der 30 Tage vor der letzten Preissenkung (§ 11 Abs. 1 PAngV). Ohne echte Senkung gibt es nichts zu bewerben.
 * Preise, die nach einer Viertelstunde schon wieder geändert waren, gelten als Tippfehler.
 */
export function lowestBefore(app: App, p: Product): string | null {
  const rows = app.db.all<{ price: string; at: string }>('SELECT price, at FROM product_prices WHERE product_id = ? ORDER BY id', p.id)
  const real = rows.filter((r, i) => i === rows.length - 1 || Date.parse(rows[i + 1].at) - Date.parse(r.at) >= 15 * 60_000), now = real.at(-1)
  if (!now || real.length < 2 || now.price !== shelf(p)) return null
  const from = Date.parse(now.at) - 30 * 86_400_000, old = real.slice(0, -1), inside = old.filter((r, i) => Date.parse(r.at) >= from || Date.parse(old[i + 1]?.at ?? now.at) > from)
  const low = inside.reduce<string | null>((m, r) => (m === null || dec(r.price).lt(dec(m)) ? r.price : m), null)
  return low !== null && dec(now.price).lt(dec(low)) ? m2(dec(low)) : null
}
export async function labels(app: App, q: LabelRequest): Promise<LabelResult> {
  const format = formatOf(q), all = listDesigns(app), design = q.draft ? sanitizeDesign(q.draft) : all.find((d) => d.id === q.design) ?? all[0], c = app.company()
  const items: LabelItem[] = q.items.flatMap((i) => { const product = app.product(i.productId), copies = Math.max(0, Math.round(Number(i.copies) || 0)); return product && copies ? [{ product, copies, was: lowestBefore(app, product) }] : [] })
  const count = items.reduce((s, i) => s + i.copies, 0)
  if (!count) throw new AppError('label_none')
  if (count > MAX_LABELS) throw new AppError('label_many', String(MAX_LABELS))
  const has = (f: string) => design.boxes.some((b) => b.field === f), names = (f: (i: LabelItem) => boolean) => items.filter(f).map((i) => i.product.name), box = design.boxes.find((b) => b.field === 'barcode')
  const width = (i: LabelItem) => { const k = barcode(codeOf(i.product)); return k ? moduleWidth(k, box!.w * format.w, format.kind === 'roll' ? format.dpi ?? 203 : undefined) : 0 }
  const hints: LabelResult['hints'] = [
    { code: 'base_missing' as const, names: has('price') && !has('base') ? names((i) => !!basePrice(i.product)) : [] },
    { code: 'too_small' as const, names: box ? names((i) => width(i) === 0) : [] },
    { code: 'tight' as const, names: box ? names((i) => width(i) > 0 && width(i) < TIGHT) : [] },
    { code: 'was_none' as const, names: has('was') ? names((i) => !i.was) : [] },
  ].filter((h) => h.names.length)
  const { bytes, pages } = await renderLabels({ items, format, design, company: c, fontsDir: app.opt.fontsDir, start: q.start ?? 0, dx: q.dx, dy: q.dy, guides: !!q.guides })
  return { bytes, pages, labels: count, size: pageSize(format), hints }
}
/** Merkt sich Format, Entwurf, Feinabgleich und das nächste freie Etikett, damit beim nächsten Mal nur noch gedruckt werden muss. */
export function keepLabelPrefs(app: App, q: LabelRequest, count = 0): void {
  const f = formatOf(q), custom = q.custom ? sanitizeFormat(q.custom) : app.prefs().label.custom
  app.savePrefs({ label: { format: q.format, design: q.design, dx: Number(q.dx) || 0, dy: Number(q.dy) || 0, next: f.kind === 'sheet' ? ((q.start ?? 0) + count) % perPage(f) : 0, ...(custom ? { custom } : {}) } })
}
