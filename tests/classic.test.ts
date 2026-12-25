import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { localToday } from '../src/core/calc.ts'
import type { AppError } from '../src/core/errors.ts'
import type { App } from '../src/service/app.ts'
import { deliver, shopBill, shopConnect, shopDraft, shopLinkFile, shopOff, shopRefund, shopRows, shopSet, shopState, shopSync, shopView } from '../src/service/shops.ts'
import { clean, gambioUrl, guessPay, guessRole, mend, readRough, shopUrl, signed, variants, type Habits, type Rough } from '../src/shops/classic.ts'
import { connectorFile } from '../src/shops/connectorfile.ts'
import type { ShopId } from '../src/shops/order.ts'
import { at, modifiedShop, oscShop, xtShop, type Shop } from './classic-data.ts'
import { edit, fakeConnector, type FakeConnector } from './fake-connector.ts'
import { fakeGambio, gambioOrder, type FakeGambio } from './fake-gambio.ts'
import { newApp } from './service-helpers.ts'

const day = (n: number) => at(n).slice(0, 10), code = (p: Promise<unknown>) => p.then(() => 'ok', (e: AppError) => e.code)
const start = () => { const app = newApp({}); app.savePrefs({ modules: ['shops', 'stock', 'bank', 'expenses'] }); return app }
const row = (app: App, number: string) => [...shopRows(app, 'todo'), ...shopRows(app, 'done')].find((r) => r.number === number)

describe('Lesen', () => {
  test('Status und Zahlungsarten', () => {
    const roles = { Offen: 'open', 'In Bearbeitung': 'open', Versendet: 'sent', Versandt: 'sent', 'Teilweise versendet': 'open', 'Noch nicht versendet': 'open', Versandbereit: 'open', 'Wartet auf Zahlung': 'open', 'Zahlung ausstehend': 'open', Bezahlt: 'paid', 'Zahlung eingegangen': 'paid', 'Zahlung erhalten': 'paid', unbezahlt: 'open', Storniert: 'cancelled', Abgebrochen: 'cancelled', 'Retoure erhalten': 'cancelled', 'nicht bestätigt': 'none', 'Zahlung fehlgeschlagen': 'none', Abgeschlossen: 'sent', 'Rechnung erstellt': 'open', Delivered: 'sent', 'Payment received': 'paid', Pending: 'open', Canceled: 'cancelled' }
    for (const [name, role] of Object.entries(roles)) expect(guessRole(name), name).toBe(role)
    for (const [id, name, later] of [['invoice', 'Rechnung', true], ['xt_invoice', 'xt_invoice', true], ['paypal_invoice', 'PayPal Rechnung', false], ['klarna', 'Klarna Rechnung', false], ['moneyorder', 'Vorkasse', false], ['cod', 'Nachnahme', false]] as const) expect(guessPay({ id, name }).later, name).toBe(later)
  })
  test('Text und Adressen', () => {
    expect(mend('MÃ¼ller StraÃŸe 5 â‚¬')).toBe('Müller Straße 5 €'); expect(mend('Müller Straße')).toBe('Müller Straße'); expect(mend('São Ãlvaro')).toBe('São Ãlvaro')
    expect(clean('<b>Summe</b>:')).toBe('Summe'); expect(clean('Lampe &quot;Nord&quot;')).toBe('Lampe "Nord"')
    expect([signed('ot_coupon', '5'), signed('ot_coupon', '-5'), signed('ot_payment', '2', '-2,00 EUR'), signed('ot_cod_fee', '3', '3,00 EUR')]).toEqual(['-5', '-5', '-2', '3'])
    expect(shopUrl('www.mein-shop.de')).toBe('https://www.mein-shop.de'); expect(shopUrl('http://mein-shop.de/laden/admin/start.php?x=1')).toBe('https://mein-shop.de/laden'); expect(shopUrl('https://mein-shop.de/index.php')).toBe('https://mein-shop.de'); expect(shopUrl('Mein Shop')).toBeUndefined(); expect(shopUrl('http://127.0.0.1:81/')).toBe('http://127.0.0.1:81')
    expect(variants('https://www.a.de/x')).toEqual(['https://www.a.de/x', 'https://a.de/x']); expect(variants('https://a.de')).toEqual(['https://a.de', 'https://www.a.de']); expect(variants('http://127.0.0.1:81')).toHaveLength(1)
    const token = (o: object) => `x.${Buffer.from(JSON.stringify(o)).toString('base64url')}.y`
    expect(gambioUrl(token({ iss: 'https://shop.test/laden/' }))).toBe('https://shop.test/laden'); expect(gambioUrl(token({ iss: 'admin' }))).toBeUndefined(); expect(gambioUrl('abc')).toBeUndefined()
  })
  const habits: Habits = { statuses: [{ id: '1', name: 'Offen', role: 'open' }, { id: '3', name: 'Versendet', role: 'sent' }], pays: [] }
  const rough = (x: Partial<Rough>): Rough => ({ ref: '1', at: at(5), status: '3', currency: 'EUR', pay: { id: 'paypal', name: 'PayPal' }, history: [], lines: [], extras: [], ...x })
  test('Lesart mit Steuer, ohne Steuer und steuerfrei', () => {
    const line = (s: { gross?: string; net?: string }, rate = '19') => ({ ref: 'a', name: 'Tasse', qty: '1', rate, sums: [s] })
    expect(readRough('gambio', rough({ lines: [line({ gross: '119' })], total: '119', tax: '19' }), habits)).toMatchObject({ gross: '119.00', lines: [{ gross: '119.00', rate: '19' }] })
    expect(readRough('gambio', rough({ lines: [line({ net: '100' })], extras: [{ ref: 'z', title: 'Versand', gross: '10', net: '10' }], total: '130.9', tax: '20.9' }), habits)).toMatchObject({ gross: '130.90', lines: [{ gross: '119.00' }, { gross: '11.90', rate: '19' }] })
    expect(readRough('gambio', rough({ lines: [line({ net: '100' })], total: '100' }), habits)).toMatchObject({ lines: [{ gross: '100.00', rate: '0' }] })
    // Was nicht aufgeht, wird nicht zurechtgebogen.
    const odd = readRough('gambio', rough({ lines: [line({ gross: '119' })], total: '125', tax: '19' }), habits)!
    expect(odd.gross).toBe('125.00'); expect(odd.lines).toMatchObject([{ gross: '119.00' }]); expect(readRough('gambio', rough({ lines: [line({ gross: '119' })] }), habits)).toMatchObject({ gross: '119.00', odd: 'tax' })
  })
  test('Rabatt verteilt sich auf die Artikel, Versand bekommt den Satz, mit dem die Steuer stimmt', () => {
    const lines = [{ ref: 'a', name: 'Buch', qty: '1', rate: '7', sums: [{ gross: '30' }] }, { ref: 'b', name: 'Lampe', qty: '1', rate: '19', sums: [{ gross: '60' }] }]
    const o = readRough('modified', rough({ lines, extras: [{ ref: 'z', title: 'Kupon', gross: '-9', net: '-9' }, { ref: 'y', title: 'DHL', gross: '5', net: '5' }], total: '86', tax: String(27 * 7 / 107 + 54 * 19 / 119 + 5 * 7 / 107) }), habits)!
    expect(o.lines).toMatchObject([{ gross: '27.00', off: '3.00' }, { gross: '54.00', off: '6.00' }, { name: 'Versand: DHL', gross: '5.00', rate: '7' }]); expect(o.odd).toBeUndefined()
  })
  test('Bezahlt und verschickt', () => {
    const lines = [{ ref: 'a', name: 'Tasse', qty: '1', rate: '19', sums: [{ gross: '12' }] }], base = { lines, total: '12' }, of = (x: Partial<Rough>, h = habits) => { const o = readRough('gambio', rough({ ...base, ...x }), h)!; return [o.sent, o.guessed, o.paid?.on, o.paid?.by] }
    expect(of({ history: [{ status: '3', at: at(3) }] })).toEqual([day(3), undefined, day(5), 'PayPal']); expect(of({ history: [{ status: '3', at: at(3) }], pay: { id: 'moneyorder', name: 'Vorkasse' } })).toEqual([day(3), undefined, day(3), 'Vorkasse'])
    expect(of({ history: [{ status: '3', at: at(3) }], pay: { id: 'invoice', name: 'Rechnung' } })).toEqual([day(3), undefined, undefined, undefined]); expect(of({ status: '1' })).toEqual([undefined, undefined, undefined, undefined]); expect(of({ changed: at(2) })).toEqual([day(2), true, day(5), 'PayPal'])
    expect(of({ status: '1', pay: { id: 'cash', name: 'Bar' } })).toEqual([undefined, undefined, day(5), 'Barzahlung']); expect(readRough('gambio', rough({ ...base, status: '9' }), { ...habits, statuses: [{ id: '9', name: 'x', role: 'none' }] })).toBeUndefined()
  })
})

describe('Verbindungsdatei', () => {
  const open: FakeConnector[] = []
  afterAll(async () => { await Promise.all(open.map((s) => s.stop())) })
  const join = async (shop: ShopId, data: Shop, app = start()) => {
    const s = await fakeConnector(data), f = await shopLinkFile(app, shop); open.push(s); s.file = { name: f.name, text: new TextDecoder().decode(f.bytes) }
    return { app, s, state: await shopConnect(app, { shop, address: s.url, id: '', secret: '', start: 'days60' }) }
  }
  test('Datei: Name und Schlüssel zufällig, der Schlüssel steht nirgends im Klartext', async () => {
    const app = start(), a = await shopLinkFile(app, 'modified'), b = await shopLinkFile(app, 'modified'), c = await shopLinkFile(app, 'oscommerce')
    expect(a).toEqual(b); expect(a.name).toMatch(/^neu-rechnung-[0-9a-f]{12}\.php$/); expect(c.name).not.toBe(a.name)
    const text = new TextDecoder().decode(a.bytes), key = (JSON.parse(await app.opt.secrets.decrypt(app.setting<string>('shop_modified_file')!)) as { key: string }).key
    expect(text).not.toContain(key); expect(text).not.toContain('@@'); expect(text).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|REPLACE INTO|cc_number|password_hash)\b/); expect(await code(shopLinkFile(app, 'gambio'))).toBe('not_found'); expect(() => connectorFile("x'")).toThrow()
  })
  test('Fehler sagen, was zu tun ist', async () => {
    const app = start(), s = await fakeConnector(modifiedShop()), connect = () => code(shopConnect(app, { shop: 'modified', address: s.url, id: '', secret: '', start: 'days60' })); open.push(s)
    expect(await connect()).toBe('shop_file_first')
    const f = await shopLinkFile(app, 'modified')
    expect(await connect()).toBe('shop_file_missing'); s.file = { name: f.name, text: connectorFile('a'.repeat(64)) }; expect(await connect()).toBe('shop_file_key'); s.file.text = new TextDecoder().decode(f.bytes)
    for (const [mode, e] of [['html', 'shop_file_missing'], ['blocked', 'shop_file_blocked'], ['down', 'shop_offline'], ['db', 'shop_file_db']] as const) { s.mode = mode; expect(await connect(), mode).toBe(e) }
    s.mode = 'ok'; expect(await code(shopConnect(app, { shop: 'modified', address: 'mein shop', id: '', secret: '', start: 'days60' }))).toBe('shop_url'); expect(await connect()).toBe('ok')
    expect(app.setting('shop_modified_file')).toBeUndefined(); expect((await shopLinkFile(app, 'modified')).name).toBe(f.name); shopOff(app, 'modified'); expect((await shopLinkFile(app, 'modified')).name).not.toBe(f.name)
  })
  test('osCommerce', async () => {
    const { app, s, state } = await join('oscommerce', oscShop())
    expect(state.links[0]).toMatchObject({ shop: 'oscommerce', address: s.url, missing: [], statuses: [{ id: '1', name: 'Offen', role: 'open' }, { id: '2', role: 'open' }, { id: '3', name: 'Versendet', role: 'sent' }, { id: '4', role: 'cancelled' }] })
    expect(await shopSync(app)).toEqual({ added: 4, billed: 0, errors: [] }); expect(await shopSync(app)).toMatchObject({ added: 0 })
    expect(row(app, '101')).toMatchObject({ state: 'ready', gross: '28.90', sent: day(8), paid: true, buyer: 'Mia Beispiel' }); expect(row(app, '102')).toMatchObject({ state: 'wait', gross: '36.90', paid: false, items: 2 }); expect(row(app, '103')).toMatchObject({ state: 'cancelled' })
    // Ausfuhr ohne Steuer. Ohne eigene USt-IdNr. fragt das Programm nach, sonst ist sie fertig.
    expect(row(app, '104')).toMatchObject({ land: 'US', gross: '25.08', guessed: true })
    const d = shopView(app, row(app, '101')!.id); expect(d).toMatchObject({ kind: 'invoice', serviceDate: day(8), paidBy: 'Nachnahme', partner: { name: 'Mia Beispiel', street: 'Musterweg 3', zip: '44787', city: 'Bochum', country: 'DE' } }); expect(d.lines.map((l) => [l.name, l.qty, l.gross, l.taxCase])).toEqual([['Tasse Blau', '2', '12.00', 'S19'], ['Versandkosten (DHL)', '1', '4.90', 'S19']])
    expect(shopView(app, row(app, '102')!.id).lines.map((l) => [l.name, l.gross, l.taxCase])).toEqual([['Backbuch', '20.00', 'S7'], ['Tasse (Farbe: Rot, Größe: L)', '12.00', 'S19'], ['Versandkosten', '4.90', 'S19']])
    const b = await shopBill(app, row(app, '101')!.id); expect(app.listDocs({}).find((x) => x.id === b.docId)).toMatchObject({ gross: '28.90', open: '0.00' }); expect(JSON.stringify(app.db.all('SELECT data FROM shop_orders'))).not.toContain('4111')
  })
  test('modified: Preise mit und ohne Steuer, Kupon, Gutschein, bar, geteilter Versand', async () => {
    const { app } = await join('modified', modifiedShop())
    expect(await shopSync(app)).toMatchObject({ added: 7, errors: [] })
    const lines = (n: string) => shopView(app, row(app, n)!.id).lines.map((l) => [l.name, l.gross, l.taxCase])
    expect(row(app, '201')).toMatchObject({ state: 'ready', gross: '60.87' }); expect(lines('201')).toEqual([['Lampe "Nord"', expect.any(String), 'S19'], ['Versandkosten', '5.90', 'S19']]); expect(shopView(app, row(app, '201')!.id).lines[0]).toMatchObject({ qty: '3', description: 'Rabatt von 5,00 € ist abgezogen' })
    expect(row(app, '202')).toMatchObject({ state: 'ready', gross: '606.90', paid: false, buyer: 'Bau Beispiel GmbH' }); expect(lines('202')[1]).toEqual(['Versand: Spedition', '11.90', 'S19'])
    expect(row(app, '203')).toMatchObject({ gross: '120.00', land: 'AT', paid: true }); expect(shopView(app, row(app, '203')!.id).lines.map((l) => l.taxCase)).toEqual(['IC', 'IC'])
    expect(row(app, '204')).toMatchObject({ state: 'check', why: 'tax' }); expect(row(app, '205')).toMatchObject({ gross: '40.00', state: 'ready', paid: true }); expect(shopView(app, row(app, '205')!.id).paidBy).toBe('Gutschein und Vorkasse'); expect(row(app, '206')).toMatchObject({ state: 'check', why: 'cash' })
    expect(row(app, '207')).toMatchObject({ state: 'ready' }); expect(lines('207')).toEqual([['Backbuch', '40.00', 'S7'], ['Schürze', '60.00', 'S19'], ['Versandkosten', '6.00', 'S19'], ['Versandkosten', '4.00', 'S7']]); expect(row(app, '208')).toBeUndefined()
    const all = shopRows(app, 'todo').filter((r) => r.state === 'ready'); for (const r of all) await shopBill(app, r.id)
    expect(app.listDocs({}).filter((d) => d.status === 'final').map((d) => d.gross).sort()).toEqual(['110.00', '40.00', '60.87', '606.90', ...(all.some((r) => r.number === '203') ? ['120.00'] : [])].sort())
  })
  test('xt:Commerce: Nettopreise, Rabatt je Zeile, Status aus der deutschen Bezeichnung', async () => {
    const { app, state } = await join('xtcommerce', xtShop())
    expect(state.links[0].statuses).toEqual([{ id: '16', name: 'Offen', role: 'open' }, { id: '33', name: 'Versandt', role: 'sent' }, { id: '34', name: 'Abgebrochen', role: 'cancelled' }]); expect(await shopSync(app)).toMatchObject({ added: 3, errors: [] })
    expect(row(app, '301')).toMatchObject({ state: 'ready', gross: '24.89', paid: true, sent: day(11) }); expect(shopView(app, row(app, '301')!.id).lines.map((l) => [l.name, l.gross])).toEqual([['Kerze', '19.99'], ['Versand: DHL', '4.90']])
    expect(row(app, '302')).toMatchObject({ state: 'ready', gross: '47.74', paid: false, buyer: 'Laden Probe OHG' }); expect(row(app, '303')).toMatchObject({ state: 'wait', gross: '44.88' }); expect(shopState(app).links[0].pays?.map((x) => [x.id, x.later])).toEqual([['xt_paypal', false], ['xt_invoice', true], ['xt_prepayment', false]])
  })
  test('Änderungen kommen nach: verschickt, bezahlt, kleiner geworden, storniert', async () => {
    const { app, s } = await join('modified', modifiedShop()); await shopSync(app)
    // Ein Modul trägt nur den Verlauf nach. Auch das fällt auf.
    s.shop.tables.orders_status_history.rows.push(['19', '202', '2', at(1, '08:00:00')]); s.asked.length = 0; const since = () => (app.setting<{ since: string }>('shop_modified'))!.since; await shopSync(app); expect(since()).toBe(at(1, '08:00:00'))
    // Bestellung 202 wurde auf Rechnung geliefert und später bezahlt.
    const b = await shopBill(app, row(app, '202')!.id), open = () => app.listDocs({}).find((d) => d.id === b.docId)!.open
    expect(open()).toBe('606.90'); s.asked.length = 0; await shopSync(app); expect(s.asked).toEqual(['hello', 'orders'])
    s.shop.tables.orders_status_history.rows.push(['20', '202', '5', at(1)]); edit(s.shop, 'orders', 'orders_id', '202', { orders_status: '5', last_modified: at(1) }); await shopSync(app); expect(open()).toBe('0.00')
    // Zwei Schalter gehen zurück, der Shop senkt den Betrag.
    edit(s.shop, 'orders_products', 'orders_products_id', '2', { final_price: '400.0000', products_quantity: '8' }); const t = s.shop.tables.orders_total; for (const r of t.rows) if (r[1] === '202') r[4] = r[5] === 'ot_tax' ? '77.9000' : r[5] === 'ot_total' ? '487.9000' : r[4]
    edit(s.shop, 'orders', 'orders_id', '202', { last_modified: at(0, '00:00:01') }); await shopSync(app)
    const r = row(app, '202')!; expect(r.refunds).toMatchObject([{ gross: '119.00', less: true }]); const x = await shopRefund(app, r.id, r.refunds[0].ref); expect(app.getDoc(x.docId).data.lines.map((l) => [l.name, l.qty])).toEqual([['Schalter', '2']]); expect(row(app, '202')!.refunds).toEqual([])
    edit(s.shop, 'orders', 'orders_id', '202', { orders_status: '4', last_modified: at(0, '00:00:02') }); await shopSync(app); expect(row(app, '202')!.state).toBe('billed')
  })
  test('Bedeutung der Status und Zahlungsarten lässt sich ändern', async () => {
    const data = modifiedShop(); for (const r of data.tables.orders_status.rows) if (r[2] === 'Versendet') r[2] = 'Beim Kunden'
    const { app } = await join('modified', data); expect(shopState(app).links[0].missing).toEqual(['sent']); await shopSync(app); expect(row(app, '201')!.state).toBe('wait')
    expect(shopSet(app, 'modified', { roles: { 3: 'sent' } }).links[0].missing).toEqual([]); await shopSync(app); expect(row(app, '201')).toMatchObject({ state: 'ready', paid: true }); expect(row(app, '202')!.paid).toBe(false)
    shopSet(app, 'modified', { later: { invoice: false } }); await shopSync(app); expect(row(app, '202')!.paid).toBe(true)
    // Beim Erneuern der Verbindung bleibt die Zuordnung.
    expect(shopState(app).links[0].statuses?.find((x) => x.id === '3')?.role).toBe('sent')
  })
  test('viele Bestellungen in mehreren Seiten, auch mit gleichem Zeitpunkt', async () => {
    const data = modifiedShop(), first = data.tables.orders.rows[0], line = data.tables.orders_products.rows[0], sum = data.tables.orders_total.rows.filter((r) => r[1] === '201')
    for (let i = 0; i < 120; i++) { const id = String(1000 + i); data.tables.orders.rows.push([id, ...first.slice(1)]); data.tables.orders_products.rows.push([`9${id}`, id, ...line.slice(2)]); data.tables.orders_total.rows.push(...sum.map((r, k) => [`9${id}${k}`, id, ...r.slice(2)])); data.tables.orders_status_history.rows.push([`9${id}`, id, '3', at(18)]) }
    const { app, s } = await join('modified', data); expect(await shopSync(app)).toMatchObject({ added: 127, errors: [] }); expect(s.asked.filter((x) => x === 'orders')).toHaveLength(3)
  })
})

describe('Gambio', () => {
  let g: FakeGambio
  beforeAll(async () => { g = await fakeGambio() })
  afterAll(() => g.stop())
  const connect = (app: App, token = g.token) => shopConnect(app, { shop: 'gambio', address: g.url, id: '', secret: token, start: 'days60' })
  test('verbinden, abholen, schreiben', async () => {
    const app = start(); Object.assign(g, { first: 1, orders: [gambioOrder(501, 6, 3, { sent: 4 }), gambioOrder(502, 5, 2), gambioOrder(503, 4, 0), gambioOrder(504, 3, 3, { net: true, sent: 2 }), gambioOrder(505, 90, 3, { sent: 80 })] })
    expect(await code(connect(app, 'falsch'))).toBe('shop_token'); expect((await connect(app)).links[0]).toMatchObject({ shop: 'gambio', address: g.url, missing: [] }); expect(JSON.stringify(app.db.all("SELECT value FROM settings WHERE key LIKE 'shop_gambio%'"))).not.toContain(g.token)
    expect(await shopSync(app)).toMatchObject({ added: 3, errors: [] }); expect(shopRows(app, 'todo').map((r) => [r.number, r.state, r.gross])).toEqual([['504', 'ready', '35.70'], ['502', 'wait', '28.90'], ['501', 'ready', '28.90']])
    const d = shopView(app, row(app, '501')!.id); expect(d).toMatchObject({ partner: { name: 'Lena Muster', street: 'Ringstraße 12a', zip: '28195', country: 'DE' }, paidBy: 'PayPal', serviceDate: day(4) }); expect(d.lines.map((l) => [l.name, l.qty, l.gross])).toEqual([['Tasse (Farbe: Blau)', '2', '12.00'], ['Versandkosten', '1', '4.90']]); expect((await shopBill(app, row(app, '501')!.id)).number).toBeTruthy()
  })
  test('holt nur, was neu ist oder sich geändert hat, egal wo die Seiten beginnen', async () => {
    for (const first of [0, 1]) {
      const app = start(); Object.assign(g, { first, orders: Array.from({ length: 70 }, (_, i) => gambioOrder(600 + i, 10, i % 2 ? 3 : 0, { sent: 9 })) }); await connect(app); expect(await shopSync(app)).toMatchObject({ added: 35, errors: [] })
      g.full.length = 0; await shopSync(app); expect(g.full).toEqual([]); g.orders[0] = gambioOrder(600, 10, 3, { sent: 1 }); expect(await shopSync(app)).toMatchObject({ added: 1 }); expect(g.full).toEqual(['600'])
    }
  })
  test('ältere offene Bestellungen bleiben im Blick', async () => {
    const app = start(); Object.assign(g, { first: 1, orders: [gambioOrder(701, 55, 2), gambioOrder(702, 54, 3, { sent: 53 }), gambioOrder(703, 1, 2)] }); await connect(app); await shopSync(app); expect(row(app, '701')).toBeUndefined(); expect(row(app, '703')!.state).toBe('wait')
  })
  test('Entwurf und Versand per E-Mail wie bei Shopify', async () => {
    const app = start(); Object.assign(g, { first: 1, orders: [gambioOrder(801, 6, 3, { sent: 4 })] }); await connect(app); await shopSync(app); const id = shopDraft(app, row(app, '801')!.id); await app.finalize(id); expect(row(app, '801')).toMatchObject({ state: 'billed', docId: id, delivery: null }); await deliver(app); expect(app.getDoc(id).data.date).toBe(localToday())
  })
})
