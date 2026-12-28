import { BarcodeFormat, BinaryBitmap, DecodeHintType, GlobalHistogramBinarizer, MultiFormatReader, RGBLuminanceSource } from '@zxing/library'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { barcode, checkDigit, isGtin, ownCode, type Barcode } from '../src/core/barcode.ts'
import { addDays, computeTotals, dec, localToday, m2 } from '../src/core/calc.ts'
import { AppError } from '../src/core/errors.ts'
import { basePrice, byCode, grossOf, netOf } from '../src/core/goods.ts'
import { BUILTIN_DESIGNS, FORMATS, formatOf, moduleWidth, pageSize, perPage, place, sanitizeDesign, sanitizeFormat } from '../src/core/labels.ts'
import type { DocData, TaxCase } from '../src/core/types.ts'
import { codeOf, fieldText } from '../src/pdf/labels.ts'
import { deleteDesign, labels, listDesigns, lowestBefore, saveDesign } from '../src/service/labels.ts'
import { parseContent } from '../src/core/csv.ts'
import { acceptBank, assignBank, bankState, importBank, releaseBank } from '../src/service/bank.ts'
import { importCsv, previewCsv } from '../src/service/csvimport.ts'
import { archiveExport } from '../src/service/exports.ts'
import { profit } from '../src/service/profit.ts'
import { bestSellers, saleCancel, saleDay, saleDoc, saleLines, salePaid, saleReturn, sell } from '../src/service/sale.ts'
import { arrivals, arrivedOn, bookArrival, bookStock, countStock, onHand, stockExport, stockMoves, stockState, trackStock, undoMove } from '../src/service/stock.ts'
import type { Product } from '../src/service/types.ts'
import { company, doc, line, newValidator, partner } from './helpers.ts'
import { newApp, unzip, tamper } from './service-helpers.ts'

type A = ReturnType<typeof newApp>
const today = localToday()
const code = async (f: () => unknown): Promise<string> => { try { await f(); return 'ok' } catch (e) { return e instanceof AppError ? e.code : (e as Error).message } }
const why = async <T,>(f: Promise<T>): Promise<T> => f.catch((e) => { throw e instanceof AppError && e.detail ? new Error(`${e.code} ${JSON.stringify(e.detail)}`) : e })
const text = async (b: Uint8Array) => { const d = await getDocument({ data: new Uint8Array(b), verbosity: 0 }).promise, out: string[] = []; for (let i = 1; i <= d.numPages; i++) out.push(...(await (await d.getPage(i)).getTextContent()).items.map((x) => ('str' in x ? x.str : ''))); return out.join(' ').replace(/\s+/g, ' ') }
const goods = (app: A, o: Partial<Product> = {}) => app.saveProduct({ name: 'Tee', unit: 'C62', price: '10', taxCase: 'S19', stock: true, ...o })
const have = (app: A, p: Product) => onHand(app).get(p.id) ?? '0'
/** Liest die Balken mit einer fremden Bibliothek, wie es ein Handscanner täte. */
const scan = (b: Barcode): string => {
  const k = 3, width = (b.modules + b.quiet[0] + b.quiet[1]) * k, row = new Uint8ClampedArray(width).fill(255)
  let x = b.quiet[0] * k
  b.bars.forEach((n, i) => { if (i % 2 === 0) row.fill(0, x, x + n * k); x += n * k })
  const h = 20, data = new Uint8ClampedArray(width * h)
  for (let y = 0; y < h; y++) data.set(row, y * width)
  const reader = new MultiFormatReader()
  return reader.decode(new BinaryBitmap(new GlobalHistogramBinarizer(new RGBLuminanceSource(data, width, h))), new Map<DecodeHintType, unknown>([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.CODE_128]], [DecodeHintType.TRY_HARDER, true]])).getText()
}

describe('Endpreise', () => {
  it('trifft das Preisschild immer auf den Cent', () => {
    let seed = 7
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const cases: TaxCase[] = ['S19', 'S7', 'KU']
    for (let k = 0; k < 400; k++) {
      const lines = Array.from({ length: 1 + rnd(6) }, () => { const taxCase = cases[rnd(3)], gross = m2(dec(1 + rnd(30000)).div(100)); return line({ qty: rnd(4) ? String(1 + rnd(9)) : m2(dec(1 + rnd(900)).div(100)), gross, unitPrice: netOf(gross, taxCase), taxCase, ...(rnd(4) ? {} : { discountPct: String(1 + rnd(40)) }) }) })
      const t = computeTotals({ lines, prices: 'gross', docDiscountPct: rnd(3) ? undefined : '3', shipping: rnd(3) ? undefined : '4.90' }), add = (l: string[]) => m2(l.reduce((s, v) => s.plus(dec(v)), dec(0)))
      expect(m2(dec(t.shown!.lines).minus(dec(t.shown!.docDiscount)).plus(dec(t.shown!.shipping)))).toBe(t.gross)
      expect(add(t.lines.map((l) => l.net))).toBe(t.lineNet)
      expect(m2(dec(t.lineNet).minus(dec(t.docDiscount)).plus(dec(t.shipping)))).toBe(t.net)
      expect(m2(dec(t.net).plus(dec(t.tax)))).toBe(t.gross)
      for (const g of t.groups) expect(dec(g.basis).times(g.rate).div(100).minus(dec(g.tax)).abs().lte('0.0101')).toBe(true)
    }
  })
  it('rechnet Netto zurück, ohne den Endpreis zu verändern', () => { for (const g of ['0.01', '0.99', '1.00', '4.99', '19.95', '249.99', '99999.99']) for (const t of ['S19', 'S7', 'KU'] as TaxCase[]) expect(grossOf(netOf(g, t), t)).toBe(g) })
  it.each(['xrechnung-cii', 'xrechnung-ubl', 'zugferd'] as const)('besteht die amtliche Prüfung als %s', async (eformat) => {
    const app = newApp(), lines = [line({ qty: '3', gross: '0.99', unitPrice: netOf('0.99', 'S19'), unit: 'C62' }), line({ qty: '7', gross: '1.49', unitPrice: netOf('1.49', 'S7'), taxCase: 'S7', discountPct: '15' }), line({ qty: '0.334', unit: 'KGM', gross: '12.90', unitPrice: netOf('12.90', 'S7'), taxCase: 'S7' })]
    for (const o of [{}, { docDiscountPct: '5', shipping: '4.90' }] as Partial<DocData>[]) {
      const id = await app.finalize(app.saveDraft(doc({ eformat, prices: 'gross', lines, ...o }))), d = app.getDoc(id)
      expect(d.report?.verdict).toBe('valid')
      expect(d.report?.messages.filter((f) => f.severity === 'error' || f.severity === 'fatal')).toEqual([])
      const x = d.artifacts.find((a) => a.role === 'xml') ?? d.artifacts[0], back = await newValidator().validate(app.artifact(x.id).bytes, 'x')
      expect(back.parsed?.gross).toBe(d.gross)
    }
  }, 60_000)
})

describe('Strichcodes', () => {
  it('prüft Ziffern und erkennt Tippfehler', () => {
    expect(checkDigit('400638133393')).toBe('1')
    expect(['4006381333931', '96385074', '036000291452', '4006 3813 33931'].map(isGtin)).toEqual([true, true, true, true])
    expect(['4006381333932', '123', 'ABC', ''].map(isGtin)).toEqual([false, false, false, false])
  })
  it('wird von einem fremden Leser gelesen', () => {
    for (const c of ['4006381333931', '9783161484100', '5901234123457', '2000000000015', ownCode(4711)]) expect(scan(barcode(c)!)).toBe(c)
    expect(scan(barcode('96385074')!)).toBe('96385074')
    expect(scan(barcode('036000291452')!)).toBe('0036000291452')
    for (const c of ['A-1001', 'KABEL 3x1,5', '12345', '123456', '1234567', 'AB1234567CD', '98', 'x9', 'Lager/7~{}', '00012345678901']) expect(scan(barcode(c)!)).toBe(c)
  })
  it('lehnt ab, was sich nicht drucken lässt', () => { expect([barcode(''), barcode('Größe'), barcode('x'.repeat(41))]).toEqual([null, null, null]) })
  it('findet Artikel auch ohne führende Nullen und über die eigene Nummer', () => {
    const list = [{ id: 1, gtin: '0036000291452' }, { id: 2, articleNo: 'A-7' }, { id: 3 }]
    expect(['36000291452', '036000291452', 'a-7', ownCode(3), 'zz', ''].map((c) => byCode(list, c)?.id)).toEqual([1, 1, 2, 3, undefined, undefined])
  })
  it('macht Balken auf Etikettendruckern zu ganzen Druckpunkten', () => {
    const b = barcode('4006381333931')!
    for (const dpi of [203, 300]) { const w = moduleWidth(b, 45, dpi), dots = w / (25.4 / dpi); expect(Math.abs(dots - Math.round(dots))).toBeLessThan(1e-9); expect(w * 113).toBeLessThanOrEqual(45) }
    expect(moduleWidth(b, 8, 203)).toBe(0)
    expect(moduleWidth(b, 200)).toBe(0.5)
  })
})

describe('Grundpreis', () => {
  const p = (gross: string, qty: string, unit: string) => basePrice({ gross, price: '0', taxCase: 'S7', content: { qty, unit: unit as 'GRM' } })
  it('rechnet auf Kilogramm, Liter und Meter und entfällt, wo er nichts sagt', () => {
    expect(p('2.49', '250', 'GRM')).toEqual({ price: '9.96', unit: 'KGM' })
    expect(p('0.89', '330', 'MLT')).toEqual({ price: '2.70', unit: 'LTR' })
    expect(p('6.00', '1.5', 'LTR')).toEqual({ price: '4.00', unit: 'LTR' })
    expect(p('5', '250', 'CMT')).toEqual({ price: '2.00', unit: 'MTR' })
    expect([p('5', '1', 'KGM'), p('5', '1000', 'GRM'), p('5', '5', 'GRM'), p('5', '0', 'GRM'), p('5', '3', 'C62')]).toEqual([null, null, null, null, null])
  })
})

describe('Artikel', () => {
  it('lässt eine GTIN nur einmal zu und merkt sich den Preisverlauf', () => {
    const app = newApp(), p = goods(app, { gtin: '4006381333931', gross: '5.99', price: netOf('5.99', 'S19') })
    expect(() => goods(app, { name: 'Zwei', gtin: '4006381333931' })).toThrow('gtin_taken')
    app.saveProduct({ ...p, description: 'neu' }); app.saveProduct({ ...p, gross: '4.99' })
    expect(app.db.all<{ price: string }>('SELECT price FROM product_prices ORDER BY id').map((r) => r.price)).toEqual(['5.99', '4.99'])
    expect(() => app.db.run('UPDATE product_prices SET price = 1')).toThrow('LOCKED')
  })
  it('nennt den niedrigsten Preis der 30 Tage vor der Senkung', () => {
    const app = newApp(), p = goods(app, { gross: '9.99' }), at = (days: number, min = 0) => new Date(Date.now() - days * 86_400_000 + min * 60_000).toISOString()
    const set = (rows: [string, string][]) => { const q = app.saveProduct({ name: `P${rows.length}${rows[0][0]}`, unit: 'C62', price: '1', taxCase: 'S19', gross: rows.at(-1)![0] }); tamper(app, 'DROP TRIGGER IF EXISTS product_prices_locked_d'); app.db.run('DELETE FROM product_prices WHERE product_id = ?', q.id); for (const [price, t] of rows) app.db.run('INSERT INTO product_prices (product_id, price, at) VALUES (?,?,?)', q.id, price, t); return lowestBefore(app, q) }
    expect(lowestBefore(app, p)).toBeNull()
    expect(set([['9.99', at(90)], ['7.99', at(1)]])).toBe('9.99')
    expect(set([['8.49', at(90)], ['9.99', at(20)], ['7.99', at(1)]])).toBe('8.49')
    expect(set([['6.00', at(90)], ['9.99', at(40)], ['7.99', at(1)]])).toBe('9.99')
    // Erst erhöht und dann auf den alten Preis gesenkt ist keine Senkung.
    expect(set([['7.99', at(90)], ['9.99', at(5)], ['7.99', at(1)]])).toBeNull()
    expect(set([['9.99', at(90)], ['1.99', at(3)], ['9.99', at(3, 5)], ['7.99', at(1)]])).toBe('9.99')
    expect(set([['5.00', at(9)], ['6.00', at(1)]])).toBeNull()
  })
})

describe('Bestand', () => {
  const o = (p: Product, qty = '10', x: Partial<DocData> = {}): DocData => doc({ kind: 'order', eformat: 'pdf', dueDate: undefined, serviceDate: undefined, lines: [line({ id: 'a', name: p.name, productId: p.id, qty, unit: 'C62', unitPrice: '10' })], ...x })
  const inv = (p: Product, qty = '3', x: Partial<DocData> = {}): DocData => doc({ date: today, serviceDate: today, eformat: 'pdf', lines: [line({ id: `l${qty}`, name: p.name, productId: p.id, qty, unit: 'C62', unitPrice: '10' })], ...x })
  const finish = (app: A, id: number, change?: (d: DocData) => DocData) => { if (change) app.saveDraft(change(app.getDoc(id).data), id); return why(app.finalize(id)) }

  it('bucht ein und aus, zählt und hebt nur Buchungen von Hand auf', async () => {
    const app = newApp(), p = goods(app, { stock: false, cost: '4' })
    bookStock(app, { kind: 'in', items: [{ productId: p.id, qty: '10', cost: '5' }] }); bookStock(app, { kind: 'in', items: [{ productId: p.id, qty: '10', cost: '7' }] })
    bookStock(app, { kind: 'out', items: [{ productId: p.id, qty: '2.5' }], note: 'Bruch' })
    expect(app.product(p.id)).toMatchObject({ stock: true, cost: '7' })
    expect(stockState(app)).toMatchObject({ value: '105.00', rows: [{ qty: '17.5', cost: '6.00', value: '105.00', low: false }] })
    expect(countStock(app, [{ productId: p.id, counted: '17' }])).toBe(1); expect(countStock(app, [{ productId: p.id, counted: '17' }])).toBe(0)
    expect(have(app, p)).toBe('17')
    const m = stockMoves(app, p.id); expect(m.map((x) => [x.kind, x.qty, x.counted])).toEqual([['count', '0', '17'], ['count', '-0.5', '17'], ['out', '-2.5', null], ['in', '10', null], ['in', '10', null]])
    undoMove(app, m[2].id); expect(have(app, p)).toBe('19.5')
    expect(await code(() => undoMove(app, m[2].id))).toBe('locked')
    expect(await code(() => bookStock(app, { kind: 'in', items: [] }))).toBe('stock_empty')
    expect(await code(() => bookStock(app, { kind: 'in', items: [{ productId: p.id, qty: '-1' }] }))).toBe('stock_negative')
    expect(await code(() => bookStock(app, { kind: 'in', date: addDays(today, 1), items: [{ productId: p.id, qty: '1' }] }))).toBe('stock_date')
    expect(() => app.db.run('DELETE FROM stock_moves')).toThrow('LOCKED'); expect(app.db.verify().ok).toBe(true)
  })
  it('vergisst Preis und Zählung einer aufgehobenen Buchung', () => {
    const app = newApp(), p = goods(app)
    bookStock(app, { kind: 'in', items: [{ productId: p.id, qty: '10', cost: '1' }] }); bookStock(app, { kind: 'in', items: [{ productId: p.id, qty: '10', cost: '100' }] })
    expect(stockState(app).value).toBe('1010.00'); undoMove(app, stockMoves(app, p.id)[0].id); expect(stockState(app)).toMatchObject({ value: '10.00', rows: [{ qty: '10', cost: '1.00' }] })
    countStock(app, [{ productId: p.id, counted: '8' }]); expect(stockState(app).rows[0].counted).toBe(today)
    undoMove(app, stockMoves(app, p.id)[0].id); expect(stockState(app).rows[0]).toMatchObject({ qty: '10', counted: null })
  })
  it('schaltet den Bestand für gewählte Artikel ein und aus, ohne Buchungen zu verlieren', () => {
    const app = newApp(), a = goods(app), b = goods(app, { name: 'Kaffee', stock: false })
    bookStock(app, { kind: 'in', items: [{ productId: a.id, qty: '3' }] }); trackStock(app, [b.id])
    expect([!!app.product(a.id)?.stock, !!app.product(b.id)?.stock]).toEqual([false, true]); expect(stockState(app)).toMatchObject({ rows: [{ qty: '0' }], untracked: 1 })
    trackStock(app, [a.id, b.id]); expect(stockState(app).rows.map((r) => [r.product.name, r.qty])).toEqual(expect.arrayContaining([['Tee', '3'], ['Kaffee', '0']]))
  })
  it('zeigt den Bestand zu einem Stichtag', () => {
    const app = newApp(), p = goods(app, { cost: '2' })
    bookStock(app, { kind: 'in', date: '2026-01-10', items: [{ productId: p.id, qty: '10', cost: '3' }] }); bookStock(app, { kind: 'out', date: '2026-02-10', items: [{ productId: p.id, qty: '4' }] })
    expect(['2026-01-09', '2026-01-31', '2026-03-01'].map((d) => stockState(app, d).rows[0]).map((r) => [r.qty, r.value])).toEqual([['0', null], ['10', '30.00'], ['6', '18.00']])
  })
  it('bucht Auftrag, Lieferschein und Rechnung nur einmal ab', async () => {
    const app = newApp(), p = goods(app)
    bookStock(app, { kind: 'in', items: [{ productId: p.id, qty: '20' }] })
    const ord = await app.finalize(app.saveDraft(o(p))); expect(have(app, p)).toBe('20')
    const del = await finish(app, app.createFollowUp(ord, 'delivery'), (d) => ({ ...d, serviceDate: today, lines: [{ ...d.lines[0], qty: '6' }] })); expect(have(app, p)).toBe('14')
    await finish(app, app.createFollowUp(del, 'invoice')); expect(have(app, p)).toBe('14')
    const rest = await finish(app, app.createFollowUp(ord, 'invoice'), (d) => ({ ...d, serviceDate: today })); expect(have(app, p)).toBe('10')
    // Der Lieferschein nach der Rechnung bewegt nichts mehr.
    const late = await finish(app, app.createFollowUp(ord, 'delivery'), (d) => ({ ...d, serviceDate: today })); expect(have(app, p)).toBe('10')
    app.voidDoc(late, true); expect(have(app, p)).toBe('10'); app.voidDoc(late, false)
    await finish(app, app.createFollowUp(rest, 'cancellation')); expect(have(app, p)).toBe('10')
    app.voidDoc(late, true); expect(have(app, p)).toBe('14')
  })
  it('folgt Storno, Korrektur und Gutschrift', async () => {
    const app = newApp(), p = goods(app)
    bookStock(app, { kind: 'in', items: [{ productId: p.id, qty: '10' }] })
    const a = await app.finalize(app.saveDraft(inv(p))); expect(have(app, p)).toBe('7')
    const fix = await finish(app, app.createFollowUp(a, 'correction'), (d) => ({ ...d, lines: [{ ...d.lines[0], qty: '5' }] })); expect(have(app, p)).toBe('5')
    await finish(app, app.createFollowUp(fix, 'cancellation')); expect(have(app, p)).toBe('10')
    const b = await app.finalize(app.saveDraft(inv(p, '4'))); expect(have(app, p)).toBe('6')
    await finish(app, app.createFollowUp(b, 'credit_note'), (d) => ({ ...d, lines: [{ ...d.lines[0], qty: '1' }] })); expect(have(app, p)).toBe('7')
    await finish(app, app.createFollowUp(b, 'credit_note'), (d) => ({ ...d, restock: false, lines: [{ ...d.lines[0], qty: '1' }] })); expect(have(app, p)).toBe('7')
    expect(app.db.verify().ok).toBe(true)
  })
  it('ersetzt Teilrechnungen durch die Schlussrechnung', async () => {
    const app = newApp(), p = goods(app)
    bookStock(app, { kind: 'in', items: [{ productId: p.id, qty: '10' }] })
    const part = await app.finalize(app.saveDraft(inv(p, '4', { kind: 'part_invoice' }))); expect(have(app, p)).toBe('6')
    const fin = await finish(app, app.createFollowUp(part, 'final', [part]), (d) => ({ ...d, serviceDate: today, lines: [line({ name: p.name, productId: p.id, qty: '9', unit: 'C62', unitPrice: '10' }), ...d.lines.filter((l) => l.deductionOf)] })); expect(have(app, p)).toBe('1')
    await finish(app, app.createFollowUp(fin, 'cancellation')); expect(have(app, p)).toBe('6')
  })
  it('erkennt Artikel über Nummer, Namen und verwandte Einheiten, bewegt aber nur geführte', async () => {
    const app = newApp(), kg = goods(app, { name: 'Kies', articleNo: 'K1', unit: 'KGM' }), off = goods(app, { name: 'Beratung', stock: false })
    await app.finalize(app.saveDraft(inv(kg, '1', { lines: [line({ name: ' kies ', qty: '2', unit: 'TNE', unitPrice: '1' }), line({ name: 'anders', articleNo: 'k1', qty: '500', unit: 'GRM', unitPrice: '1' }), line({ name: 'Beratung' })] })))
    expect([have(app, kg), have(app, off)]).toEqual(['-2000.5', '0'])
  })
  it('warnt vor zu wenig Ware und zählt, was nachzubestellen ist', () => {
    const app = newApp(), p = goods(app, { minStock: '5' })
    app.savePrefs({ modules: [...app.prefs().modules.filter((m) => m !== 'stock'), 'stock'] })
    bookStock(app, { kind: 'in', items: [{ productId: p.id, qty: '6' }] }); expect(app.state().stockLow).toBe(0)
    expect(app.check(inv(p, '7')).issues.find((i) => i.code === 'stock_short')).toMatchObject({ severity: 'warning', field: 'lines.0.qty', params: { n: '6 Stück' } })
    expect(app.check(inv(p, '6')).issues.some((i) => i.code === 'stock_short')).toBe(false)
    bookStock(app, { kind: 'out', items: [{ productId: p.id, qty: '1' }] }); expect(app.state().stockLow).toBe(1)
  })
  it('bucht Eingangsrechnungen ein und lernt die Zuordnung', async () => {
    const seller = newApp(), app = newApp(), known = goods(app, { name: 'Schraube', gtin: '4006381333931' }), box = goods(app, { name: 'Dübel 8 mm' })
    const send = async (n: string) => { const id = await seller.finalize(seller.saveDraft(doc({ eformat: 'xrechnung-cii', partner: { ...partner, name: company.name }, lines: [line({ name: 'Schraube', qty: '100', unit: 'C62', unitPrice: '0.10' }), line({ name: `Karton Dübel`, articleNo: 'D8', qty: '2', unit: 'C62', unitPrice: '6' })], orderRef: n }))), a = seller.getDoc(id).artifacts.find((x) => x.role === 'xml')!; const { importFiles } = await import('../src/service/incoming.ts'); return (await importFiles(app, [{ name: `${n}.xml`, bytes: seller.artifact(a.id).bytes }]))[0].id! }
    const one = await send('A'), first = arrivals(app, one)
    expect(first.map((l) => [l.name, l.productId, l.qty])).toEqual([['Schraube', known.id, '100'], ['Karton Dübel', null, '2']])
    expect(arrivedOn(app, one)).toBeNull()
    expect(bookArrival(app, one, [{ index: 0, productId: known.id, qty: '100' }, { index: 1, productId: box.id, qty: '100' }])).toBe(2)
    expect([have(app, known), have(app, box), app.product(box.id)!.cost, arrivedOn(app, one)]).toEqual(['100', '100', '0.12', today])
    expect(await code(() => bookArrival(app, one, [{ index: 0, productId: known.id, qty: '1' }]))).toBe('stock_booked')
    // Beim nächsten Mal kennt das Programm den Karton zu 50 Stück.
    expect(arrivals(app, await send('B')).map((l) => [l.productId, l.qty])).toEqual([[known.id, '100'], [box.id, '100']])
  }, 30_000)
})

describe('Etiketten', () => {
  it('legt jedes Etikett ganz auf das Blatt', () => {
    for (const f of FORMATS.filter((x) => x.kind === 'sheet')) for (const n of [0, perPage(f) - 1]) { const p = place(f, n); expect(p.x).toBeGreaterThanOrEqual(-0.01); expect(p.y).toBeGreaterThanOrEqual(-0.01); expect(p.x + f.w).toBeLessThanOrEqual(210.01); expect(p.y + f.h).toBeLessThanOrEqual(297.01) }
    expect(new Set(FORMATS.map((f) => f.id)).size).toBe(FORMATS.length)
    expect(pageSize(formatOf({ format: 'dymo-99012' }))).toEqual({ width: 36, height: 89 })
  })
  it('druckt Bögen ab der gewählten Stelle und Rollen einzeln', async () => {
    const app = newApp(), p = goods(app, { name: 'Darjeeling First Flush', gtin: '4006381333931', gross: '7.49', content: { qty: '125', unit: 'GRM' }, taxCase: 'S7', deposit: '0.25' }), base = { design: 'barcode', dx: 0, dy: 0, items: [{ productId: p.id, copies: 70 }] }
    const a = await labels(app, { ...base, format: 'a4-65' }); expect([a.pages, a.labels, a.size]).toEqual([2, 70, { width: 210, height: 297 }])
    expect((await labels(app, { ...base, format: 'a4-65', start: 61 })).pages).toBe(3)
    const r = await labels(app, { ...base, format: 'r-57x32', items: [{ productId: p.id, copies: 3 }] }); expect(r.pages).toBe(3)
    const t = await text(r.bytes); for (const s of ['Darjeeling First Flush', '7,49 €', '59,92 € / kg', '125 g', '4 006381 333931']) expect(t).toContain(s)
    expect(await text((await labels(app, { ...base, design: 'price', format: 'r-57x32', items: [{ productId: p.id, copies: 1 }] })).bytes)).toContain('zzgl. 0,25 € Pfand')
    expect(await code(() => labels(app, { ...base, format: 'a4-65', items: [] }))).toBe('label_none')
    expect(await code(() => labels(app, { ...base, format: 'a4-65', items: [{ productId: p.id, copies: 5000 }] }))).toBe('label_many')
  })
  it('weist auf fehlenden Grundpreis und zu schmale Codes hin', async () => {
    const app = newApp(), p = goods(app, { gross: '7.49', content: { qty: '125', unit: 'GRM' }, articleNo: 'EIN-SEHR-LANGER-CODE-1234' }), draft = { boxes: [{ id: 'p', field: 'price' as const, x: 0, y: 0, w: 1, h: 0.5, align: 'left' as const }, { id: 'b', field: 'barcode' as const, x: 0, y: 0.5, w: 0.5, h: 0.5, align: 'left' as const }] }
    expect((await labels(app, { format: 'r-40x30', design: '', dx: 0, dy: 0, draft, items: [{ productId: p.id, copies: 1 }] })).hints.map((h) => h.code)).toEqual(['base_missing', 'too_small'])
  })
  it('speichert eigene Entwürfe und lässt die mitgelieferten in Ruhe', () => {
    const app = newApp(), d = saveDesign(app, { ...BUILTIN_DESIGNS[0], name: 'Meins' })
    expect(d.id).not.toBe('price'); expect(listDesigns(app).map((x) => x.name)).toEqual([...BUILTIN_DESIGNS.map((x) => x.name), 'Meins'])
    saveDesign(app, { ...d, name: 'Neu' }); expect(listDesigns(app).at(-1)!.name).toBe('Neu'); deleteDesign(app, d.id); expect(listDesigns(app)).toHaveLength(BUILTIN_DESIGNS.length)
    for (const b of BUILTIN_DESIGNS) expect(sanitizeDesign(b).boxes).toEqual(b.boxes)
    expect(sanitizeDesign({ boxes: [{ field: 'script' }, { field: 'price', x: 9, y: -1, w: 5, h: 0 }] as never }).boxes).toEqual([{ id: 'price', field: 'price', x: 0, y: 0, w: 1, h: 0.04, align: 'left' }])
    expect(sanitizeFormat({ kind: 'sheet', w: 999, h: -1, cols: 0, rows: 99 })).toMatchObject({ w: 210, h: 8, cols: 1, rows: 40 })
  })
  it('nimmt für den Code die GTIN, dann die Artikelnummer, dann eine eigene Nummer', () => {
    expect([{ id: 5, gtin: '4006381333931', articleNo: 'A' }, { id: 5, articleNo: 'A' }, { id: 5, articleNo: 'Größe' }, { id: 5 }].map(codeOf)).toEqual(['4006381333931', 'A', ownCode(5), ownCode(5)])
    expect(fieldText('price', { copies: 1, product: { id: 1, name: 'Käse', unit: 'KGM', price: '10', taxCase: 'S7' } }, company)).toBe('10,70 € / kg')
  })
})

describe('Listenimport', () => {
  const list = (s: string) => new TextEncoder().encode(s)
  it('liest GTIN, Bestand, Inhalt, Pfand und Einkaufspreis und zählt den Bestand', () => {
    const app = newApp(), a = list('Artikel;EAN;VK brutto;MwSt;Inhalt;Pfand;Bestand;Mindestbestand;EK;Warengruppe\nCola;4006381333931;1,29;19;330 ml;0,25;24;12;0,55;Getränke\nTee;4,00638E+12;4,99;7;125 g;;;;;Tee\n'), p = previewCsv(app, 'product', a)
    expect(importCsv(app, 'product', a, p.mapping, true)).toEqual({ added: 2, updated: 0, skipped: 0 })
    const [cola, tea] = app.listProducts(); expect(cola).toMatchObject({ gtin: '4006381333931', gross: '1.29', content: { qty: '330', unit: 'MLT' }, deposit: '0.25', cost: '0.55', minStock: '12', stock: true, group: 'Getränke' })
    expect(tea.gtin).toBeUndefined(); expect(tea.stock).toBeUndefined(); expect(have(app, cola)).toBe('24')
    // Derselbe Artikel unter neuem Namen wird am Strichcode erkannt.
    const b = list('Artikel;EAN;Preis netto\nCola Zero;4006381333931;1,00\n'), q = previewCsv(app, 'product', b); expect(q.known).toBe(1); importCsv(app, 'product', b, q.mapping, true)
    expect(app.listProducts().find((x) => x.id === cola.id)).toMatchObject({ name: 'Cola Zero', price: '1' }); expect(app.product(cola.id)!.gross).toBeUndefined()
  })
  it('versteht Packungsinhalte', () => { expect(['250 g', '0,75 l', '1.5 L', '2 m²', '5 Stück', ''].map(parseContent)).toEqual([{ qty: '250', unit: 'GRM' }, { qty: '0.75', unit: 'LTR' }, { qty: '1.5', unit: 'LTR' }, { qty: '2', unit: 'MTK' }, undefined, undefined]) })
})

describe('Inventar', () => {
  it('schreibt Inventarliste, Tabelle und Zählliste', async () => {
    const app = newApp(), p = goods(app, { name: 'Darjeeling', articleNo: 'T-1' }); goods(app, { name: 'Ohne EK' }); bookStock(app, { kind: 'in', items: [{ productId: p.id, qty: '10', cost: '3.50' }] })
    const pdf = await text((await stockExport(app, null, 'pdf')).bytes); for (const s of ['Inventarliste', 'T-1', 'Darjeeling', '3,50 €', '35,00 €', 'Warenbestand']) expect(pdf).toContain(s)
    const count = await text((await stockExport(app, null, 'count')).bytes); expect(count).toContain('Gezählt von'); expect(count).not.toContain('35,00')
    expect(new TextDecoder().decode((await stockExport(app, null, 'csv')).bytes)).toMatch(/T-1.*Darjeeling.*10.*Stück.*3,50.*35,00/)
  })
  it('legt die Lagerbuchungen ins Archiv', () => {
    const app = newApp(), p = goods(app), read = (from: string, to: string) => unzip(archiveExport(app, from, to).zip)['lagerbuchungen.csv']
    bookStock(app, { kind: 'in', date: '2026-03-01', items: [{ productId: p.id, qty: '4', cost: '2' }], note: 'Lieferschein 7' })
    expect(new TextDecoder().decode(read('2026-01-01', '2026-12-31'))).toMatch(/2026-03-01;"Tee".*"in";4;.*"Lieferschein 7"/); expect(read('2025-01-01', '2025-12-31')).toBeUndefined()
  })
})

describe('Kartenauszahlung', () => {
  const line2 = (d: string, a: string, n: string, p: string) => `${d};${d};${n};${p};${a};EUR\n`
  const bank = (rows: string) => [{ name: 'k.csv', bytes: new TextEncoder().encode('Buchungstag;Valutadatum;Name;Verwendungszweck;Betrag;Währung\n' + rows) }], de = (iso: string) => iso.split('-').reverse().join('.')
  it('verknüpft die Kartenverkäufe mit der Auszahlung und bucht nur die Gebühr als Ausgabe', async () => {
    const app = newApp(), sale = (gross: string) => sell(app, { pay: 'card', lines: [{ name: 'Ware', gross, qty: '1' }] })
    await sale('60.00'); await sale('40.00')
    await importBank(app, bank(line2(de(today), '98,61', 'SumUp Payments', 'Auszahlung PID4711')))
    const row = bankState(app).rows[0]; expect(row.suggestion).toMatchObject({ level: 'likely', why: 'cards', create: { category: 'other', supplier: 'SumUp Payments' } }); expect(row.suggestion!.items).toHaveLength(2)
    acceptBank(app, [row.id]); expect(bankState(app)).toMatchObject({ open: 0 })
    const y = profit(app, Number(today.slice(0, 4))); expect([y.incomeTotal, y.expenseTotal]).toEqual(['100.00', '1.39'])
    releaseBank(app, row.id); expect(bankState(app).open).toBe(1); expect(profit(app, Number(today.slice(0, 4))).incomeTotal).toBe('100.00')
  })
  it('nimmt ohne Abzug den ganzen Tag als sicher und greift nicht nach anderen Verkäufen', async () => {
    const app = newApp(); await sell(app, { pay: 'card', lines: [{ name: 'Ware', gross: '25.50', qty: '1' }] }); await sell(app, { pay: 'card', lines: [{ name: 'Ware', gross: '4.50', qty: '1' }] })
    await importBank(app, bank(line2(de(today), '30,00', 'Nexi Germany', 'Kartenumsaetze') + line2(de(today), '500,00', 'Zettle by PayPal', 'Auszahlung')))
    const rows = bankState(app).rows; expect(rows.find((r) => r.amount === '30.00')!.suggestion).toMatchObject({ level: 'sure', why: 'cards' }); expect(rows.find((r) => r.amount === '500.00')!.suggestion?.why).not.toBe('cards')
    const id = rows.find((r) => r.amount === '500.00')!.id, pay = app.getDoc(app.listDocs({})[0].id).payments[0]
    expect(await code(() => assignBank(app, rows.find((r) => r.amount === '30.00')!.id, [{ docId: app.listDocs({})[0].id, paymentId: pay.id, amount: '600.00' }], { category: 'other', taxRate: '0' }))).toBe('bank_amount'); expect(id).toBeGreaterThan(0)
  })
})

describe('Schnellverkauf', () => {
  const shop = () => { const app = newApp(), tea = goods(app, { name: 'Tee', gross: '4.99', price: netOf('4.99', 'S7'), taxCase: 'S7' }), cola = goods(app, { name: 'Cola', gross: '1.29', price: netOf('1.29', 'S19'), deposit: '0.25' }); bookStock(app, { kind: 'in', items: [{ productId: tea.id, qty: '10' }, { productId: cola.id, qty: '10' }] }); return { app, tea, cola } }
  it('verkauft mit Karte: Beleg, Zahlung und Bestand in einem Schritt', async () => {
    const { app, tea, cola } = shop(), r = await sell(app, { pay: 'card', lines: [{ productId: tea.id, qty: '2' }, { productId: cola.id, qty: '3' }] })
    expect(r).toMatchObject({ gross: '14.60', paid: true, qr: null, kind: 'small', paper: 'a4' })
    const d = app.getDoc(r.id); expect(d).toMatchObject({ payStatus: 'paid', open: '0.00' }); expect(d.data.lines.map((l) => [l.name, l.qty, l.gross])).toEqual([['Tee', '2', '4.99'], ['Cola', '3', '1.29'], ['Pfand Cola', '3', '0.25']])
    expect([have(app, tea), have(app, cola)]).toEqual(['8', '7'])
    const t = await text(app.artifact(r.artifactId).bytes); for (const s of ['Preis brutto', '14,60 €', 'enthaltene USt.', 'Bezahlt mit Karte am']) expect(t).toContain(s)
    expect(bestSellers(app)).toEqual([tea.id, cola.id])
  })
  it('zeigt den GiroCode, bucht die Zahlung oder storniert', async () => {
    const { app, tea } = shop(), a = await sell(app, { pay: 'giro', lines: [{ productId: tea.id, qty: '1' }] })
    expect(a.paid).toBe(false); expect(a.qr!.size).toBeGreaterThan(20); expect(app.getDoc(a.id).payStatus).toBe('open')
    expect((await salePaid(app, a.id)).paid).toBe(true); expect(app.getDoc(a.id).payStatus).toBe('paid')
    expect(await code(() => saleCancel(app, a.id))).toBe('sale_paid')
    const b = await sell(app, { pay: 'giro', lines: [{ productId: tea.id, qty: '1' }] }); expect(have(app, tea)).toBe('8')
    await saleCancel(app, b.id); expect(have(app, tea)).toBe('9'); expect(app.getDoc(b.id).payStatus).toBe('cancelled')
  })
  it('druckt den Bon auf die Rolle und hält sich dabei an § 33 UStDV', async () => {
    const { app, tea, cola } = shop(); app.savePrefs({ receiptPaper: 58 })
    const r = await sell(app, { pay: 'card', discountPct: '10', lines: [{ productId: tea.id, qty: '1' }, { productId: cola.id, qty: '1' }, { name: 'Tüte', gross: '0.20', qty: '1' }] }), pdf = app.artifact(r.artifactId).bytes, d = await getDocument({ data: new Uint8Array(pdf), verbosity: 0 }).promise
    expect(Math.round((await d.getPage(1)).getViewport({ scale: 1 }).width / 2.8346)).toBe(58); expect(d.numPages).toBe(1)
    const t = await text(pdf); for (const s of [company.name, 'Berlin', 'DE123456788', r.number, 'Tee', 'Tüte', 'Rabatt 10 %', 'Pfand Cola', 'enthaltene USt. 7 %', 'enthaltene USt. 19 %']) expect(t).toContain(s)
    expect(r.gross).toBe('6.08')
  })
  it('verlangt über 250 Euro einen Kunden und wird dann zur vollen Rechnung', async () => {
    const { app, tea } = shop(), lines = [{ productId: tea.id, qty: '60' }]
    expect(await code(() => sell(app, { pay: 'card', lines }))).toBe('sale_customer')
    const c = app.saveContact({ ...partner, email: 'a@b.de' }), r = await sell(app, { pay: 'invoice', contactId: c.id, lines })
    expect(r).toMatchObject({ kind: 'invoice', gross: '299.40', paid: false }); expect(app.getDoc(r.id).dueDate).toBe(addDays(today, app.prefs().paymentDays))
    expect(app.getDoc(r.id).report?.verdict).toBe('valid')
  })
  it('lässt keinen Entwurf zurück, wenn der Verkauf nicht geht', async () => {
    const { app } = shop()
    expect(await code(() => sell(app, { pay: 'card', lines: [] }))).toBe('sale_empty')
    expect(await code(() => sell(app, { pay: 'card', lines: [{ qty: '1', gross: '2' }] }))).toBe('required')
    expect(await code(() => sell(app, { pay: 'card', lines: [{ name: 'x', qty: '1' }] }))).toBe('sale_total')
    expect(app.listDocs({})).toHaveLength(0)
  })
  it('nimmt Ware zurück, erstattet und weist den Tag aus', async () => {
    const { app, tea, cola } = shop(), r = await sell(app, { pay: 'card', lines: [{ productId: tea.id, qty: '3' }, { productId: cola.id, qty: '1' }] }), rows = app.getDoc(r.id).data.lines
    const back = await saleReturn(app, r.id, [{ line: rows[0].id, qty: '1' }], { restock: true, refund: true })
    expect(back).toMatchObject({ kind: 'credit_note', gross: '4.99' }); expect(have(app, tea)).toBe('8')
    expect(app.getDoc(r.id).payStatus).toBe('paid')
    await sell(app, { pay: 'giro', lines: [{ productId: tea.id, qty: '1' }] })
    expect(saleDay(app, today)).toMatchObject({ total: '16.51', card: '11.52', open: '4.99' }); expect(saleDay(app, today).sales).toHaveLength(3)
    expect(saleDay(app, addDays(today, -1)).sales).toHaveLength(0)
  })
  it('nimmt jeden Artikel höchstens so oft zurück, wie er verkauft wurde', async () => {
    const { app, tea, cola } = shop(), r = await sell(app, { pay: 'card', lines: [{ productId: tea.id, qty: '3' }, { productId: cola.id, qty: '1' }] }), left = () => saleLines(app, r.id).lines.map((l) => l.qty), id = saleLines(app, r.id).lines[0].id
    expect(left()).toEqual(['3', '1', '1'])
    await saleReturn(app, r.id, [{ line: id, qty: '1' }], { restock: true, refund: true }); expect(left()).toEqual(['2', '1', '1'])
    expect(await saleReturn(app, r.id, [{ line: id, qty: '3' }], { restock: false, refund: true })).toMatchObject({ gross: '9.98' }); expect(left()).toEqual(['0', '1', '1'])
    // Beschädigte Ware kommt nicht ins Lager zurück.
    expect(have(app, tea)).toBe('8')
    expect(await code(() => saleReturn(app, r.id, [{ line: id, qty: '1' }], { restock: true, refund: true }))).toBe('sale_empty')
    expect(saleDay(app, today).total).toBe('1.54')
  })
  it('rechnet als Kleinunternehmer ohne Steuer', () => {
    const { app, tea } = shop(); app.saveCompany({ ...company, smallBusiness: true })
    const d = saleDoc(app, { pay: 'card', lines: [{ productId: tea.id, qty: '1' }] }); expect(d.lines[0].taxCase).toBe('KU'); expect(computeTotals(d)).toMatchObject({ gross: '4.99', tax: '0.00' })
  })
})
