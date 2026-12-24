import { decodeText, guessMapping, parseCsv, toContacts, toProducts, type ContactRow, type ImportKind, type Mapping, type ProductRow } from '../core/csv.ts'
import { AppError } from '../core/errors.ts'
import { codeKey } from '../core/barcode.ts'
import type { App } from './app.ts'
import { countRows } from './stock.ts'
import { readXlsx } from './xlsx.ts'

const low = (s?: string) => (s ?? '').trim().toLocaleLowerCase('de')
export interface CsvPreview { head: string[]; mapping: Mapping; sample: (ContactRow | ProductRow)[]; count: number; known: number; skipped: number }

function table(bytes: Uint8Array): { head: string[]; rows: string[][] } {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return parseCsv(decodeText(bytes))
  let all: string[][]
  try { all = readXlsx(bytes) } catch { throw new AppError('csv_empty') }
  const [head = [], ...rows] = all
  return { head, rows: rows.map((r) => head.map((_, i) => r[i] ?? '')) }
}
function read(app: App, kind: ImportKind, bytes: Uint8Array, given?: Mapping) {
  if (bytes.length > 20 * 1024 * 1024) throw new AppError('file_too_big')
  const { head, rows } = table(bytes)
  if (!head.length || !rows.length) throw new AppError('csv_empty')
  const mapping = given ?? guessMapping(kind, head)
  const { list, skipped } = kind === 'contact' ? toContacts(rows, mapping) : toProducts(rows, mapping, !!app.state().company?.smallBusiness)
  // Wiedererkennung: zuerst die eigene Nummer, sonst der Name, bei Kunden zusammen mit der Postleitzahl.
  const byGtin = new Map<string, number>(), byNo = new Map<string, number>(), byName = new Map<string, number>()
  if (kind === 'contact') for (const c of app.listContacts()) { if (c.customerNo) byNo.set(low(c.customerNo), c.id); byName.set(`${low(c.name)}|${low(c.zip)}`, c.id) }
  else for (const p of app.listProducts()) { if (p.gtin) byGtin.set(codeKey(p.gtin), p.id); if (p.articleNo) byNo.set(low(p.articleNo), p.id); byName.set(low(p.name), p.id) }
  const find = (x: ContactRow | ProductRow): number | undefined => {
    const gtin = kind === 'product' ? (x as ProductRow).gtin : undefined, scanned = gtin ? byGtin.get(codeKey(gtin)) : undefined
    if (scanned !== undefined) return scanned
    const no = low((kind === 'contact' ? (x as ContactRow).customerNo : (x as ProductRow).articleNo))
    return (no ? byNo.get(no) : undefined) ?? byName.get(kind === 'contact' ? `${low(x.name)}|${low((x as ContactRow).zip)}` : low(x.name))
  }
  return { head, mapping, list, skipped, find }
}
export function previewCsv(app: App, kind: ImportKind, bytes: Uint8Array, mapping?: Mapping): CsvPreview {
  const r = read(app, kind, bytes, mapping)
  return { head: r.head, mapping: r.mapping, sample: r.list.slice(0, 5), count: r.list.length, known: r.list.filter((x) => r.find(x) !== undefined).length, skipped: r.skipped }
}
/** Übernimmt die Liste in einem Zug: entweder ganz oder bei einem Fehler gar nicht. */
export function importCsv(app: App, kind: ImportKind, bytes: Uint8Array, mapping: Mapping, update: boolean): { added: number; updated: number; skipped: number } {
  const r = read(app, kind, bytes, mapping), out = { added: 0, updated: 0, skipped: r.skipped }
  // Zeilen mit eigener Nummer zuerst, damit eine automatisch vergebene Nummer nie mit ihnen zusammenstößt.
  const list = [...r.list].sort((a, b) => Number(!('customerNo' in a)) - Number(!('customerNo' in b)))
  const contacts = new Map(app.listContacts().map((c) => [c.id, c])), products = new Map(app.listProducts().map((p) => [p.id, p])), counted: { productId: number; counted: string }[] = []
  app.db.tx(() => {
    for (const x of list) {
      const id = r.find(x)
      if (id !== undefined && !update) { out.skipped++; continue }
      if (kind === 'contact') app.saveContactRow({ ...(id === undefined ? {} : contacts.get(id)), ...(x as ContactRow), id })
      else { const { onHand, ...p } = x as ProductRow, saved = app.saveProductRow({ ...(id === undefined ? {} : products.get(id)), ...p, id }); if (onHand !== undefined) counted.push({ productId: saved.id, counted: onHand }) }
      if (id === undefined) out.added++; else out.updated++
    }
    // Der Bestand aus der Liste gilt als Zählung von heute.
    if (counted.length) countRows(app, counted, null, 'Listenimport')
    app.db.audit('import', kind, null, out)
  })
  return out
}
