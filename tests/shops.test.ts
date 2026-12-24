import { SMTPServer } from 'smtp-server'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { addDays, localToday } from '../src/core/calc.ts'
import type { AppError } from '../src/core/errors.ts'
import type { App } from '../src/service/app.ts'
import { mailSettings, saveMailSettings } from '../src/service/mailer.ts'
import { ossReport } from '../src/service/oss.ts'
import { profit } from '../src/service/profit.ts'
import { deliver, shopBill, shopConnect, shopCount, shopDraft, shopFile, shopOff, shopProducts, shopRefund, shopRefundSkip, shopRows, shopSend, shopSent, shopSet, shopSettled, shopSkip, shopState, shopSync } from '../src/service/shops.ts'
import { onHand } from '../src/service/stock.ts'
import type { ShopRow } from '../src/service/types.ts'
import { amazonOrder, fakeAmazon, type FakeAmazon } from './fake-amazon.ts'
import { fakeShopify, shopOrder, type FakeShopify, type OrderSpec } from './fake-shopify.ts'
import { newApp } from './service-helpers.ts'

let sf: FakeShopify, az: FakeAmazon, port = 0
const mails: string[] = [], today = localToday(), day = (n: number) => addDays(today, -n), at = (n: number) => `${day(n)}T10:00:00Z`
const smtp = new SMTPServer({ authOptional: true, allowInsecureAuth: true, disabledCommands: ['STARTTLS'], onAuth(a, _s, cb) { cb(a.password === 'richtig' ? null : new Error('nein'), { user: 1 }) }, onData(s, _x, cb) { let m = ''; s.on('data', (b) => { m += b }); s.on('end', () => { mails.push(m); cb() }) } })
beforeAll(async () => { [sf, az] = await Promise.all([fakeShopify(), fakeAmazon(), new Promise<void>((ok) => { smtp.listen(0, '127.0.0.1', () => { port = (smtp.server.address() as { port: number }).port; ok() }) })]) })
afterAll(async () => { await Promise.all([sf.stop(), az.stop(), new Promise<void>((ok) => { smtp.close(() => ok()) })]) })
beforeEach(() => { Object.assign(sf, { orders: [], variants: [], hide: false, mode: 'ok', down: 0, scope: ['read_orders', 'read_products', 'read_customers'] }); Object.assign(az, { orders: [], refunds: [], invoices: [], vcs: false, slow: 0, busy: 0, page: 100, down: 0, roles: { orders: true, names: true, finance: true, upload: true } }); mails.length = 0 })

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: AppError) => e.code)
const start = () => { const app = newApp({ shops: { shopify: sf.url, amazon: az.url } }); app.savePrefs({ modules: ['shops', 'stock', 'bank', 'expenses'] }); return app }
const withMail = (app: App) => saveMailSettings(app, { ...mailSettings(app), fromAddress: 'laden@test.example', smtp: { host: '127.0.0.1', port, secure: false, user: '', hasPassword: false } })
const joinShopify = (app: App) => shopConnect(app, { shop: 'shopify', address: `https://admin.shopify.com/store/${sf.shop}`, id: sf.id, secret: sf.secret, start: 'days60' })
const joinAmazon = (app: App) => shopConnect(app, { shop: 'amazon', id: az.id, secret: az.secret, refresh: az.refresh, start: 'days60' })
const order = (n: number, o: Partial<OrderSpec> = {}) => shopOrder(n, { lines: [{ name: 'Tasse Blau', sku: 'TB-1', qty: 2, price: 12.5 }], ship: { price: 4.9 }, at: at(5), sent: at(4), ...o })
const only = (app: App): ShopRow => { const l = shopRows(app, 'todo'); expect(l).toHaveLength(1); return l[0] }
const doc = (app: App, id: number) => app.getDoc(id)

describe('Shopify', () => {
  test('verbinden, abholen, schreiben, senden', async () => {
    const app = start(); await withMail(app)
    sf.orders = [order(1001), order(1002, { sent: null }), order(1003, { test: true }), order(1004, { cancelled: at(4), refunds: [{ amount: 29.9, lines: { 0: 2 }, ship: true }], lines: [{ name: 'Tasse Blau', qty: 2, now: 0, price: 12.5 }], ship: { price: 4.9, now: 0 } })]
    expect((await joinShopify(app)).links).toMatchObject([{ shop: 'shopify', client: sf.id, auto: false, send: true, blind: false, missing: [] }]); expect(shopState(app).links[0].address).toMatch(/^[a-z0-9-]+\.myshopify\.com$/)
    expect(app.db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'shop_shopify'")!.value).not.toContain(sf.secret)
    expect(await shopSync(app)).toEqual({ added: 4, billed: 0, errors: [] }); expect(await shopSync(app)).toMatchObject({ added: 0 })
    expect(shopRows(app, 'todo').map((r) => [r.number, r.state])).toEqual([['#1002', 'wait'], ['#1001', 'ready']]); expect(shopRows(app, 'done').map((r) => [r.number, r.state, r.off])).toEqual([['#1004', 'cancelled', null], ['#1003', 'skipped', 'test']]); expect(app.state().shopOpen).toBe(1)
    const r = shopRows(app, 'todo')[1], b = await shopBill(app, r.id), d = doc(app, b.docId)
    expect(d).toMatchObject({ number: b.number, gross: '29.90', open: '0.00', payStatus: 'paid', partner: 'Erika Beispiel', payments: [{ date: day(5), amount: '29.90', note: 'Shopify Payments' }], data: { serviceDate: day(4), paidBy: 'Shopify Payments', orderRef: '#1001' } })
    expect(shopRows(app, 'done').at(-1)).toMatchObject({ number: '#1001', state: 'billed', buyer: 'Erika Beispiel', delivery: 'queued' })
    // Kundendaten stehen nach der Rechnung nur noch im Beleg.
    expect(app.db.get<{ data: string }>('SELECT data FROM shop_orders WHERE id = ?', r.id)!.data).not.toMatch(/Erika|Lindenallee|example/)
    await deliver(app); expect(mails).toHaveLength(1); expect(mails[0]).toContain('erika@beispiel.example'); expect(mails[0]).toContain('.pdf'); expect(shopRows(app, 'done').at(-1)!.delivery).toBe('done')
    expect(await code(shopBill(app, r.id))).toBe('shop_taken'); expect(await code(shopBill(app, shopRows(app, 'todo')[0].id))).toBe('shop_wait')
    // Später versandt
    sf.orders[1] = order(1002, { updated: new Date().toISOString() }); await shopSync(app); expect(only(app)).toMatchObject({ number: '#1002', state: 'ready' }); app.close()
  })
  test('Entwurf im Editor: ändern, löschen, festschreiben', async () => {
    const app = start(); sf.orders = [order(1, { paid: false })]; await joinShopify(app); await shopSync(app)
    const id = only(app).id, draft = shopDraft(app, id); expect(shopDraft(app, id)).toBe(draft); expect(only(app)).toMatchObject({ state: 'draft', docId: draft }); expect(await code(shopBill(app, id))).toBe('shop_taken')
    app.deleteDraft(draft); expect(only(app)).toMatchObject({ state: 'ready', docId: null })
    const again = shopDraft(app, id); await app.finalize(again); expect(shopRows(app, 'todo')).toEqual([]); expect(doc(app, again)).toMatchObject({ open: '29.90', data: { payment: 'transfer' } })
    // Der Kunde überweist an den Shop.
    sf.orders = [order(1, { updated: new Date().toISOString(), by: 'Überweisung' })]; await shopSync(app); await shopSync(app)
    expect(doc(app, again)).toMatchObject({ open: '0.00', payments: [{ amount: '29.90', note: 'Überweisung' }] }); app.close()
  })
  test('Erstattung nach der Rechnung wird zur Rechnungskorrektur', async () => {
    const app = start(); await withMail(app); const p = app.saveProduct({ name: 'Tasse Blau', articleNo: 'TB-1', unit: 'C62', price: '10.50', gross: '12.50', taxCase: 'S19', stock: true })
    sf.orders = [order(1)]; await joinShopify(app); await shopSync(app); const { docId } = await shopBill(app, only(app).id); expect(onHand(app).get(p.id)).toBe('-2')
    sf.orders = [order(1, { updated: new Date().toISOString(), lines: [{ name: 'Tasse Blau', sku: 'TB-1', qty: 2, now: 1, price: 12.5 }], refunds: [{ amount: 12.5, lines: { 0: 1 }, restock: true, at: at(1) }] })]; await shopSync(app)
    const r = only(app); expect(r).toMatchObject({ state: 'billed', refunds: [{ gross: '12.50', at: day(1), guess: false }] }); expect(shopCount(app)).toBe(1)
    const c = await shopRefund(app, r.id, r.refunds[0].ref); expect(c.mail).toBeNull(); expect(doc(app, c.docId)).toMatchObject({ kind: 'credit_note', gross: '12.50', data: { lines: [{ name: 'Tasse Blau', qty: '1' }] } })
    expect(doc(app, docId)).toMatchObject({ open: '0.00', refund: '0.00', payments: [{ amount: '29.90' }, { amount: '-12.50', date: day(1) }] }); expect(onHand(app).get(p.id)).toBe('-1'); expect(shopRows(app, 'todo')).toEqual([])
    expect(profit(app, Number(day(1).slice(0, 4))).profit).toBeDefined(); app.close()
  })
  test('Erstattung vor der Rechnung steckt schon in der Rechnung', async () => {
    const app = start(), back = (o: Partial<OrderSpec> = {}) => order(1, { lines: [{ name: 'Tasse Blau', qty: 2, now: 1, price: 12.5 }], refunds: [{ amount: 12.5, lines: { 0: 1 } }], ...o })
    sf.orders = [back()]; await joinShopify(app); await shopSync(app); const { docId } = await shopBill(app, only(app).id)
    expect(doc(app, docId).gross).toBe('17.40'); expect(shopRows(app, 'todo')).toEqual([]); sf.orders = [back({ updated: new Date().toISOString() })]; await shopSync(app); expect(shopRows(app, 'todo')).toEqual([])
    // Preisnachlass ohne Rückgabe: Die Rechnung nennt die Bestellung, die Korrektur den Nachlass.
    sf.orders = [order(2, { updated: new Date().toISOString(), refunds: [{ amount: 5, keep: true }] })]; await shopSync(app); const two = await shopBill(app, only(app).id); expect(doc(app, two.docId).gross).toBe('29.90')
    const r = only(app), c = await shopRefund(app, r.id, r.refunds[0].ref); expect(doc(app, c.docId)).toMatchObject({ gross: '5.00', data: { lines: [{ name: 'Preisnachlass' }] } })
    sf.orders = [order(3, { updated: new Date().toISOString(), refunds: [{ amount: 3, keep: true }] })]; await shopSync(app); await shopBill(app, only(app).id); const s = only(app); shopRefundSkip(app, s.id, s.refunds[0].ref); expect(shopRows(app, 'todo')).toEqual([]); app.close()
  })
  test('nach der Rechnung storniert, ohne Erstattung', async () => {
    const app = start(); sf.orders = [order(1, { paid: false })]; await joinShopify(app); await shopSync(app); const { docId } = await shopBill(app, only(app).id)
    sf.orders = [order(1, { paid: false, cancelled: at(1), updated: new Date().toISOString() })]; await shopSync(app); expect(only(app).state).toBe('late')
    await app.finalize(app.createFollowUp(docId, 'cancellation')); expect(shopRows(app, 'todo')).toEqual([]); const app2 = start(); sf.orders = [order(1, { paid: false })]; await joinShopify(app2); await shopSync(app2); await shopBill(app2, only(app2).id)
    sf.orders = [order(1, { paid: false, cancelled: at(1), updated: new Date().toISOString() })]; await shopSync(app2); shopSettled(app2, only(app2).id); expect(shopRows(app2, 'todo')).toEqual([]); app.close(); app2.close()
  })
  test('was geklärt werden muss, wartet auf den Menschen', async () => {
    const app = start(); sf.orders = [order(1, { cur: 'CHF' }), order(2, { by: 'Cash' }), order(3, { to: { countryCodeV2: 'FR', city: 'Lyon', zip: '69001' }, rate: 20 })]; await joinShopify(app); shopSet(app, 'shopify', { auto: true })
    expect(await shopSync(app)).toMatchObject({ added: 3, billed: 0 }); expect(shopRows(app, 'todo').map((r) => [r.number, r.why])).toEqual([['#3', 'oss'], ['#2', 'cash'], ['#1', 'currency']])
    const id = (n: string) => shopRows(app, 'todo').find((r) => r.number === n)!.id; expect(await code(shopBill(app, id('#2')))).toBe('shop_look'); expect(() => shopDraft(app, id('#1'))).toThrow('shop_currency')
    app.savePrefs({ oss: true }); expect(await shopSync(app)).toMatchObject({ billed: 1 }); expect(shopRows(app, 'todo')).toHaveLength(2)
    const q = Math.ceil(Number(day(4).slice(5, 7)) / 3), y = Number(day(4).slice(0, 4)); expect(ossReport(app, y, q)).toEqual([{ country: 'FR', rate: '20', net: '24.92', tax: '4.98', fixes: null }])
    shopSkip(app, [id('#1'), id('#2')], true); expect(shopRows(app, 'todo')).toEqual([]); shopSkip(app, [shopRows(app, 'done').find((r) => r.number === '#2')!.id], false); expect(only(app).number).toBe('#2')
    // Kundendaten ohne Rechnung verschwinden nach 30 Tagen, die Zeile bleibt.
    const gone = shopRows(app, 'done').find((r) => r.number === '#1')!.id, data = () => app.db.get<{ data: string }>('SELECT data FROM shop_orders WHERE id = ?', gone)!.data; expect(data()).toMatch(/Erika/); for (const [d, there] of [[29, true], [31, false]] as const) { app.db.run('UPDATE shop_orders SET updated_at = ? WHERE id = ?', new Date(Date.now() - d * 86_400_000).toISOString(), gone); await shopSync(app); expect(/Erika|Lindenallee|example/.test(data())).toBe(there) } app.close()
  })
  test('schreibt von selbst, aber nicht ohne Freigabe der Anschriften', async () => {
    const app = start(); sf.hide = true; sf.orders = [order(1), order(2, { lines: [{ name: 'Tisch', qty: 1, price: 400 }] })]; expect((await joinShopify(app)).links[0].blind).toBe(true); shopSet(app, 'shopify', { auto: true })
    expect(await shopSync(app)).toMatchObject({ added: 2, billed: 0 }); sf.hide = false
    // Mit der Freigabe kommen die fehlenden Angaben von selbst nach.
    expect(await shopSync(app)).toMatchObject({ added: 0, billed: 2 }); expect(shopState(app).links[0].blind).toBe(false)
    sf.orders.push(order(3, { updated: new Date().toISOString() })); expect(await shopSync(app)).toMatchObject({ added: 1, billed: 1 }); expect(shopState(app).links[0].blind).toBe(false)
    expect(app.listDocs({ status: 'final' }).map((d) => d.partner)).toEqual(['Erika Beispiel', 'Erika Beispiel', 'Erika Beispiel']); expect(new Set(app.listDocs().map((d) => d.number)).size).toBe(3); app.close()
  })
  test('Fehler stehen bei der Verbindung und verschwinden wieder', async () => {
    const app = start(); expect(await code(shopConnect(app, { shop: 'shopify', address: 'x', id: '', secret: '', start: 'today' }))).toBe('shop_fields'); await joinShopify(app)
    sf.mode = 'uninstalled'; expect((await shopSync(app)).errors).toEqual([{ shop: 'shopify', code: 'shop_install' }]); expect(shopState(app).links[0].error).toEqual({ code: 'shop_install' })
    sf.mode = 'ok'; await shopSync(app); expect(shopState(app).links[0]).toMatchObject({ error: null }); expect(shopState(app).links[0].lastOk).toBeTruthy()
    app.opt.secrets = { ...app.opt.secrets, decrypt: async () => { throw new Error('fremder Rechner') } }; expect((await shopSync(app)).errors[0].code).toBe('shop_reenter'); app.close()
  })
  test('trennen löscht offene Bestellungen, nicht die Rechnungen', async () => {
    const app = start(); sf.orders = [order(1), order(2)]; await joinShopify(app); await shopSync(app); const { docId } = await shopBill(app, shopRows(app, 'todo')[0].id)
    expect(shopOff(app, 'shopify').links).toEqual([]); expect(shopRows(app, 'todo')).toEqual([]); expect(shopRows(app, 'done')).toHaveLength(1); expect(doc(app, docId).status).toBe('final'); expect(app.db.all("SELECT 1 FROM settings WHERE key LIKE 'shop_%'")).toEqual([]); app.close()
  })
  test('Kleinunternehmer', async () => {
    const app = start(); app.saveCompany({ ...app.company(), smallBusiness: true }); sf.orders = [order(1, { rate: 0 }), order(2)]; await joinShopify(app); await shopSync(app)
    expect(shopRows(app, 'todo').map((r) => [r.number, r.state, r.why])).toEqual([['#2', 'check', 'ku_tax'], ['#1', 'ready', null]]); const { docId } = await shopBill(app, shopRows(app, 'todo')[1].id); expect(doc(app, docId).data.lines[0].taxCase).toBe('KU'); app.close()
  })
  test('Artikel übernehmen', async () => {
    const app = start(); app.saveProduct({ name: 'Tasse Rot', articleNo: 'TR-1', unit: 'C62', price: '5', taxCase: 'S19' }); await joinShopify(app)
    const v = (o: object) => ({ sku: null, barcode: null, price: '11.90', taxable: true, title: 'Default Title', inventoryQuantity: 4, product: { title: 'Tasse Blau', status: 'ACTIVE' }, ...o })
    sf.variants = [v({ sku: 'TB-1', barcode: '4006381333931' }), v({ sku: 'tr-1', product: { title: 'Rote Tasse', status: 'ACTIVE' } }), v({ title: 'Groß', product: { title: 'Teller', status: 'ACTIVE' }, inventoryQuantity: null })]
    expect(await shopProducts(app)).toEqual({ added: 2, known: 1 }); expect(await shopProducts(app)).toEqual({ added: 0, known: 3 })
    const p = app.listProducts().find((x) => x.articleNo === 'TB-1')!; expect(p).toMatchObject({ gross: '11.90', price: '10', gtin: '4006381333931', stock: true }); expect(onHand(app).get(p.id)).toBe('4'); app.close()
  })
})

describe('Amazon', () => {
  const lamp = { name: 'Tischlampe', sku: 'TL-1', qty: 2, price: 29.99 }, amz = (n: number, o: object = {}) => amazonOrder(n, { items: [lamp], at: at(6), updated: at(4), shipped: at(4), ...o })
  test('abholen, schreiben, in das Kundenkonto laden', async () => {
    const app = start(); az.slow = 1; az.orders = [amz(1), amz(2, { status: 'UNSHIPPED' }), amz(3, { programs: ['INVOICE_BY_AMAZON'] })]; expect((await joinAmazon(app)).links).toMatchObject([{ shop: 'amazon', send: true, missing: [] }])
    expect(await shopSync(app)).toEqual({ added: 3, billed: 0, errors: [] }); expect(shopRows(app, 'todo').map((r) => r.state)).toEqual(['wait', 'ready']); expect(shopRows(app, 'done')).toMatchObject([{ state: 'skipped', off: 'theirs' }])
    const { docId, number } = await shopBill(app, shopRows(app, 'todo')[1].id); await deliver(app); expect(az.invoices).toMatchObject([{ number, type: 'Invoice' }]); expect(Buffer.from(az.invoices[0].bytes)).toEqual(Buffer.from(app.artifact(doc(app, docId).artifacts[0].id).bytes))
    const row = () => shopRows(app, 'done').find((r) => r.state === 'billed')!; expect(row().delivery).toBe('sent'); await deliver(app); await deliver(app); expect(row().delivery).toBe('done'); expect(mails).toEqual([]); expect(doc(app, docId)).toMatchObject({ payStatus: 'paid', payments: [{ note: 'Amazon' }] }); app.close()
  })
  test('abgelehnt, weil Amazon selbst schreibt, und gebremst', async () => {
    const app = start(); az.vcs = true; az.orders = [amz(1), amz(2)]; await joinAmazon(app); await shopSync(app); const [b, a] = shopRows(app, 'todo'); await shopBill(app, a.id); await deliver(app); await deliver(app)
    expect(shopRows(app, 'todo').find((r) => r.id === a.id)).toMatchObject({ delivery: 'failed', deliveryError: { code: 'shop_vcs' } })
    // Wer es anders geklärt hat, hakt es ab. Danach lässt sich die Rechnung immer noch hochladen.
    shopSettled(app, a.id); expect(shopRows(app, 'todo').map((r) => r.id)).toEqual([b.id]); expect(shopRows(app, 'done')[0]).toMatchObject({ id: a.id, delivery: null })
    // Ist die Rechnung storniert, ist nichts mehr hochzuladen.
    await shopSend(app, a.id); await deliver(app); await deliver(app); expect(shopRows(app, 'todo')).toHaveLength(2); await app.finalize(app.createFollowUp(shopRows(app, 'done')[0].docId!, 'cancellation')); expect(shopRows(app, 'todo').map((r) => r.id)).toEqual([b.id]); expect(shopRows(app, 'done')[0]).toMatchObject({ id: a.id, voided: true, delivery: null }); expect(await code(shopSend(app, a.id))).toBe('shop_taken'); az.vcs = false
    await shopBill(app, b.id); az.busy = 1; await deliver(app); expect(shopRows(app, 'done')[0].delivery).toBe('queued'); await shopSync(app); expect(shopRows(app, 'done').find((r) => r.id === b.id)!.delivery).toMatch(/^(done|sent)$/); expect(az.invoices.map((x) => x.order)).not.toContain(a.number); app.close()
  })
  test('Erstattung: Betrag bestätigen', async () => {
    const app = start(); az.orders = [amz(1)]; await joinAmazon(app); await shopSync(app); const { docId } = await shopBill(app, only(app).id); az.refunds = [{ order: az.orders[0].orderId, id: 'R1', at: at(1), amount: 29.99, tax: 4.79, sku: 'TL-1', qty: 1 }]
    await shopSync(app); await shopSync(app); const r = only(app); expect(r.refunds).toEqual([{ ref: 'R1', at: day(1), gross: '29.99', guess: true, less: false, draft: null }]); expect(await code(shopRefund(app, r.id, 'R1'))).toBe('shop_guess')
    const c = await shopRefund(app, r.id, 'R1', '25.00'); expect(doc(app, c.docId)).toMatchObject({ gross: '25.00', data: { lines: [{ name: 'Tischlampe', qty: '1' }, { name: 'Einbehalt bei der Erstattung', gross: '-4.99' }] } }); expect(doc(app, docId).payments.map((p) => p.amount)).toEqual(['59.98', '-25.00']); app.close()
  })
  test('ohne Rolle für Finanzen, und weiter an der Stelle, an der Amazon bremst', async () => {
    const app = start(); az.roles.finance = false; az.page = 2; az.orders = [1, 2, 3, 4, 5].map((n) => amz(n)); expect((await joinAmazon(app)).links[0].missing).toEqual(['finance'])
    const real = app.opt.fetch!; let pages = 0; app.opt.fetch = async (u, i) => { if (String(u).includes('/orders/') && ++pages > 2) az.busy = 9; return real(u, i) }
    expect(await shopSync(app)).toMatchObject({ added: 4, errors: [{ code: 'shop_busy' }] }); az.busy = 0; app.opt.fetch = real; az.calls.length = 0
    expect(await shopSync(app)).toEqual({ added: 1, billed: 0, errors: [] }); expect(az.calls.filter((c) => c.includes('/orders/'))).toHaveLength(1); app.close()
  })
  test('Bericht statt Schnittstelle', async () => {
    const app = start(), head = 'order-id\torder-item-id\tpurchase-date\tbuyer-name\tsku\tproduct-name\tquantity-purchased\tcurrency\titem-price\titem-tax\tshipping-price\tshipping-tax\trecipient-name\tship-address-1\tship-city\tship-postal-code\tship-country\tsales-channel', row = (id: string) => `${id}\t1\t${at(6)}\tKarl Muster\tTL-1\tTischlampe\t2\tEUR\t59.98\t9.58\t0\t0\tKarl Muster\tBirkenweg 8\tLeipzig\t04109\tDE\tAmazon.de`, file = new TextEncoder().encode([head, row('303-1000001-2000001'), row('303-9-9')].join('\n'))
    expect(shopFile(app, file)).toEqual({ added: 2, known: 0, refunds: 0 }); expect(shopFile(app, file)).toEqual({ added: 0, known: 2, refunds: 0 }); expect(shopState(app)).toMatchObject({ links: [], any: true })
    // Der Bericht nennt keinen Versandtag. Der Nutzer kann ihn berichtigen, ein zweites Einlesen ändert daran nichts.
    const one = shopRows(app, 'todo')[0]; expect(one).toMatchObject({ guessed: true, sent: day(0) }); for (const x of ['', '2026-02-31x', day(7), day(-1)]) expect(await code((async () => shopSent(app, one.id, x))())).toBe('shop_day')
    shopSent(app, one.id, day(4)); shopFile(app, file); expect(shopRows(app, 'todo')[0]).toMatchObject({ id: one.id, guessed: false, sent: day(4) })
    const { docId } = await shopBill(app, one.id); expect(doc(app, docId)).toMatchObject({ partner: 'Karl Muster', gross: '59.98', data: { serviceDate: day(4) } }); expect(shopRows(app, 'done')[0].delivery).toBeNull()
    // Dieselbe Bestellung kommt später auch über die Schnittstelle.
    az.orders = [amz(1), amz(3, { status: 'UNSHIPPED' })]; await joinAmazon(app); expect(await shopSync(app)).toMatchObject({ added: 1 })
    // Was Amazon als unverschickt meldet, macht ein Bericht nicht zu verschickt.
    shopFile(app, new TextEncoder().encode([head, row(az.orders[1].orderId)].join('\n'))); expect(shopRows(app, 'todo').find((r) => r.number === az.orders[1].orderId)).toMatchObject({ state: 'wait', sent: null, guessed: null }); app.close()
  })
  test('Ware aus dem Lager von Amazon bewegt den eigenen Bestand nicht', async () => {
    const app = start(), p = app.saveProduct({ name: 'Tischlampe', articleNo: 'TL-1', unit: 'C62', price: '25.20', gross: '29.99', taxCase: 'S19', stock: true }); az.orders = [amz(1, { fba: true }), amz(2)]; await joinAmazon(app); await shopSync(app)
    for (const r of shopRows(app, 'todo')) await shopBill(app, r.id); expect(onHand(app).get(p.id)).toBe('-2'); app.close()
  })
})
describe('Berichte aus Seller Central', () => {
  const T = (l: Record<string, string>[]) => { const h = [...new Set(l.flatMap((x) => Object.keys(x)))]; return new TextEncoder().encode([h, ...l.map((x) => h.map((k) => x[k] ?? ''))].map((x) => x.join('\t')).join('\r\n')) }, dd = (n: number) => day(n).split('-').reverse().join('/')
  const lamp = (o: Record<string, string> = {}) => ({ 'order-id': '303-1-1', 'order-item-id': '11', 'order-date': dd(9), 'marketplace-id': 'A1PA6795UKMFR9', 'billing-name': 'Karl Muster', 'bill-address-1': 'Amtsweg 2', 'bill-city': 'Kiel', 'bill-postal-code': '24103', 'bill-country': 'DE', 'ship-country': 'DE', 'shipment-date': dd(8), 'ship-from-country': 'DE', sku: 'TL-1', 'product-name': 'Lampe', 'quantity-purchased': '2', currency: 'EUR', 'item-vat-incl-amount': '59.98', 'item-vat-amount': '9.58', 'item-vat-rate': '0.19', 'shipping-vat-incl-amount': '4.00', 'shipping-vat-rate': '0.19', 'transaction-type': 'SHIPMENT', 'transaction-id': 'X1', 'is-amazon-invoiced': 'FALSE', ...o })
  const bulb = lamp({ 'order-item-id': '12', 'product-name': 'Birne', sku: 'B', 'quantity-purchased': '1', 'item-vat-incl-amount': '10.00', 'item-vat-amount': '1.60', 'shipping-vat-incl-amount': '1.00', 'shipment-date': dd(2), 'transaction-id': 'X3' }), back = lamp({ 'transaction-type': 'REFUND', 'transaction-id': 'X2', 'shipment-date': dd(3), 'quantity-purchased': '1', 'item-vat-incl-amount': '-29.99', 'item-vat-amount': '-4.79', 'shipping-vat-incl-amount': '0' })
  test('ein Bericht nur mit der Erstattung lässt die Bestellung, wie sie war', async () => {
    const app = start(); shopFile(app, T([lamp()])); shopFile(app, T([back])); expect(only(app)).toMatchObject({ state: 'ready', gross: '63.98', sent: day(8) }); const { docId } = await shopBill(app, only(app).id)
    expect(only(app).refunds).toMatchObject([{ ref: 'X2', gross: '29.99' }]); await shopRefund(app, only(app).id, 'X2'); expect(shopRows(app, 'todo')).toEqual([]); expect(doc(app, docId).gross).toBe('63.98')
    // Umgekehrte Reihenfolge
    const two = start(); shopFile(two, T([back])); expect(shopRows(two, 'todo')).toEqual([]); shopFile(two, T([lamp()])); expect(only(two)).toMatchObject({ state: 'ready', gross: '63.98' }); app.close(); two.close()
  })
  test('eine Bestellung in zwei Berichten', async () => {
    const app = start(); shopFile(app, T([lamp()])); shopFile(app, T([bulb])); expect(only(app)).toMatchObject({ gross: '74.98', items: 2 })
    for (const f of [[lamp()], [bulb], [lamp(), bulb]]) { shopFile(app, T(f)); expect(only(app).gross).toBe('74.98') } expect(doc(app, (await shopBill(app, only(app).id)).docId).gross).toBe('74.98')
    // Kommt der zweite Teil erst nach der Rechnung, sagt das Programm Bescheid, aber nur einmal.
    const two = start(); shopFile(two, T([lamp()])); await shopBill(two, only(two).id); shopFile(two, T([lamp(), bulb])); expect(only(two)).toMatchObject({ state: 'late', more: '10.00' }); shopFile(two, T([bulb])); expect(only(two).more).toBe('10.00')
    shopSettled(two, only(two).id); expect(shopRows(two, 'todo')).toEqual([]); shopFile(two, T([bulb])); expect(shopRows(two, 'todo')).toEqual([]); app.close(); two.close()
  })
  test('überschreibt nicht, was Amazon über die Schnittstelle sagt', async () => {
    const app = start(), item = { name: 'Tischlampe', sku: 'TL-1', qty: 2, price: 29.99 }, o = (n: number, x = {}) => amazonOrder(n, { items: [item], at: at(6), updated: at(4), shipped: at(4), ...x }); az.roles.names = false
    az.orders = [o(1, { from: 'PL' }), o(2, { collected: true }), o(3, { status: 'CANCELLED' }), o(4, { items: [{ ...item, rate: 7 }] }), o(5, { items: [{ ...item, price: 150 }] })]; await joinAmazon(app); await shopSync(app)
    const seen = () => shopRows(app, 'todo').map((x) => [x.why ?? x.state, x.gross]); expect(seen()).toEqual([['address', '300.00'], ['ready', '59.98'], ['collected', '59.98'], ['from', '59.98']])
    shopFile(app, T(az.orders.map((x) => ({ 'order-id': x.orderId, 'order-item-id': '1', 'purchase-date': at(6), 'buyer-name': 'Karl Muster', sku: 'TL-1', 'product-name': 'Tischlampe', 'quantity-purchased': '2', currency: 'EUR', 'item-price': '59.98', 'recipient-name': 'Karl Muster', 'ship-address-1': 'Birkenweg 8', 'ship-city': 'Leipzig', 'ship-postal-code': '04109', 'ship-country': 'DE', 'sales-channel': 'Amazon.de' }))))
    expect(seen()).toEqual([['ready', '300.00'], ['ready', '59.98'], ['collected', '59.98'], ['from', '59.98']]); const seven = shopRows(app, 'todo')[1]; expect(doc(app, (await shopBill(app, seven.id)).docId).data).toMatchObject({ partner: { city: 'Leipzig' }, lines: [{ taxCase: 'S7' }] }); app.close()
  })
  test('zwei gleiche Erstattungen aus zwei Quellen', async () => {
    const app = start(); az.orders = [amazonOrder(1, { items: [{ name: 'Lampe', sku: 'TL-1', qty: 2, price: 29.99 }], at: at(9), updated: at(8), shipped: at(8) })]; const id = az.orders[0].orderId
    shopFile(app, T([lamp({ 'order-id': id }), { ...back, 'order-id': id }])); await shopBill(app, only(app).id); await shopRefund(app, only(app).id, 'X2'); expect(shopRows(app, 'todo')).toEqual([])
    az.refunds = [4, 1].map((n, i) => ({ order: id, id: `R${i + 1}`, at: at(n), amount: 29.99, tax: 4.79, sku: 'TL-1', qty: 1 })); await joinAmazon(app); await shopSync(app); await shopSync(app); expect(only(app).refunds.map((x) => x.ref)).toEqual(['R2']); app.close()
  })
})
describe('Was sich nach der Rechnung ändert', () => {
  const later = (n = 0) => new Date(Date.now() + n).toISOString(), less = [{ name: 'Tasse Blau', sku: 'TB-1', qty: 2, now: 1, price: 12.5 }]
  test('Rückgabe vor der Zahlung', async () => {
    const app = start(); sf.orders = [order(1, { paid: false })]; await joinShopify(app); await shopSync(app); const { docId } = await shopBill(app, only(app).id)
    sf.orders = [order(1, { paid: false, updated: later(), lines: less, refunds: [{ amount: 0, lines: { 0: 1 }, restock: true }] })]; await shopSync(app); await shopSync(app)
    const x = only(app).refunds; expect(x).toMatchObject([{ gross: '12.50', less: true, guess: false }]); const c = doc(app, (await shopRefund(app, only(app).id, x[0].ref)).docId); expect(c).toMatchObject({ gross: '12.50', data: { lines: [{ name: 'Tasse Blau', qty: '1' }] } }); expect(c.data.lines).toHaveLength(1)
    expect(doc(app, docId).open).toBe('17.40'); sf.orders = [order(1, { updated: later(1000), lines: less, got: 17.4, refunds: [{ amount: 0, lines: { 0: 1 } }] })]; await shopSync(app)
    expect(shopRows(app, 'todo')).toEqual([]); expect(doc(app, docId)).toMatchObject({ open: '0.00', payStatus: 'paid' }); app.close()
  })
  test('ein Artikel kommt dazu', async () => {
    const app = start(); sf.orders = [order(1)]; await joinShopify(app); await shopSync(app); await shopBill(app, only(app).id); const more = () => order(1, { updated: later(), lines: [{ name: 'Tasse Blau', sku: 'TB-1', qty: 2, price: 12.5 }, { name: 'Löffel', qty: 1, price: 6 }] })
    sf.orders = [more()]; await shopSync(app); expect(only(app)).toMatchObject({ state: 'late', more: '6.00' }); shopSettled(app, only(app).id); sf.orders = [more()]; await shopSync(app); expect(shopRows(app, 'todo')).toEqual([]); app.close()
  })
  test('eine berichtigte Rechnung bekommt die Zahlung', async () => {
    const app = start(); sf.orders = [order(1, { paid: false })]; await joinShopify(app); await shopSync(app); const { docId } = await shopBill(app, only(app).id), c = app.createFollowUp(docId, 'correction'); app.saveDraft({ ...app.getDoc(c).data, reason: 'Anschrift' }, c); await app.finalize(c)
    sf.orders = [order(1, { updated: later() })]; await shopSync(app); expect(doc(app, c)).toMatchObject({ open: '0.00', payStatus: 'paid' }); app.close()
  })
  test('storniert, während ein Entwurf offen ist', async () => {
    const app = start(); sf.orders = [order(1, { paid: false })]; await joinShopify(app); await shopSync(app); const draft = shopDraft(app, only(app).id); sf.orders = [order(1, { paid: false, cancelled: at(1), updated: later() })]; await shopSync(app)
    expect(only(app)).toMatchObject({ state: 'draft', off: 'gone' }); app.deleteDraft(draft); expect(shopRows(app, 'todo')).toEqual([]); await shopSync(app); expect(shopRows(app, 'done')).toMatchObject([{ state: 'cancelled' }]); app.close()
  })
  test('trennen, während ein Entwurf offen ist, führt nicht zu zwei Rechnungen', async () => {
    const app = start(); sf.orders = [order(1), order(2)]; await joinShopify(app); await shopSync(app); const draft = shopDraft(app, shopRows(app, 'todo').find((x) => x.number === '#1')!.id); shopOff(app, 'shopify'); expect(only(app)).toMatchObject({ number: '#1', state: 'draft', docId: draft })
    await joinShopify(app); expect(await shopSync(app)).toMatchObject({ added: 1 }); await app.finalize(draft); expect(only(app).number).toBe('#2'); app.close()
  })
  test('fremde Währung steht nur auf bezahlten Rechnungen, bar bezahlte Teile gehören in die Kasse', async () => {
    const app = start(), half = order(2), pay = (i: number, formattedGateway: string) => ({ id: `gid://shopify/OrderTransaction/${i}`, kind: 'SALE', status: 'SUCCESS', processedAt: at(5), formattedGateway }); half.transactions = [pay(1, 'Cash'), pay(2, 'Shopify Payments')]
    sf.orders = [order(1, { paid: false, shown: [28.1, 'CHF'] }), half]; await joinShopify(app); shopSet(app, 'shopify', { auto: true }); expect(await shopSync(app)).toMatchObject({ billed: 1 }); expect(app.getDoc(app.listDocs()[0].id).data.closing ?? '').not.toContain('CHF'); expect(only(app)).toMatchObject({ number: '#2', why: 'cash' }); app.close()
  })
})
test('falsches Mail-Passwort: ein Hinweis statt vieler, danach geht alles von selbst hinaus', async () => {
  const app = start(), mail = (pw: string) => saveMailSettings(app, { ...mailSettings(app), fromAddress: 'laden@test.example', smtp: { host: '127.0.0.1', port, secure: false, user: 'laden', hasPassword: true } }, { smtp: pw }); await mail('falsch')
  sf.orders = [order(1), order(2), order(3)]; await joinShopify(app); shopSet(app, 'shopify', { auto: true }); await shopSync(app); await shopSync(app); expect(mails).toHaveLength(0)
  expect(shopRows(app, 'todo')).toEqual([]); expect(shopRows(app, 'done').map((x) => x.delivery)).toEqual(['queued', 'queued', 'queued']); expect(shopState(app).links[0].hold).toMatchObject({ code: 'mail_auth' }); expect(app.state()).toMatchObject({ shopHold: 'shopify', shopFault: null })
  expect(await code(shopSend(app, shopRows(app, 'done')[0].id))).toBe('mail_auth'); await mail('richtig'); await deliver(app); expect(mails).toHaveLength(3); expect(shopState(app).links[0].hold).toBeNull(); expect(app.state().shopHold).toBeNull(); app.close()
})
test('ein nicht lesbares Ergebnis gilt nicht als angenommen', async () => {
  const app = start(); az.vcs = true; az.orders = [amazonOrder(1, { items: [{ name: 'Lampe', sku: 'TL-1', qty: 1, price: 29.99 }], at: at(6), updated: at(4), shipped: at(4) })]; await joinAmazon(app); await shopSync(app); await shopBill(app, only(app).id); await deliver(app)
  const real = app.opt.fetch ?? fetch; app.opt.fetch = async (u, i) => { if (/\/blob\/r/.test(String(u))) throw new Error('weg'); return real(u, i) }; await deliver(app); expect(shopRows(app, 'done')[0].delivery).toBe('sent'); app.opt.fetch = real; await deliver(app); expect(only(app)).toMatchObject({ delivery: 'failed', deliveryError: { code: 'shop_vcs' } }); app.close()
})
test('eine Korrektur aus dem OSS-Verfahren heraus nimmt den Umsatz aus der Meldung', async () => {
  const app = start(); app.savePrefs({ oss: true }); const base = app.newDraft('invoice'), partner = { name: 'Atelier SARL', street: 'Rue 1', zip: '69001', city: 'Lyon', country: 'FR', isPrivate: true }, id = await app.finalize(app.saveDraft({ ...base, date: '2026-10-05', serviceDate: '2026-10-05', prices: 'gross', eformat: 'pdf', partner, lines: [{ id: 'a', name: 'Vase', qty: '1', unit: 'C62', unitPrice: '100', gross: '120', taxCase: 'OSS:FR:20' }] }))
  expect(ossReport(app, 2026, 4)).toHaveLength(1); const c = app.createFollowUp(id, 'correction'), d = app.getDoc(c).data
  await app.finalize(app.saveDraft({ ...d, date: '2026-10-20', reason: 'USt-IdNr.', partner: { ...partner, isPrivate: undefined, vatId: 'FR83404833048' }, lines: [{ ...d.lines[0], unitPrice: '100', gross: '100', taxCase: 'IC' }] }, c)); expect(ossReport(app, 2026, 4)).toEqual([]); app.close()
})
test('Erstattung im Folgequartal berichtigt das frühere in der OSS-Meldung', async () => {
  const app = start(); app.savePrefs({ oss: true }); const base = app.newDraft('invoice'), id = await app.finalize(app.saveDraft({ ...base, date: '2026-09-20', serviceDate: '2026-09-20', prices: 'gross', eformat: 'pdf', partner: { name: 'Anna Huber', street: 'Ring 1', zip: '1010', city: 'Wien', country: 'AT', isPrivate: true }, lines: [{ id: 'a', name: 'Vase', qty: '2', unit: 'C62', unitPrice: '10', gross: '12', taxCase: 'OSS:AT:20' }] }))
  const cn = app.createFollowUp(id, 'credit_note'), d = app.getDoc(cn).data; await app.finalize(app.saveDraft({ ...d, date: '2026-10-05', reason: 'Rückgabe', lines: [{ ...d.lines[0], qty: '1' }] }, cn))
  expect(ossReport(app, 2026, 3)).toEqual([{ country: 'AT', rate: '20', net: '20.00', tax: '4.00', fixes: null }]); expect(ossReport(app, 2026, 4)).toEqual([{ country: 'AT', rate: '20', net: '-10.00', tax: '-2.00', fixes: '2026-Q3' }]); app.close()
})
