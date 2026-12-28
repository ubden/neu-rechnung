/** Onlineshops: Bestellungen abholen, daraus Rechnungen und Korrekturen schreiben und sie den Kunden zustellen. */
import { createHash, randomBytes } from 'node:crypto'
import { codeKey } from '../core/barcode.ts'
import { addDays, computeTotals, dec, localToday, m2 } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import { grossOf, netOf } from '../core/goods.ts'
import type { DocData } from '../core/types.ts'
import { Amazon, type AmazonAccess, type AmazonRefund } from '../shops/amazon.ts'
import { readAmazonFile } from '../shops/amazonfile.ts'
import { gambioUrl, guessPay, mergeStatuses, readRough, shopUrl, STATUS_ROLES, type Rough, type ShopPay, type ShopStatus } from '../shops/classic.ts'
import { cleanAll } from '../core/clean.ts'
import { Connector, type ConnectorAccess } from '../shops/connector.ts'
import { connectorFile } from '../shops/connectorfile.ts'
import { Gambio, type GambioAccess } from '../shops/gambio.ts'
import { byMail, FILE_SHOPS, isCash, judge, landOf, orderDoc, refundDoc, SHOPS, SHOP_NAMES, STATUS_SHOPS, sumOf, type Rules, type ShopId, type ShopLine, type ShopOrder, type ShopRefund, type Verdict } from '../shops/order.ts'
import { Shopify, shopHandle, type ShopifyAccess } from '../shops/shopify.ts'
import type { App } from './app.ts'
import { putPayment } from './entries.ts'
import { mailDraft, mailSettings, sendDocument } from './mailer.ts'
import { countRows } from './stock.ts'
import type { Product, ShopChange, ShopInput, ShopLink, ShopRow, ShopStart, ShopState, ShopSync } from './types.ts'

type Fault = { code: string; detail?: string }
const PASSING = new Set(['shop_offline', 'shop_busy', 'shop_reply', 'shop_file_db', 'unexpected'])
interface Config extends Omit<ShopLink, 'shop' | 'error' | 'hold' | 'lastOk'> { /** Bis hierhin sind Änderungen abgeholt */ since: string; /** Seite, bei der Amazon gebremst hat */ page?: string; refundsSince?: string; lastOk?: string; error?: Fault; /** Warum gerade keine Rechnung hinausgeht */ hold?: Fault }
interface Raw { id: number; shop: ShopId; ref: string; number: string; date: string; gross: string; state: 'open' | 'billed' | 'skipped' | 'cancelled'; data: string; doc_id: number | null; error: string | null; sent_state: ShopRow['delivery']; sent_ref: string | null; sent_error: string | null }
/** So liegt eine Bestellung in der Datenbank. */
type Held = ShopOrder & { /** Woher die Angaben stammen */ src?: 'api' | 'file'; /** Wert vor Erstattungen, soweit ihn Rechnung und Korrekturen abdecken */ worth?: string; /** Um so viel ist die Bestellung seit der Rechnung gewachsen */ more?: string }
interface RawRefund { order_id: number; ref: string; state: 'open' | 'done' | 'skipped'; data: string; doc_id: number | null }
type Stored = ShopRefund & { /** Woher die Angabe stammt */ src?: 'api' | 'file'; /** Nummer derselben Erstattung in der anderen Quelle */ also?: string; skus?: AmazonRefund['skus'] }

const now = () => new Date().toISOString(), config = (app: App, shop: ShopId) => app.setting<Config>(`shop_${shop}`)
const net = (app: App) => app.opt.fetch ?? ((u, i) => fetch(u, i))
const fault = (e: unknown): Fault => (e instanceof AppError ? { code: e.code, ...(typeof e.detail === 'string' ? { detail: e.detail } : {}) } : { code: 'unexpected', detail: (e as Error).message })
const note = (app: App, shop: ShopId, x: Partial<Config>) => { const c = config(app, shop); if (c) app.setSetting(`shop_${shop}`, { ...c, ...x } satisfies Config) }
async function access<T>(app: App, shop: ShopId): Promise<T> {
  const e = app.setting<string>(`shop_${shop}_key`)
  if (!e) throw new AppError('shop_off')
  // Nach einer Wiederherstellung auf einem anderen Rechner gilt der Schlüsselspeicher nicht mehr.
  try { return JSON.parse(await app.opt.secrets.decrypt(e)) as T } catch { throw new AppError('shop_reenter', SHOP_NAMES[shop]) }
}
const shopify = (app: App, a: ShopifyAccess) => new Shopify(a, net(app), app.opt.shops?.shopify)
const amazon = (app: App, a: AmazonAccess) => new Amazon(a, net(app), app.opt.shops?.amazon)
const mailReady = (app: App) => { const s = mailSettings(app); return !!s.smtp.host && !!s.fromAddress }
/** Geht die Rechnung nach dem Schreiben gleich hinaus? */
const sends = (app: App, shop: ShopId) => !!config(app, shop)?.send && (!byMail(shop) || mailReady(app))

export function shopState(app: App): ShopState {
  return {
    links: SHOPS.flatMap((shop) => { const c = config(app, shop); return c ? [{ shop, name: c.name, address: c.address, client: c.client, from: c.from, lastOk: c.lastOk ?? null, error: c.error ?? null, hold: c.hold ?? null, missing: c.statuses && !c.statuses.some((s) => s.role === 'sent') ? ['sent'] : c.missing, blind: c.blind, auto: c.auto, send: c.send, ...(c.statuses ? { statuses: c.statuses, pays: c.pays ?? [] } : {}) }] : [] }),
    any: !!app.db.get('SELECT 1 FROM shop_orders LIMIT 1'), mail: mailReady(app),
  }
}
const START: Record<ShopStart, (t: string) => string> = { today: (t) => t, month: (t) => `${t.slice(0, 8)}01`, days60: (t) => addDays(t, -59) }
/** Ab hier gelten Änderungen als neu. Shops auf eigenem Webspace rechnen in ihrer eigenen Zeit. */
const beginOf = (shop: ShopId, from: string) => (FILE_SHOPS.includes(shop) ? `${from} 00:00:00` : new Date(`${from}T00:00:00`).toISOString())
interface Login { key: ShopifyAccess | AmazonAccess | GambioAccess | ConnectorAccess; name: string; address?: string; client?: string; missing: string[]; blind: boolean; statuses?: { id: string; name: string }[] }
async function login(app: App, i: ShopInput): Promise<Login> {
  const id = i.id.trim(), secret = i.secret.trim(), refresh = i.refresh?.trim() ?? '', address = i.address?.trim() ?? ''
  if (i.shop === 'shopify') { if (!id || !secret) throw new AppError('shop_fields'); const key = { shop: shopHandle(address), id, secret }; return { key, ...(await shopify(app, key).connect()), address: `${key.shop}.myshopify.com`, client: id } }
  if (i.shop === 'amazon') { if (!id || !secret || !refresh) throw new AppError('shop_fields'); const key = { id, secret, refresh }, c = await amazon(app, key).connect(); return { key, name: 'Amazon', client: id, missing: c.refunds ? [] : ['finance'], blind: c.blind } }
  const file = FILE_SHOPS.includes(i.shop) ? await fileKey(app, i.shop) : null
  if (file === undefined || (!file && !secret)) throw new AppError(file === undefined ? 'shop_file_first' : 'shop_fields')
  const url = shopUrl(address) ?? (address ? undefined : gambioUrl(secret))
  if (!url) throw new AppError('shop_url')
  const c = await (file ? new Connector({ url, ...file }, net(app)) : new Gambio({ url, token: secret }, net(app))).connect(), name = c.url.replace(/^https?:\/\/(www\.)?/, '')
  return { key: file ? { url: c.url, ...file } : { url: c.url, token: secret }, name, address: c.url, missing: [], blind: false, statuses: c.statuses }
}
/** Schlüssel der Verbindungsdatei: der schon verbundene, sonst der zuletzt vorbereitete */
async function fileKey(app: App, shop: ShopId): Promise<{ file: string; key: string } | undefined> {
  for (const k of [`shop_${shop}_key`, `shop_${shop}_file`]) { const e = app.setting<string>(k); if (e) try { const x = JSON.parse(await app.opt.secrets.decrypt(e)) as ConnectorAccess; return { file: x.file, key: x.key } } catch { /* anderer Rechner, dann eine neue Datei */ } }
  return undefined
}
/** Erzeugt die Datei, die der Nutzer in seinen Shop lädt. Name und Schlüssel sind zufällig und bleiben gleich, bis die Verbindung getrennt wird. */
export async function shopLinkFile(app: App, shop: ShopId): Promise<{ name: string; bytes: Uint8Array }> {
  if (!FILE_SHOPS.includes(shop)) throw new AppError('not_found')
  let k = await fileKey(app, shop)
  if (!k) { k = { file: `neu-rechnung-${randomBytes(6).toString('hex')}.php`, key: randomBytes(32).toString('hex') }; app.setSetting(`shop_${shop}_file`, await app.opt.secrets.encrypt(JSON.stringify(k))) }
  return { name: k.file, bytes: new TextEncoder().encode(connectorFile(createHash('sha256').update(k.key).digest('hex'))) }
}
/** Prüft den Zugang, merkt ihn sich verschlüsselt und holt die ersten Bestellungen beim nächsten Abgleich. */
export async function shopConnect(app: App, i: ShopInput): Promise<ShopState> {
  const old = config(app, i.shop), x = await login(app, i), from = old?.from ?? START[i.start](localToday()), statuses = x.statuses && mergeStatuses(old?.statuses, x.statuses), sealed = await app.opt.secrets.encrypt(JSON.stringify(x.key))
  app.db.tx(() => {
    // Wer den Zugang nur erneuert, behält Stand und Einstellungen.
    app.setSetting(`shop_${i.shop}`, { auto: false, send: true, since: beginOf(i.shop, from), ...old, from, name: x.name, ...(x.address ? { address: x.address } : {}), ...(x.client ? { client: x.client } : {}), ...(statuses ? { statuses } : {}), missing: x.missing, blind: x.blind, error: undefined, hold: undefined } satisfies Config)
    app.setSetting(`shop_${i.shop}_key`, sealed); app.db.run('DELETE FROM settings WHERE key = ?', `shop_${i.shop}_file`); app.db.audit(old ? 'update' : 'create', 'shop', i.shop, { name: x.name, from })
  })
  return shopState(app)
}
export function shopSet(app: App, shop: ShopId, x: ShopChange): ShopState {
  const c = config(app, shop)
  if (!c) throw new AppError('shop_off')
  const { roles, later } = x
  app.db.tx(() => {
    note(app, shop, { ...(x.auto === undefined ? {} : { auto: x.auto }), ...(x.send === undefined ? {} : { send: x.send }) })
    // Bedeutet ein Status etwas anderes, werden alle Bestellungen noch einmal gelesen.
    if (c.statuses && (roles || later)) {
      note(app, shop, { statuses: c.statuses.map((s) => (roles?.[s.id] && STATUS_ROLES.includes(roles[s.id]) ? { ...s, role: roles[s.id] } : s)), pays: (c.pays ?? []).map((q) => (typeof later?.[q.id] === 'boolean' ? { ...q, later: later[q.id] } : q)), since: beginOf(shop, c.from) })
      app.db.run("UPDATE shop_orders SET data = json_remove(data, '$.mark') WHERE shop = ? AND state IN ('open','cancelled')", shop); passed.delete(app)
    }
    app.db.audit('update', 'shop', shop, x)
  })
  return shopState(app)
}
/** Trennt den Shop. Bestellungen ohne Rechnung verschwinden samt Kundendaten, Belege bleiben. Was als Entwurf offen ist, bleibt auch, sonst entstünde nach dem nächsten Verbinden eine zweite Rechnung. */
export function shopOff(app: App, shop: ShopId): ShopState {
  app.db.tx(() => {
    app.db.run('DELETE FROM settings WHERE key IN (?, ?, ?)', `shop_${shop}`, `shop_${shop}_key`, `shop_${shop}_file`); passed.delete(app)
    app.db.run("DELETE FROM shop_orders WHERE shop = ? AND state <> 'billed' AND doc_id IS NULL", shop); app.db.run("UPDATE shop_orders SET sent_state = NULL WHERE shop = ? AND sent_state IN ('queued','sent')", shop); app.db.audit('delete', 'shop', shop, {})
  })
  return shopState(app)
}

// ---- Bestellungen merken ----
/** Was nach der Rechnung noch gebraucht wird. Name, Anschrift und E-Mail stehen dann nur noch im Beleg. */
const lean = (o: Held): Held => { const { bill: _b, ship: _s, email: _e, vatId: _v, po: _p, ...x } = o; return { ...x, ship: { country: landOf(o) } } }
const stateOf = (o: ShopOrder): Raw['state'] => (o.cancelled || dec(o.gross).lte(0) ? 'cancelled' : o.billed || o.test ? 'skipped' : 'open')
const worthOf = (o: ShopOrder) => m2(o.refunds.filter((x) => x.in).reduce((s, x) => s.plus(x.gross), dec(o.gross)))
const items = (l: ShopLine[]) => l.filter((x) => x.kind === 'item')
/** Amazon verteilt eine Bestellung auf mehrere Berichte, wenn sie in Teilen verschickt wird. Der zweite Bericht ergänzt dann den ersten. */
function joinLines(a: ShopLine[], b: ShopLine[]): ShopLine[] {
  const has = (l: ShopLine[], ref: string) => items(l).some((x) => x.ref === ref)
  if (items(a).every((x) => has(b, x.ref))) return b
  if (items(b).every((x) => has(a, x.ref))) return a
  const extra = a.filter((x) => x.kind !== 'item').map((x) => ({ ...x }))
  if (!items(b).some((x) => has(a, x.ref))) for (const x of b.filter((y) => y.kind !== 'item')) { const was = extra.find((y) => y.ref === x.ref); if (was) was.gross = m2(dec(was.gross).plus(x.gross)); else extra.push(x) }
  return [...items(a), ...items(b).filter((x) => !has(a, x.ref)), ...extra]
}
/** Der neue Stand einer Bestellung, zu der es noch keine Rechnung gibt */
function renew(was: Held, o: ShopOrder, src: 'api' | 'file'): Held {
  const { refunds: _r, ...rest } = o, who = { bill: o.bill?.street || !was.bill?.street ? o.bill ?? was.bill : was.bill, ship: o.ship?.street || !was.ship?.street ? o.ship ?? was.ship : was.ship, email: o.email ?? was.email }
  // Eine Angabe ohne Anschrift löscht keine, die schon da ist.
  if (src === 'api') return { ...rest, ...who, refunds: [], src, worth: worthOf(o) }
  // Was die Schnittstelle sagt, gilt mehr als ein Bericht. Aus ihm kommen nur Name, Anschrift und Nummern, die noch fehlen.
  if (was.src === 'api') return { ...was, bill: was.bill?.street ? was.bill : who.bill, ship: was.ship?.street ? was.ship : who.ship, email: was.email ?? o.email, vatId: was.vatId ?? o.vatId, po: was.po ?? o.po }
  if (!o.lines.length) return { ...was, ...who, ...(o.cancelled ? { cancelled: true } : {}) }
  // Ein geschätzter Versandtag ersetzt keinen, der schon da ist, und kein Bericht einen, den der Nutzer eingetragen hat.
  const lines = joinLines(was.lines, o.lines), kept = !!was.sent && (o.guessed || !was.guessed)
  return { ...was, ...rest, ...who, lines, gross: m2(sumOf(lines)), refunds: [], src, cancelled: o.cancelled, ...(({ sent, guessed }) => ({ sent, guessed }))(kept ? was : o) }
}
/** Gilt für die Bestellung inzwischen eine berichtigte Rechnung, zählt die. */
function current(app: App, id: number): number {
  for (let n = 0, at = id; ; n++) { const x = n < 50 ? app.db.get<{ id: number }>("SELECT l.doc_id id FROM doc_links l JOIN documents d ON d.id = l.doc_id WHERE l.ref_id = ? AND l.kind = 'correction' AND d.status = 'final'", at) : undefined; if (!x) return at; at = x.id }
}
/** Fügt eine Bestellung ein oder bringt sie auf den neuen Stand. Nur in einer Transaktion aufrufen. */
function take(app: App, order: ShopOrder, src: 'api' | 'file'): boolean {
  const o = cleanAll(order)
  const old = app.db.get<Raw & Record<string, never>>('SELECT * FROM shop_orders WHERE shop = ? AND ref = ?', o.shop, o.ref), at = now(), { refunds } = o
  let id = old?.id
  if (!old) id = app.db.run('INSERT INTO shop_orders (shop, ref, number, date, gross, state, data, updated_at) VALUES (?,?,?,?,?,?,?,?)', o.shop, o.ref, o.number, o.date, o.gross, stateOf(o), JSON.stringify({ ...o, refunds: [], src, worth: worthOf(o) } satisfies Held), at)
  else {
    const was = JSON.parse(old.data) as Held
    if (old.state === 'billed') {
      const paid = o.paid && !was.paid ? o.paid : undefined, next: Held = { ...was, ...(paid ? { paid } : {}), ...(o.cancelled ? { cancelled: true } : {}), ...(o.mark ? { mark: o.mark } : {}) }
      if (src === 'api' && byMail(o.shop) && was.worth && !o.cancelled) {
        const worth = worthOf(o), diff = dec(worth).minus(was.worth)
        next.more = diff.gt(0) ? m2(diff) : undefined
        // Ist noch nichts bezahlt oder kennt der Shop keine Erstattungen, sagt nur der kleinere Betrag, dass etwas zurückging. Die Rechnung braucht trotzdem eine Korrektur.
        if (diff.lt(0) && ((!o.paid && !was.paid && !refunds.length) || STATUS_SHOPS.includes(o.shop))) {
          const lines = items(was.lines).flatMap((l) => { const d = dec(l.qty).minus(items(o.lines).find((x) => x.ref === l.ref)?.qty ?? '0'); return d.gt(0) ? [{ ref: l.ref, qty: d.toString() }] : [] })
          refund(app, old.id, { ref: `weniger-${was.worth}-${worth}`, at: localToday(), gross: m2(diff.neg()), lines, less: true, ...(lines.length ? { restock: true } : {}), src }); next.worth = worth; next.lines = o.lines
        }
      }
      const fresh = src === 'file' && was.src === 'file' ? items(o.lines).filter((l) => dec(l.gross).gt(0) && !was.lines.some((x) => x.ref === l.ref)) : []
      if (fresh.length) { next.more = m2(sumOf(fresh).plus(was.more ?? '0')); next.lines = [...was.lines, ...fresh] }
      const text = JSON.stringify(next)
      if (text !== old.data) {
        app.db.run('UPDATE shop_orders SET data = ?, updated_at = ? WHERE id = ?', text, at, old.id)
        // Der Kunde hat die offene Rechnung im Shop bezahlt. Wurde die Zahlung hier schon erfasst, bleibt es dabei.
        const live = paid && old.doc_id !== null ? current(app, old.doc_id) : undefined, doc = live === undefined ? undefined : app.listDocs({ status: 'final' }).find((d) => d.id === live)
        if (doc && dec(doc.open).gt(0)) putPayment(app, { docId: doc.id, date: paid!.on, amount: dec(doc.open).gt(o.gross) ? o.gross : doc.open, type: 'payment', note: paid!.by })
      }
    } else if (old.state !== 'skipped') {
      const next = renew(was, o, src), state = stateOf(next), open = old.doc_id !== null && state === 'cancelled'
      // Liegt schon ein Entwurf im Editor, bleibt die stornierte Bestellung sichtbar, bis er gelöscht ist.
      app.db.run('UPDATE shop_orders SET number = ?, date = ?, gross = ?, state = ?, data = ?, error = NULL, updated_at = ? WHERE id = ?', next.number, next.date, next.gross, open ? 'open' : state, JSON.stringify(open ? { ...next, cancelled: true } : next), at, old.id)
    } else if (o.mark) app.db.run("UPDATE shop_orders SET data = json_set(data, '$.mark', ?) WHERE id = ?", o.mark, old.id)
  }
  for (const r of refunds) refund(app, id!, { ...r, src }, old?.state !== 'billed')
  return !old
}
/** `early`: Es gibt noch keine Rechnung. Dann kann sich noch ändern, ob die Erstattung schon in den Beträgen steckt. */
function refund(app: App, id: number, r: Stored, early = false): void {
  const all = app.db.all<RawRefund & Record<string, never>>('SELECT * FROM shop_refunds WHERE order_id = ?', id)
  const list = all.map((x) => ({ x, y: JSON.parse(x.data) as Stored })), same = list.find(({ x }) => x.ref === r.ref), put = (ref: string, d: Stored) => app.db.run('UPDATE shop_refunds SET data = ? WHERE order_id = ? AND ref = ?', JSON.stringify(d), id, ref)
  if (same) { if (early && same.x.state === 'open') put(r.ref, { ...r, also: same.y.also }); return }
  if (list.some(({ y }) => y.also === r.ref)) return
  // Dieselbe Erstattung kann aus der Schnittstelle und aus einem Bericht kommen, dort aber unter anderer Nummer. Jede zählt nur für eine andere.
  const far = (y: Stored) => Math.abs(Date.parse(y.at) - Date.parse(r.at)), twin = list.filter(({ y }) => !y.also && (y.src ?? r.src) !== r.src && dec(y.gross).eq(r.gross) && far(y) <= 7 * 86_400_000).sort((a, b) => far(a.y) - far(b.y))[0]
  if (twin) { put(twin.x.ref, { ...twin.y, also: r.ref }); return }
  app.db.run("INSERT INTO shop_refunds (order_id, ref, state, data) VALUES (?,?,'open',?)", id, r.ref, JSON.stringify(r))
}

// ---- Abgleich ----
const running = new WeakMap<App, Promise<ShopSync>>()
/** Holt neue Bestellungen aller Shops. Läuft schon ein Abgleich, wartet der Aufruf auf dessen Ergebnis. */
export function shopSync(app: App): Promise<ShopSync> {
  const busy = running.get(app)
  if (busy) return busy
  const run = sync(app).finally(() => running.delete(app))
  running.set(app, run)
  return run
}
async function sync(app: App): Promise<ShopSync> {
  const out: ShopSync = { added: 0, billed: 0, errors: [] }
  for (const shop of SHOPS) {
    let c = config(app, shop)
    if (!c) continue
    try {
      // Hat der Anbieter Name und Anschrift inzwischen freigegeben, kommen die offenen Bestellungen noch einmal, auch wenn sich an ihnen nichts geändert hat.
      if (c.blind && !STATUS_SHOPS.includes(shop) && !(shop === 'shopify' ? await shopify(app, await access<ShopifyAccess>(app, shop)).connect() : await amazon(app, await access<AmazonAccess>(app, shop)).connect()).blind) {
        note(app, shop, { blind: false, page: undefined, since: new Date(`${c.from}T00:00:00`).toISOString() }); c = config(app, shop)
        if (!c) continue
      }
      await pull(app, shop, c, out)
      const n = config(app, shop)
      if (!n) continue
      // Werden Name und Anschrift erst jetzt freigegeben, fehlen sie noch in den schon geholten Bestellungen.
      if (c.blind && !n.blind) { note(app, shop, { since: new Date(`${n.from}T00:00:00`).toISOString() }); await pull(app, shop, config(app, shop)!, out) }
      note(app, shop, { lastOk: now(), error: undefined })
      if (n.auto && !n.blind) out.billed += await billReady(app, shop)
    } catch (e) { const x = fault(e); note(app, shop, { error: x }); out.errors.push({ shop, ...x }) }
  }
  await deliver(app)
  tidy(app)
  return out
}
/** Bestellungen bei Gambio, die noch keine sind, etwa abgebrochene Zahlungen. Ihr Stand wird nur gemerkt, solange das Programm läuft. */
const passed = new WeakMap<App, Map<string, string>>()
/** Shops, die nur über Status und Zahlungsart sagen, was mit einer Bestellung ist */
async function pullStatus(app: App, shop: ShopId, c: Config, sum: ShopSync): Promise<void> {
  const save = (list: Rough[], marks: string[], until?: string) => app.db.tx(() => {
    const now = config(app, shop)
    if (!now) throw new AppError('shop_off')
    const pays: ShopPay[] = [...(now.pays ?? [])], skip = passed.get(app) ?? new Map<string, string>()
    list.forEach((x, n) => {
      if (x.pay.id && !pays.some((q) => q.id === x.pay.id)) pays.push(guessPay(x.pay))
      const o = readRough(shop, x, { statuses: now.statuses ?? [], pays })
      if (!o) { if (marks[n]) skip.set(`${shop} ${x.ref}`, marks[n]); return }
      if (take(app, marks[n] ? { ...o, mark: marks[n] } : o, 'api')) sum.added++
    })
    passed.set(app, skip); note(app, shop, { pays, ...(until ? { since: until } : {}) })
  })
  const learn = (list: { id: string; name: string }[]) => { const now = config(app, shop); if (now) note(app, shop, { statuses: mergeStatuses(now.statuses, list) satisfies ShopStatus[] }) }
  if (shop !== 'gambio') { const k = new Connector(await access<ConnectorAccess>(app, shop), net(app)); learn(await k.statuses()); for await (const p of k.orders(c.since, `${c.from} 00:00:00`)) save(p.list, [], p.until); return }
  // Gambio sagt nicht, wann sich etwas geändert hat. Deshalb vergleicht das Programm die Liste der letzten Wochen, und länger zurück, solange etwas offen ist.
  const g = new Gambio(await access<GambioAccess>(app, shop), net(app)), open = app.db.get<{ d: string | null }>("SELECT min(date) d FROM shop_orders WHERE shop = ? AND state = 'open'", shop)?.d, back = addDays(localToday(), -45), start = [open && open < back ? open : back, c.from].sort().at(-1)!
  learn(await g.statuses())
  for await (const p of g.orders(start, (ref) => app.db.get<{ m: string | null }>("SELECT json_extract(data, '$.mark') m FROM shop_orders WHERE shop = ? AND ref = ?", shop, ref)?.m ?? passed.get(app)?.get(`${shop} ${ref}`))) save(p.list, p.marks)
}
async function pull(app: App, shop: ShopId, c: Config, sum: ShopSync): Promise<void> {
  if (STATUS_SHOPS.includes(shop)) return pullStatus(app, shop, c, sum)
  let blind: boolean | undefined
  const page = (p: { orders: ShopOrder[]; until?: string; page?: string; blind: boolean }) => app.db.tx(() => {
    if (!config(app, shop)) throw new AppError('shop_off')
    for (const o of p.orders) if (take(app, o, 'api')) sum.added++
    if (p.orders.length && (shop === 'shopify' || p.orders.some((o) => o.sent))) blind = p.blind
    note(app, shop, { ...(p.until ? { since: p.until } : {}), page: p.page, ...(blind === undefined ? {} : { blind }) })
  })
  const from = new Date(`${c.from}T00:00:00`).toISOString()
  if (shop === 'shopify') { for await (const p of shopify(app, await access<ShopifyAccess>(app, shop)).orders(c.since, from)) page(p); return }
  const a = amazon(app, await access<AmazonAccess>(app, shop))
  try { for await (const p of a.orders(c.since, from, c.page)) page(p) } catch (e) {
    // Eine gemerkte Seite gilt nicht ewig. Dann beginnt der Abgleich von vorn.
    if (!c.page || (e as AppError).code !== 'shop_reply') throw e
    note(app, shop, { page: undefined }); for await (const p of a.orders(c.since, from)) page(p)
  }
  const start = now(), list = await a.refunds(c.refundsSince ?? from).catch((e: AppError) => { if (e.code === 'shop_role') return null; throw e })
  app.db.tx(() => {
    for (const { order, ...r } of list ?? []) { const o = app.db.get<{ id: number }>("SELECT id FROM shop_orders WHERE shop = 'amazon' AND ref = ?", order); if (o) refund(app, o.id, { ...r, src: 'api' }) }
    // Erstattungen erscheinen bei Amazon bis zu zwei Tage später.
    note(app, shop, { missing: list ? [] : ['finance'], ...(list ? { refundsSince: new Date(Date.parse(start) - 4 * 86_400_000).toISOString() } : {}) })
  })
}
/** Kundendaten von Bestellungen, aus denen keine Rechnung wird, bleiben 30 Tage. Länger erlaubt es Amazon nicht. */
function tidy(app: App): void {
  // Der Entwurf zu einer stornierten Bestellung ist gelöscht.
  app.db.run("UPDATE shop_orders SET state = 'cancelled' WHERE state = 'open' AND doc_id IS NULL AND json_extract(data, '$.cancelled') = 1")
  const old = new Date(Date.now() - 30 * 86_400_000).toISOString()
  for (const r of app.db.all<{ id: number; data: string }>("SELECT id, data FROM shop_orders WHERE state IN ('skipped','cancelled') AND updated_at < ? AND (json_extract(data, '$.email') IS NOT NULL OR json_extract(data, '$.bill') IS NOT NULL OR json_extract(data, '$.ship.zip') IS NOT NULL)", old)) app.db.run('UPDATE shop_orders SET data = ? WHERE id = ?', JSON.stringify(lean(JSON.parse(r.data) as ShopOrder)), r.id)
}
/** Berichte aus Seller Central, für Verkäufer ohne eigenen API-Zugang */
export function shopFile(app: App, bytes: Uint8Array): { added: number; known: number; refunds: number } {
  if (bytes.length > 50 * 1024 * 1024) throw new AppError('file_too_big')
  const { orders } = readAmazonFile(bytes, localToday()), count = () => app.db.get<{ n: number }>('SELECT count(*) n FROM shop_refunds')!.n
  return app.db.tx(() => { const before = count(), added = orders.filter((o) => take(app, o, 'file')).length; app.db.audit('import', 'shop', 'amazon', { added, count: orders.length }); return { added, known: orders.length - added, refunds: count() - before } })
}

// ---- Liste ----
interface Ground { rules: Rules; find(l: ShopLine): Product | undefined }
function ground(app: App): Ground {
  const c = app.company(), list = app.listProducts(), low = (s: string) => s.trim().toLocaleLowerCase('de'), sku = new Map(list.filter((p) => p.articleNo).map((p) => [low(p.articleNo!), p])), gtin = new Map(list.filter((p) => p.gtin).map((p) => [codeKey(p.gtin), p]))
  const find = (l: ShopLine) => (l.sku ? sku.get(low(l.sku)) : undefined) ?? (l.gtin ? gtin.get(codeKey(l.gtin)) : undefined)
  return { find, rules: { small: c.smallBusiness, oss: app.prefs().oss, ownVat: !!c.vatId, caseOf: (l) => find(l)?.taxCase } }
}
const JOIN = `SELECT o.*, d.number doc_number, d.status doc_status, d.partner doc_partner, EXISTS (SELECT 1 FROM doc_links l WHERE l.ref_id = o.doc_id AND l.kind IN ('cancellation','correction','credit_note')) fixed, EXISTS (SELECT 1 FROM doc_links l WHERE l.ref_id = o.doc_id AND l.kind = 'cancellation') void FROM shop_orders o LEFT JOIN documents d ON d.id = o.doc_id`
type Joined = Raw & { doc_number: string | null; doc_status: string | null; doc_partner: string | null; fixed: number; void: number }
function rowOf(r: Joined, g: Ground, refunds: RawRefund[]): ShopRow {
  const o = JSON.parse(r.data) as Held, v: Verdict | undefined = r.state === 'open' ? judge(o, g.rules) : undefined, err = (s: string | null) => (s ? JSON.parse(s) as Fault : null), who = o.bill ?? o.ship
  const list = r.state === 'billed' ? refunds.filter((x) => x.state === 'open').map((x) => { const y = JSON.parse(x.data) as Stored; return { ref: x.ref, at: y.at, gross: y.gross, guess: !!y.guess, less: !!y.less, draft: x.doc_id } }) : []
  return {
    id: r.id, shop: r.shop, number: r.number, date: r.date, buyer: r.doc_partner ?? (who?.company || who?.name || ''), land: landOf(o), gross: r.gross, currency: o.currency, items: o.lines.filter((l) => l.kind === 'item').length, paid: !!o.paid, sent: o.sent ?? null, guessed: o.guessed ?? null,
    state: r.state === 'open' ? (r.doc_id !== null ? 'draft' : o.cancelled ? 'cancelled' : v!.state) : r.state === 'billed' && !r.void && (o.more || (o.cancelled && !r.fixed && !list.length)) ? 'late' : r.state, more: r.state === 'billed' && !o.cancelled ? o.more ?? null : null, why: v?.why ?? null, detail: v?.detail ?? null, error: err(r.error), off: o.test ? 'test' : o.billed ? 'theirs' : r.state === 'open' && o.cancelled ? 'gone' : null,
    docId: r.doc_id, docNumber: r.doc_number, voided: !!r.void, delivery: r.void && r.sent_state !== 'done' ? null : r.sent_state, deliveryError: err(r.sent_error), refunds: list,
  }
}
const TODO = "(o.state = 'open' OR o.state = 'billed' AND (o.sent_state = 'failed' OR EXISTS (SELECT 1 FROM shop_refunds f WHERE f.order_id = o.id AND f.state = 'open') OR json_extract(o.data, '$.cancelled') = 1 OR json_extract(o.data, '$.more') IS NOT NULL))"
function rows(app: App, where: string, ...p: (string | number)[]): ShopRow[] {
  const list = app.db.all<Joined>(`${JOIN} WHERE ${where}`, ...p), by = new Map<number, RawRefund[]>()
  if (!list.length) return []
  for (const x of app.db.all<RawRefund & Record<string, never>>("SELECT * FROM shop_refunds WHERE state = 'open'")) by.set(x.order_id, [...(by.get(x.order_id) ?? []), x])
  const g = ground(app)
  return list.map((r) => rowOf(r, g, by.get(r.id) ?? []))
}
const busyRow = (r: ShopRow) => !['billed', 'skipped', 'cancelled'].includes(r.state) || r.refunds.length > 0 || r.delivery === 'failed'
/** `todo`: alles, was noch zu tun ist oder auf den Versand wartet. `done`: die letzten erledigten. */
export function shopRows(app: App, view: 'todo' | 'done', q?: string | null): ShopRow[] {
  if (view === 'todo') return rows(app, `${TODO} ORDER BY o.date DESC, o.id DESC`).filter(busyRow)
  const s = q?.trim().toLocaleLowerCase('de')
  return rows(app, `o.state <> 'open' ORDER BY o.date DESC, o.id DESC LIMIT ?`, s ? 20_000 : 300).filter((r) => !s || `${r.number} ${r.buyer} ${r.docNumber ?? ''} ${r.gross.replace('.', ',')}`.toLocaleLowerCase('de').includes(s)).slice(0, 300)
}
/** Shop, dessen Zugang erneuert werden muss. Was von selbst vorbeigeht, zählt nicht. */
export const shopFault = (app: App): ShopId | null => SHOPS.find((s) => { const e = config(app, s)?.error; return !!e && !PASSING.has(e.code) }) ?? null
/** Shop, aus dem Rechnungen nicht hinausgehen, weil etwas an der Einrichtung fehlt */
export const shopHold = (app: App): ShopId | null => SHOPS.find((s) => { const e = config(app, s)?.hold; return !!e && !LATER.has(e.code) }) ?? null
export const shopCount = (app: App): number => rows(app, TODO).filter((r) => busyRow(r) && r.state !== 'wait').length

// ---- Rechnungen ----
function raw(app: App, id: number): Raw { const r = app.db.get<Raw & Record<string, never>>('SELECT * FROM shop_orders WHERE id = ?', id); if (!r) throw new AppError('not_found'); return r }
/** Legt den Entwurf an und verbindet ihn mit der Bestellung. Zu jeder Bestellung gibt es höchstens einen. */
function draftFor(app: App, r: Raw, o: ShopOrder, v: Verdict, g: Ground): number {
  const d = build(app, o, v, g)
  return app.db.tx(() => {
    if (app.db.get("SELECT 1 FROM shop_orders WHERE id = ? AND (state <> 'open' OR doc_id IS NOT NULL)", r.id)) throw new AppError('shop_taken')
    const id = app.saveDraft(d)
    app.db.run('UPDATE shop_orders SET doc_id = ?, error = NULL WHERE id = ?', id, r.id)
    return id
  })
}
function build(app: App, o: ShopOrder, v: Verdict, g: Ground): DocData {
  if (o.currency !== 'EUR') throw new AppError('shop_currency', o.currency)
  if (isCash(o)) throw new AppError('shop_cash')
  const base = app.newDraft('invoice'), today = localToday()
  return orderDoc(o, v.cases, base, { today, due: base.dueDate ?? addDays(today, app.prefs().paymentDays), small: app.templateFor('small'), product: (l) => { const p = g.find(l); return p ? { id: p.id, unit: p.unit } : undefined } })
}
/** So würde die Rechnung aussehen. Gespeichert wird nichts. */
export function shopView(app: App, id: number): DocData {
  const r = raw(app, id), o = JSON.parse(r.data) as ShopOrder, g = ground(app)
  if (r.state !== 'open') throw new AppError('shop_taken')
  return build(app, o, judge(o, g.rules), g)
}
/** Schreibt die Rechnung zu einer Bestellung fest. `early` erlaubt es auch vor dem Versand. */
export async function shopBill(app: App, id: number, early = false): Promise<{ docId: number; number: string }> {
  const r = raw(app, id), o = JSON.parse(r.data) as ShopOrder, g = ground(app), v = judge(o, g.rules)
  if (r.state !== 'open' || r.doc_id !== null || o.cancelled) throw new AppError('shop_taken')
  if (v.why) throw new AppError('shop_look')
  if (v.state === 'wait' && !early) throw new AppError('shop_wait')
  const draft = draftFor(app, r, o, v, g)
  // Vorgemerkt wird vor dem Festschreiben, damit nach einem Absturz keine Rechnung liegen bleibt.
  if (byMail(r.shop) && sends(app, r.shop) && o.email) app.db.run("UPDATE shop_orders SET sent_state = 'queued' WHERE id = ?", id)
  try { await app.finalize(draft) } catch (e) { app.deleteDraft(draft); app.db.run('UPDATE shop_orders SET sent_state = NULL, error = ? WHERE id = ?', JSON.stringify(e instanceof AppError && Array.isArray(e.detail) ? { code: e.code } : fault(e)), id); throw e }
  return { docId: draft, number: app.source(draft).number }
}
/** Öffnet die Bestellung als Entwurf, etwa wenn etwas zu klären ist. */
export function shopDraft(app: App, id: number): number {
  const r = raw(app, id), o = JSON.parse(r.data) as ShopOrder, g = ground(app)
  if (r.doc_id !== null) return r.doc_id
  if (r.state !== 'open' || o.cancelled) throw new AppError('shop_taken')
  return draftFor(app, r, o, judge(o, g.rules), g)
}
async function billReady(app: App, shop: ShopId): Promise<number> {
  let n = 0
  for (const r of rows(app, "o.state = 'open' AND o.doc_id IS NULL AND o.error IS NULL AND o.shop = ? ORDER BY o.date, o.id", shop)) if (r.state === 'ready' && !r.guessed) { try { await shopBill(app, r.id); n++ } catch (e) { if (!(e instanceof AppError)) throw e } }
  return n
}
/** Trägt den Versandtag ein, wenn der Bericht keinen nennt. Er steht als Lieferdatum auf der Rechnung. */
export function shopSent(app: App, id: number, day: string): void {
  const r = raw(app, id), o = JSON.parse(r.data) as ShopOrder
  if (r.state !== 'open' || r.doc_id !== null || !o.sent) throw new AppError('shop_taken')
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || Number.isNaN(Date.parse(day)) || day < o.date || day > localToday()) throw new AppError('shop_day')
  app.db.run('UPDATE shop_orders SET data = ?, updated_at = ? WHERE id = ?', JSON.stringify({ ...o, sent: day, guessed: false } satisfies ShopOrder), now(), id)
}
/** Diese Bestellungen brauchen hier keine Rechnung, oder doch wieder. */
export function shopSkip(app: App, ids: number[], on: boolean): void {
  app.db.tx(() => { for (const id of ids) { const r = raw(app, id); if (r.doc_id !== null || r.state !== (on ? 'open' : 'skipped')) continue; app.db.run('UPDATE shop_orders SET state = ?, error = NULL, updated_at = ? WHERE id = ?', on ? 'skipped' : 'open', now(), id); app.db.audit(on ? 'skip' : 'unskip', 'shop_order', id, { number: r.number }) } })
}
/**
 * Läuft beim Festschreiben jedes Belegs in derselben Transaktion. Gehört er zu einer Bestellung, ist sie damit erledigt, und die Zahlung im Shop gilt als Zahlung der Rechnung.
 * So ist es gleich, ob die Rechnung hier oder im Editor entstand.
 */
export function shopDone(app: App, id: number, d: DocData): void {
  const r = app.db.get<Raw & Record<string, never>>('SELECT * FROM shop_orders WHERE doc_id = ?', id), gross = dec(computeTotals(d).gross), today = localToday()
  if (r) {
    const o = JSON.parse(r.data) as ShopOrder
    app.db.run("UPDATE shop_orders SET state = 'billed', error = NULL, data = ?, sent_state = ?, updated_at = ? WHERE id = ?", JSON.stringify(lean(o)), byMail(r.shop) ? r.sent_state : sends(app, 'amazon') ? 'queued' : null, now(), r.id)
    if (o.paid && gross.gt(0)) putPayment(app, { docId: id, date: o.paid.on > today ? today : o.paid.on, amount: m2(gross.gt(o.gross) ? dec(o.gross) : gross), type: 'payment', note: o.paid.by })
    // Was der Shop vor der Rechnung erstattet hat, steckt schon in den Beträgen, sofern sie so übernommen wurden.
    if (gross.eq(o.gross)) app.db.run("UPDATE shop_refunds SET state = 'done' WHERE order_id = ? AND state = 'open' AND json_extract(data, '$.in') = 1", r.id)
    return
  }
  const back = app.db.get<RawRefund & { invoice: number | null }>('SELECT f.*, o.doc_id invoice FROM shop_refunds f JOIN shop_orders o ON o.id = f.order_id WHERE f.doc_id = ?', id)
  if (!back) return
  app.db.run("UPDATE shop_refunds SET state = 'done' WHERE order_id = ? AND ref = ?", back.order_id, back.ref)
  const x = JSON.parse(back.data) as Stored, over = back.invoice === null ? dec(0) : dec(app.listDocs({ status: 'final' }).find((k) => k.id === back.invoice)?.refund), amount = over.gt(x.gross) ? dec(x.gross) : over
  if (amount.gt(0)) putPayment(app, { docId: back.invoice!, date: x.at > today ? today : x.at, amount: m2(amount.neg()), type: 'payment', note: 'Erstattung im Shop' })
}

// ---- Erstattungen ----
/** Bereitet die Rechnungskorrektur zu einer Erstattung vor. */
export function shopRefundDraft(app: App, id: number, ref: string, gross?: string | null): number {
  const r = raw(app, id), f = app.db.get<RawRefund & Record<string, never>>('SELECT * FROM shop_refunds WHERE order_id = ? AND ref = ?', id, ref)
  if (!f || r.state !== 'billed' || r.doc_id === null) throw new AppError('not_found')
  if (f.state !== 'open') throw new AppError('shop_taken')
  if (f.doc_id !== null) return f.doc_id
  const x = { ...(JSON.parse(f.data) as Stored), ...(gross ? { gross: m2(dec(gross)) } : {}) }, src = app.source(r.doc_id)
  if (dec(x.gross).lte(0)) throw new AppError('amount_zero')
  if (x.guess && !gross) throw new AppError('shop_guess')
  // Amazon nennt bei Erstattungen nur die Artikelnummer.
  if (!x.lines.length && x.skus) for (const s of x.skus) { const l = src.data.lines.find((k) => k.articleNo === s.sku); if (l) x.lines.push({ ref: l.id, qty: s.qty }) }
  const draft = app.createFollowUp(r.doc_id, 'credit_note')
  try { app.saveDraft(refundDoc(app.getDoc(draft).data, src.data, x, r.number), draft); app.db.run('UPDATE shop_refunds SET doc_id = ?, data = ? WHERE order_id = ? AND ref = ?', draft, JSON.stringify(x), id, ref) } catch (e) { app.deleteDraft(draft); throw e }
  return draft
}
/** Schreibt die Rechnungskorrektur und schickt sie, außer bei Amazon, gleich an den Kunden. Klappt nur der Versand nicht, bleibt der Beleg bestehen. */
export async function shopRefund(app: App, id: number, ref: string, gross?: string | null): Promise<{ docId: number; number: string; mail: Fault | null }> {
  const draft = shopRefundDraft(app, id, ref, gross)
  try { await app.finalize(draft) } catch (e) { if (app.db.get("SELECT 1 FROM documents WHERE id = ? AND status = 'draft'", draft)) app.deleteDraft(draft); throw e }
  const { shop } = raw(app, id), mail = byMail(shop) && sends(app, shop) ? await mailDoc(app, draft).then(() => null, fault) : null
  return { docId: draft, number: app.source(draft).number, mail }
}
export function shopRefundSkip(app: App, id: number, ref: string): void {
  app.db.tx(() => { app.db.run("UPDATE shop_refunds SET state = 'skipped' WHERE order_id = ? AND ref = ? AND state = 'open' AND doc_id IS NULL", id, ref); app.db.audit('skip', 'shop_refund', id, { ref }) })
}
/** Was sich nach der Rechnung an der Bestellung geändert hat, ist geklärt. */
export function shopSettled(app: App, id: number): void { const r = raw(app, id), { cancelled: _c, more, ...o } = JSON.parse(r.data) as Held; if (more && o.worth) o.worth = m2(dec(o.worth).plus(more)); if (r.state === 'billed') app.db.run("UPDATE shop_orders SET data = ?, sent_state = CASE sent_state WHEN 'failed' THEN NULL ELSE sent_state END WHERE id = ?", JSON.stringify(o), id) }

// ---- Zustellen ----
async function mailDoc(app: App, docId: number): Promise<void> { const m = mailDraft(app, { docId }); if (m.to) await sendDocument(app, { docId, to: m.to, cc: m.cc, bcc: m.bcc, subject: m.subject, body: m.body }) }
/** Diese Fehler gehen oft von selbst vorbei. */
const LATER = new Set(['shop_offline', 'shop_busy', 'mail_connect'])
/** Diese betreffen alle Belege, bis jemand die Einrichtung ändert. In beiden Fällen bleibt alles in der Schlange, und es steht einmal da, woran es liegt. */
const SETUP = new Set(['shop_role', 'shop_keys', 'shop_refresh', 'shop_reenter', 'shop_off', 'mail_auth', 'mail_tls', 'smtp_missing', 'password_reenter'])
let delivering: Promise<void> | undefined
/** Schickt hinaus, was in der Schlange steht, und fragt nach, was aus den letzten Uploads wurde. */
export function deliver(app: App): Promise<void> { const run = (delivering ?? Promise.resolve()).then(() => out(app)); delivering = run.catch(() => undefined); return run }
async function out(app: App): Promise<void> {
  const set = (id: number, state: ShopRow['delivery'], ref: string | null = null, e: Fault | null = null) => app.db.run('UPDATE shop_orders SET sent_state = ?, sent_ref = ?, sent_error = ? WHERE id = ?', state, ref, e ? JSON.stringify(e) : null, id)
  const stop = new Map<ShopId, Fault>()
  let a: Amazon | undefined
  const api = async () => (a ??= amazon(app, await access<AmazonAccess>(app, 'amazon')))
  for (const r of app.db.all<Raw & Record<string, never>>("SELECT * FROM shop_orders WHERE sent_state IN ('queued','sent') AND state = 'billed' AND doc_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM doc_links l WHERE l.ref_id = shop_orders.doc_id AND l.kind = 'cancellation') ORDER BY sent_state DESC, id LIMIT 500")) {
    if (stop.has(r.shop)) continue
    try {
      if (r.sent_state === 'sent') { const x = await (await api()).uploaded(r.sent_ref!); if (x.state !== 'open') set(r.id, x.state, r.sent_ref, x.state === 'failed' ? { code: x.code ?? 'shop_upload', detail: x.text } : null); continue }
      if (byMail(r.shop)) { await mailDoc(app, r.doc_id!); set(r.id, 'done'); continue }
      const o = JSON.parse(r.data) as ShopOrder, pdf = app.db.get<{ bytes: Uint8Array }>("SELECT bytes FROM artifacts WHERE doc_id = ? AND role = 'pdf' ORDER BY id LIMIT 1", r.doc_id!)
      set(r.id, 'sent', await (await api()).upload({ order: r.ref, market: o.market ?? 'A1PA6795UKMFR9', number: app.source(r.doc_id!).number, pdf: pdf!.bytes }))
    } catch (e) {
      const x = fault(e)
      if (LATER.has(x.code) || SETUP.has(x.code)) stop.set(r.shop, x); else set(r.id, 'failed', null, x)
    }
  }
  for (const shop of SHOPS) { const was = config(app, shop)?.hold, is = stop.get(shop); if (JSON.stringify(was) !== JSON.stringify(is)) note(app, shop, { hold: is }) }
}
/** Schickt die Rechnung einer Bestellung noch einmal oder nachträglich hinaus. */
export async function shopSend(app: App, id: number): Promise<ShopRow> {
  const r = raw(app, id)
  if (r.state !== 'billed' || r.doc_id === null || r.sent_state === 'sent' || rows(app, 'o.id = ?', id)[0].voided) throw new AppError('shop_taken')
  if (!config(app, r.shop)) throw new AppError('shop_off')
  app.db.run("UPDATE shop_orders SET sent_state = 'queued', sent_error = NULL WHERE id = ?", id)
  await deliver(app)
  const x = rows(app, 'o.id = ?', id)[0], hold = config(app, r.shop)?.hold
  if (x.delivery === 'queued' && hold) throw new AppError(hold.code, hold.detail)
  return x
}

// ---- Artikel ----
/** Übernimmt die Artikel aus Shopify. Was es hier schon gibt, bleibt unverändert. */
export async function shopProducts(app: App): Promise<{ added: number; known: number }> {
  const list = await shopify(app, await access<ShopifyAccess>(app, 'shopify')).variants(), c = app.company(), stock = app.prefs().modules.includes('stock'), low = (s?: string) => (s ?? '').trim().toLocaleLowerCase('de')
  const have = app.listProducts(), nos = new Set(have.map((p) => low(p.articleNo)).filter(Boolean)), codes = new Set(have.map((p) => codeKey(p.gtin)).filter(Boolean)), names = new Set(have.map((p) => low(p.name))), out = { added: 0, known: 0 }, counted: { productId: number; counted: string }[] = []
  app.db.tx(() => {
    for (const v of list) {
      if ((v.sku && nos.has(low(v.sku))) || (v.gtin && codes.has(codeKey(v.gtin))) || names.has(low(v.name))) { out.known++; continue }
      const taxCase = c.smallBusiness ? 'KU' as const : 'S19' as const, gross = v.gross ? m2(dec(v.price)) : grossOf(v.price, taxCase)
      const p = app.saveProductRow({ name: v.name, unit: 'C62', price: netOf(gross, taxCase), gross, taxCase, ...(v.sku ? { articleNo: v.sku } : {}), ...(v.gtin ? { gtin: v.gtin } : {}), ...(stock && v.stock !== '' ? { stock: true } : {}) })
      nos.add(low(v.sku)); if (v.gtin) codes.add(codeKey(v.gtin)); names.add(low(v.name)); out.added++
      if (stock && v.stock !== '' && dec(v.stock).gt(0)) counted.push({ productId: p.id, counted: v.stock })
    }
    if (counted.length) countRows(app, counted, null, 'Aus Shopify übernommen')
    app.db.audit('import', 'product', null, { shop: 'shopify', ...out })
  })
  return out
}
