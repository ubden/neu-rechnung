/**
 * Kasse: Barverkauf, Geldbewegungen und Tagesabschluss.
 * Jeder Vorgang wird von der TSE signiert, bekommt eine fortlaufende Nummer und bleibt unverändert. Fällt die TSE aus, läuft der Verkauf weiter und der Beleg sagt es.
 */
import { randomBytes, randomUUID } from 'node:crypto'
import type { CardNote, Company, DocData, TillMark } from '../core/types.ts'
import { cardLabel, cardPay } from '../core/card.ts'
import { addDays, dec, localToday, m2, taxIn } from '../core/calc.ts'
import { guessCategory } from '../core/categories.ts'
import { AppError } from '../core/errors.ts'
import { corporate } from '../core/legal-rules.ts'
import { balanced, bon, cashOf, closingSums, docLines, flat, localIso, NO_VAT, part, PROCESS_TYPE, processData, reversed, type Bon, type BonKind, type BonLine, type BonPay, type BonRef, type BonTse, type MoveKind, type TillSums } from '../core/till.ts'
import { search } from '../devices/find.ts'
import { Epson, EPSON_PORT, probeEpson, type EpsonAccess } from '../tse/epson.ts'
import { Fiskaly, type Access } from '../tse/fiskaly.ts'
import type { Tse, TseInfo } from '../tse/tse.ts'
import { VERSION, type App } from './app.ts'
import { dropPayment, getEntry, livePays, putPayment, removeEntry, writeEntry } from './entries.ts'
import type { EntryInput, EpsonFound, Prefs, TillClosing, TillMove, TillPins, TillRow, TillState } from './types.ts'

// ---- Ablage ----
interface TseRow { id: number; provider: string; register: string; info: TseInfo; since: string }
interface Raw { id: number; kind: BonKind; storno: number; doc_id: number | null; entry_id: number | null; ref_id: number | null; ended_at: string; gross: string; cash: string; data: string; tse: string }
export interface Receipt { nr: number; docId: number | null; entryId: number | null; ref: number | null; bon: Bon; tse: BonTse }
/** Was festgeschrieben wird, sobald die TSE signiert hat. Steht vorher in der Datenbank, damit ein Absturz nichts verliert. */
interface Task {
  kind: BonKind; start: string; storno?: boolean; aborted?: boolean; doc?: DocData; entry?: Omit<EntryInput, 'files'>; lines: BonLine[]; pays: BonPay[]; refs?: BonRef[]; ref?: number; note?: string
  /** Zahlung zu einem Beleg. `docId` fehlt, wenn sie zum neu entstehenden Beleg gehört. */ pay?: { docId?: number; amount: string; note?: string }
  /** Nimmt die Zahlungen eines früheren Kassenbelegs zurück */ drop?: number; given?: string; card?: CardNote
}
interface Open { task?: Task; bon?: Bon; draft?: number; tx?: number; start?: string; late?: { nr: number; data: string }; /** Der Beleg misslang nach der Signatur, der Verkäufer weiß es */ failed?: boolean }

const all = <T>(app: App, sql: string, ...p: unknown[]) => app.db.all<T>(sql, ...p)
const read = (r: Raw): Receipt => ({ nr: r.id, docId: r.doc_id, entryId: r.entry_id, ref: r.ref_id, bon: JSON.parse(r.data) as Bon, tse: JSON.parse(r.tse) as BonTse })
export function receipt(app: App, nr: number): Receipt { const r = app.db.get<Raw & Record<string, never>>('SELECT * FROM till_receipts WHERE id = ?', nr); if (!r) throw new AppError('not_found'); return read(r) }
/** Belege von `first` bis `last`. Eine später eingetroffene Signatur ersetzt den Vermerk über den Ausfall nicht, sie kommt dazu. */
export function receipts(app: App, first: number, last = Number.MAX_SAFE_INTEGER): Receipt[] {
  const late = new Map(all<{ receipt_id: number; tse: string }>(app, 'SELECT receipt_id, tse FROM till_late WHERE receipt_id BETWEEN ? AND ?', first, last).map((l) => [l.receipt_id, JSON.parse(l.tse) as BonTse]))
  return all<Raw>(app, 'SELECT * FROM till_receipts WHERE id BETWEEN ? AND ? ORDER BY id', first, last).map((r) => { const x = read(r), l = late.get(x.nr); return l ? { ...x, tse: { ...l, error: x.tse.error } } : x })
}
const lastClosing = (app: App) => app.db.get<{ id: number; last_id: number; cash: string }>('SELECT id, last_id, cash FROM till_closings ORDER BY id DESC LIMIT 1')
const nextNr = (app: App) => Number(app.db.get<{ n: number }>('SELECT coalesce(max(id), 0) + 1 n FROM till_receipts')!.n)
const period = (app: App) => receipts(app, (lastClosing(app)?.last_id ?? 0) + 1)
/** Bargeld, das jetzt in der Lade liegen muss */
export function drawer(app: App): string {
  const l = lastClosing(app), now = all<{ cash: string }>(app, 'SELECT cash FROM till_receipts WHERE id > ?', l?.last_id ?? 0)
  return now.length ? m2(now.reduce((s, r) => s.plus(dec(r.cash)), dec(0))) : l?.cash ?? '0.00'
}

// ---- TSE ----
const tseRow = (app: App): TseRow | undefined => { const r = app.db.get<{ id: number; provider: string; register: string; info: string; created_at: string }>('SELECT * FROM till_tse WHERE retired_at IS NULL ORDER BY id DESC LIMIT 1'); return r && { id: r.id, provider: r.provider, register: r.register, info: JSON.parse(r.info) as TseInfo, since: r.created_at } }
export const tseRows = (app: App): (TseRow & { retired: string | null })[] => all<{ id: number; provider: string; register: string; info: string; created_at: string; retired_at: string | null }>(app, 'SELECT * FROM till_tse ORDER BY id').map((r) => ({ id: r.id, provider: r.provider, register: r.register, info: JSON.parse(r.info) as TseInfo, since: r.created_at, retired: r.retired_at }))
const active = (app: App): TseRow => { const t = app.prefs().modules.includes('till') ? tseRow(app) : undefined; if (!t) throw new AppError('till_off'); return t }
export const tillReady = (app: App): boolean => app.prefs().modules.includes('till') && !!tseRow(app)
export const tillFlag = (app: App): 'setup' | 'ready' | null => (app.prefs().modules.includes('till') ? (tseRow(app) ? 'ready' : 'setup') : null)

const clients = new WeakMap<App, { id: number; tse: Tse }>(), /** Am Gerät kann ein Vorgang offen sein, von dem die Kasse nichts weiß */ loose = new WeakMap<App, boolean>(), pause = new WeakMap<App, number>(), carts = new WeakMap<App, string>(), queue = new WeakMap<App, Promise<unknown>>()
async function access<T = Access>(app: App): Promise<T> {
  const s = app.setting<string>('till_secrets')
  if (!s) throw new AppError('till_reenter')
  // Auf einem anderen Rechner lässt sich der Schlüsselspeicher nicht öffnen.
  try { return JSON.parse(await app.opt.secrets.decrypt(s)) as T } catch { throw new AppError('till_reenter') }
}
const keep = async (app: App, a: Access | EpsonAccess): Promise<void> => { const s = await app.opt.secrets.encrypt(JSON.stringify(a)); app.setSetting('till_secrets', s) }
const connect = (app: App, a: Access) => new Fiskaly(a, app.opt.fetch ?? ((u, i) => fetch(u, i)), app.opt.tseUrl)
const epson = (app: App, a: EpsonAccess) => new Epson(a, !!app.opt.devices?.epson)
/** Trennt die Verbindung zur TSE. Ein Gerät ist damit sofort für andere frei. */
export function tillForget(app: App): void { clients.get(app)?.tse.close?.(); clients.delete(app) }
async function client(app: App): Promise<Tse> {
  const row = active(app), have = clients.get(app)
  if (have?.id === row.id) return have.tse
  const tse = row.provider === 'epson' ? epson(app, await access<EpsonAccess>(app)) : connect(app, await access(app)); clients.set(app, { id: row.id, tse })
  return tse
}
const outage = (app: App) => app.db.get<{ id: number; from_at: string; reason: string }>('SELECT id, from_at, reason FROM till_outages WHERE to_at IS NULL')
/** Fragt die TSE. Antwortet sie nicht, beginnt ein Ausfall, der sich selbst dokumentiert (AEAO zu § 146a Nr. 1.14). Eine halbe Minute lang wartet dann kein Kunde auf sie. */
async function ask<T>(app: App, fn: (t: Tse) => Promise<T>): Promise<T> {
  const down = outage(app)
  if (down && (pause.get(app) ?? 0) > Date.now()) throw new AppError(down.reason)
  try {
    const r = await fn(await client(app))
    if (down) app.db.tx(() => { app.db.run('UPDATE till_outages SET to_at = ? WHERE id = ?', new Date().toISOString(), down.id); app.db.audit('tse_back', 'till', down.id) })
    return r
  } catch (e) {
    const code = e instanceof AppError ? e.code : 'tse_offline'
    pause.set(app, Date.now() + 30_000)
    if (!down) app.db.tx(() => { const id = app.db.run('INSERT INTO till_outages (from_at, reason) VALUES (?, ?)', new Date().toISOString(), code); app.db.audit('tse_down', 'till', id, { reason: code, detail: e instanceof AppError ? e.detail : undefined }) })
    throw e
  }
}
const getOpen = (app: App, id: string): Open => JSON.parse(app.db.get<{ data: string }>('SELECT data FROM till_open WHERE id = ?', id)!.data) as Open
const putOpen = (app: App, id: string, o: Open, role?: 'job' | 'late') => app.db.run('UPDATE till_open SET data = ?, role = coalesce(?, role) WHERE id = ?', JSON.stringify(o), role ?? null, id)
const newOpen = (app: App, role: 'cart' | 'job', start = localIso(new Date()), o: Open = {}): string => { const id = randomUUID(); app.db.run('INSERT INTO till_open (id, tse_id, role, started_at, data) VALUES (?,?,?,?,?)', id, active(app).id, role, start, JSON.stringify(o)); return id }
/** Meldet den Beginn eines Vorgangs. Eine Wiederholung ist gefahrlos. */
async function begin(app: App, id: string): Promise<void> {
  const o = getOpen(app, id)
  if (o.tx !== undefined) return
  try { const s = await ask(app, (t) => t.start(id)); putOpen(app, id, { ...getOpen(app, id), tx: s.tx, start: s.start }) } catch (e) { loose.set(app, true); throw e }
}
const begun = (o: Open) => ({ tx: o.tx!, start: o.start! })
async function sign(app: App, id: string, b: Bon): Promise<BonTse> {
  const tseId = active(app).id, data = processData(b)
  try { await begin(app, id); return { tseId, type: PROCESS_TYPE, data, ...(await ask(app, (t) => t.finish(id, PROCESS_TYPE, data, begun(getOpen(app, id))))) } }
  catch (e) { const o = getOpen(app, id); return { tseId, type: PROCESS_TYPE, data, ...(o.tx === undefined ? {} : { tx: o.tx, start: o.start }), error: e instanceof AppError ? e.code : 'tse_offline' } }
}
/** Schließt Vorgänge ab, deren Ende die TSE wegen eines Ausfalls nicht mitbekommen hat. */
async function catchUp(app: App): Promise<void> {
  for (const r of all<{ id: string; tse_id: number }>(app, "SELECT id, tse_id FROM till_open WHERE role = 'late' ORDER BY started_at")) {
    const o = getOpen(app, r.id), { late } = o
    if (r.tse_id !== active(app).id || !late) continue
    // Ein Gerät gibt nur die letzte Signatur noch einmal heraus. Ist sie überschrieben, steht sie trotzdem im Export der TSE.
    const t = await ask(app, (x) => x.finish(r.id, PROCESS_TYPE, late.data, begun(o)).catch((e: unknown) => { if (e instanceof AppError && e.code === 'tse_gone') return null; throw e }))
    if (!t) { app.db.tx(() => { app.db.run('DELETE FROM till_open WHERE id = ?', r.id); app.db.audit('tse_late_lost', 'till', late.nr, { tx: o.tx }) }); continue }
    app.db.tx(() => {
      app.db.run('INSERT INTO till_late (receipt_id, tse, created_at) VALUES (?,?,?)', late.nr, JSON.stringify({ tseId: r.tse_id, type: PROCESS_TYPE, data: late.data, ...t } satisfies BonTse), new Date().toISOString())
      app.db.run('DELETE FROM till_open WHERE id = ?', r.id); app.db.audit('tse_late', 'till', late.nr, { tx: t.tx })
    })
  }
  if (active(app).provider !== 'epson' || loose.get(app) === false) return
  const t = (await client(app)), list = await ask(app, () => t.started!()), known = new Set(all<{ tx: number | null }>(app, "SELECT CAST(json_extract(data, '$.tx') AS INTEGER) tx FROM till_open").map((x) => x.tx)), left = list.filter((n) => !known.has(n))
  loose.set(app, false)
  // Begonnen, aber die Antwort ging verloren: Auch ein solcher Vorgang braucht ein Ende und einen Beleg über den Abbruch.
  if (left.length) await open(app)
  for (const n of left) { const b = await t.began!(n), start = localIso(new Date(b.start)); await perform(app, newOpen(app, 'job', start, b), { kind: 'abort', aborted: true, start, lines: [], pays: [] }) }
}

// ---- Vorgang festschreiben ----
/** Kassenvorgänge laufen nacheinander. Unabhängig von `App.lock`, das beim Festschreiben des Belegs gebraucht wird. */
function turn<T>(app: App, fn: () => Promise<T>): Promise<T> {
  const run = (queue.get(app) ?? Promise.resolve()).then(fn, fn)
  queue.set(app, run.catch(() => undefined)); return run
}
const makeBon = (app: App, t: Task, number?: string): Bon => {
  const p = t.doc?.partner, c = app.company()
  return bon({
    kind: t.kind, type: t.aborted ? 'AVBelegabbruch' : 'Beleg', ...(t.storno ? { storno: true } : {}), start: t.start, end: localIso(new Date()), operator: c.contactName?.trim() || c.name, sw: VERSION, lines: t.lines, pays: t.pays, refs: t.refs ?? [], ...(t.note ? { note: t.note } : {}), ...(t.card ? { card: t.card } : {}), ...(number ? { number } : {}),
    ...(p?.name ? { partner: { name: p.name, id: p.customerNo, street: p.street, zip: p.zip, city: p.city, country: p.country, vatId: p.vatId, isPrivate: p.isPrivate } } : {}),
  })
}
/** Schreibt den Kassenbeleg mit allem, was dazugehört. Nur in einer Transaktion aufrufen. */
function book(app: App, id: string, t: Task, b: Bon, s: BonTse, docId?: number): number {
  const nr = nextNr(app), entryId = t.entry ? writeEntry(app, t.entry) : undefined
  app.db.run('INSERT INTO till_receipts (id, kind, storno, doc_id, entry_id, ref_id, ended_at, gross, cash, data, tse) VALUES (?,?,?,?,?,?,?,?,?,?,?)', nr, t.kind, t.storno ? 1 : 0, docId ?? null, entryId ?? null, t.ref ?? null, b.end, b.gross, cashOf(b), JSON.stringify(b), JSON.stringify(s))
  const day = b.end.slice(0, 10), cash = !dec(cashOf(b)).eq(0)
  if (t.pay) putPayment(app, { docId: t.pay.docId ?? docId, date: day, amount: t.pay.amount, type: 'payment', till: nr, cash, note: t.pay.note })
  if (entryId !== undefined) putPayment(app, { entryId, date: day, amount: t.entry!.gross, type: 'payment', till: nr, cash })
  if (t.drop !== undefined) {
    const old = receipt(app, t.drop)
    for (const p of livePays(app, 'till_receipt = ?', t.drop)) dropPayment(app, p.id)
    if (old.entryId !== null) removeEntry(app, old.entryId)
  }
  app.db.audit('till', 'till_receipt', nr, { kind: t.kind, gross: b.gross, hash: app.db.tillHash('receipt', nr) })
  if (s.error && s.tx !== undefined) putOpen(app, id, { tx: s.tx, start: s.start, late: { nr, data: s.data! } }, 'late'); else app.db.run('DELETE FROM till_open WHERE id = ?', id)
  return nr
}
const mark = (app: App, nr: number, b: Bon, s: BonTse, given?: string): TillMark => {
  const t = active(app)
  return {
    nr, register: t.register, start: s.start ?? b.start, end: s.end ?? b.end, ...(s.error ? { outage: s.error } : { tx: s.tx, counter: s.counter, signature: s.signature, tse: t.info.serial, qr: s.qr }), ...(t.info.test ? { test: true } : {}),
    pays: b.pays.map((p) => ({ name: p.name, amount: p.amount })), ...(given && dec(given).gt(dec(b.gross)) ? { given: m2(dec(given)), change: m2(dec(given).minus(b.gross)) } : {}),
  }
}
async function perform(app: App, id: string, t: Task): Promise<{ nr: number; docId?: number }> {
  if (!balanced(makeBon(app, t))) throw new AppError('till_unbalanced')
  putOpen(app, id, { ...getOpen(app, id), task: t }, 'job')
  let b: Bon | undefined, s: BonTse | undefined, nr = 0
  const seal = async (number?: string) => { b = makeBon(app, t, number); putOpen(app, id, { ...getOpen(app, id), bon: b }); return (s = await sign(app, id, b)) }
  if (!t.doc) { const x = await seal(); app.db.tx(() => { nr = book(app, id, t, b!, x) }); return { nr } }
  const draft = app.saveDraft(t.doc); putOpen(app, id, { ...getOpen(app, id), draft })
  try {
    const docId = await app.finalize(draft, { patch: async (number) => { const x = await seal(number); return { till: mark(app, nextNr(app), b!, x, t.given) } }, commit: (doc) => { nr = book(app, id, t, b!, s!, doc) } })
    return { nr, docId }
  } catch (e) {
    app.deleteDraft(draft); putOpen(app, id, { ...getOpen(app, id), draft: undefined })
    // Schon signiert, aber der Beleg misslang: Die Kasse verzeichnet den Vorgang und nimmt ihn gleich wieder zurück.
    if (b && s) { putOpen(app, id, { ...getOpen(app, id), failed: true }); await undoFailed(app, id, t, b, s) }
    throw e
  }
}
async function undoFailed(app: App, id: string, t: Task, b: Bon, s: BonTse): Promise<void> {
  const bare: Task = { kind: t.kind, start: t.start, lines: t.lines, pays: t.pays, refs: t.refs, storno: t.storno, ref: t.ref, note: 'Beleg konnte nicht erstellt werden' }
  let nr = 0
  app.db.tx(() => { nr = book(app, id, bare, { ...b, note: bare.note, number: undefined }, s) })
  await perform(app, newOpen(app, 'job'), { kind: 'undo', storno: true, start: localIso(new Date()), ...reversed(b), refs: [{ bon: nr }], ref: nr, note: bare.note })
}

// ---- Vor jedem Vorgang ----
const localDay = (iso: string) => localIso(new Date(iso)).slice(0, 10)
const last = (app: App) => app.db.get<{ id: number; ended_at: string; sw: string }>("SELECT id, ended_at, json_extract(data, '$.sw') sw FROM till_receipts WHERE id > ? ORDER BY id DESC LIMIT 1", lastClosing(app)?.last_id ?? 0)
/** Der letzte Tag ist vorbei. Wer nach Mitternacht noch verkauft, schließt erst danach ab. */
const stale = (app: App): boolean => { const l = last(app); return !!l && localDay(l.ended_at) < localToday() && Date.now() - Date.parse(l.ended_at) > 3 * 3_600_000 }
async function settleOld(app: App): Promise<void> {
  for (const r of all<{ id: string; role: string; started_at: string }>(app, "SELECT id, role, started_at FROM till_open WHERE role IN ('cart','job') ORDER BY started_at")) {
    if (r.id === carts.get(app)) continue
    const o = getOpen(app, r.id)
    if (o.draft !== undefined && app.db.get("SELECT 1 FROM documents WHERE id = ? AND status = 'draft'", o.draft)) app.deleteDraft(o.draft)
    // Vor der Signatur ist noch nichts verkauft. War sie schon angefordert, wird der Vorgang zu Ende gebracht.
    if (o.task && o.bon) {
      if (!o.failed) await perform(app, r.id, o.task).catch(() => undefined)
      if (app.db.get("SELECT 1 FROM till_open WHERE id = ? AND role = 'job'", r.id)) await undoFailed(app, r.id, o.task, o.bon, await sign(app, r.id, o.bon))
    }
    else if (o.tx !== undefined) await perform(app, r.id, { kind: 'abort', aborted: true, start: r.started_at, lines: [], pays: [] })
    else app.db.run('DELETE FROM till_open WHERE id = ?', r.id)
  }
}
/** Bringt zu Ende, was beim letzten Mal liegen blieb */
export const tillResume = (app: App): Promise<void> => turn(app, async () => { active(app); await catchUp(app).catch(() => undefined); await settleOld(app) })
async function open(app: App, fresh = true): Promise<void> {
  active(app); await settleOld(app)
  const l = last(app)
  if (l && (stale(app) || l.sw !== VERSION)) closeNow(app, true)
  if (fresh && !last(app)) { const have = drawer(app); if (!dec(have).eq(0)) await perform(app, newOpen(app, 'job'), { kind: 'opening', start: localIso(new Date()), lines: [flat('Anfangsbestand', 'Anfangsbestand', have)], pays: [{ type: 'Bar', name: 'Bar', amount: have }] }) }
}
/** Führt einen Vorgang aus und holt danach liegen gebliebene Signaturen nach, ohne dass jemand darauf wartet. */
const act = <T>(app: App, fn: () => Promise<T>, fresh = true): Promise<T> => turn(app, async () => { await open(app, fresh); return fn() }).then((x) => { void turn(app, () => catchUp(app)).catch(() => undefined); return x })
/** Wartet, bis alles Laufende erledigt ist, und führt dann `fn` aus */
export const inTurn = <T>(app: App, fn: () => T): Promise<T> => turn(app, async () => fn())

// ---- Verkauf ----
/** Der erste Artikel liegt im Korb. Ab hier läuft der Vorgang bei der TSE. */
export const tillStart = (app: App): Promise<void> => act(app, async () => {
  const have = carts.get(app)
  if (have && app.db.get('SELECT 1 FROM till_open WHERE id = ?', have)) return
  const id = newOpen(app, 'cart'); carts.set(app, id)
  await begin(app, id).catch(() => undefined)
})
const takeCart = (app: App): { id: string; start: string } => {
  const id = carts.get(app), r = id ? app.db.get<{ started_at: string }>("SELECT started_at FROM till_open WHERE id = ? AND role = 'cart'", id) : undefined
  carts.delete(app)
  if (r) return { id: id!, start: r.started_at }
  const start = localIso(new Date()); return { id: newOpen(app, 'job', start), start }
}
/** Der Kunde kauft doch nichts. Ein begonnener Vorgang muss auch ein Ende haben. */
export const tillClear = (app: App, d: DocData | null): Promise<void> => act(app, async () => {
  if (!carts.has(app)) return
  const { id, start } = takeCart(app)
  if (getOpen(app, id).tx === undefined) { app.db.run('DELETE FROM till_open WHERE id = ?', id); return }
  await perform(app, id, { kind: 'abort', aborted: true, start, lines: d ? goods(app, d) : [], pays: [] })
})
const goods = (app: App, d: DocData) => { const p = new Map(app.listProducts().map((x) => [x.id, x])); return docLines(d, (l) => { const x = l.productId === undefined ? undefined : p.get(l.productId); return { gtin: x?.gtin, group: x?.group } }) }
/** Aus der Lade kann nur, was darin liegt. */
const enough = (app: App, out: string): void => { const have = drawer(app); if (dec(have).lt(dec(out))) throw new AppError('till_short', have) }
const PAY = { cash: { type: 'Bar', name: 'Bar' } } as const
const payBy = (how: 'cash' | 'card', card?: CardNote): Omit<BonPay, 'amount'> => (how === 'cash' ? PAY.cash : cardPay(card))
const noteOf = (card?: CardNote) => (card ? { note: cardLabel(card) } : {})
const total = (l: BonLine[]) => m2(l.reduce((s, x) => x.vat.reduce((t, v) => t.plus(v.gross), s), dec(0)))
/** Verkauft den Warenkorb. Ohne Bar- oder Kartenzahlung bleibt eine Forderung, die später auf dem Konto eingeht. */
export const tillSell = (app: App, d: DocData, pay: 'cash' | 'card' | null, given?: string): Promise<number> => act(app, async () => {
  const sold = goods(app, d), sum = total(sold), { id, start } = takeCart(app)
  try {
    const x = await perform(app, id, { kind: 'sale', start, doc: d, given, lines: pay ? sold : [...sold, flat('Offene Rechnung', 'Forderungsentstehung', m2(dec(sum).neg()))], pays: pay ? [{ ...payBy(pay, d.card), amount: sum }] : [], ...(pay ? { pay: { amount: sum, ...noteOf(d.card) } } : {}) })
    return x.docId!
  } catch (e) {
    // Der Korb bleibt stehen, also läuft auch der Vorgang weiter.
    if (app.db.get("SELECT 1 FROM till_open WHERE id = ? AND role = 'job'", id) && !getOpen(app, id).bon) { app.db.run("UPDATE till_open SET role = 'cart', data = json_remove(data, '$.task', '$.draft') WHERE id = ?", id); carts.set(app, id) }
    throw e
  }
})
const saleBon = (app: App, docId: number): Receipt => { const r = app.db.get<Raw & Record<string, never>>("SELECT * FROM till_receipts WHERE doc_id = ? AND kind = 'sale'", docId); if (!r) throw new AppError('not_found'); return read(r) }
/** Entwurf eines Folgebelegs, ohne ihn liegen zu lassen */
function draftOf(app: App, docId: number, kind: 'cancellation' | 'credit_note'): DocData { const id = app.createFollowUp(docId, kind, [], [], true), d = app.getDoc(id).data; app.deleteDraft(id); return { ...d, payment: app.source(docId).data.payment } }
/** Storniert einen Verkauf vollständig. Das Geld geht auf demselben Weg zurück. */
export const tillCancel = (app: App, docId: number, card?: CardNote): Promise<number> => act(app, async () => {
  const { old, at } = cancelable(app, docId)
  enough(app, cashOf(old.bon))
  const doc = { ...draftOf(app, docId, 'cancellation'), restock: undefined, ...(card ? { card } : {}) }, start = localIso(new Date())
  return (await perform(app, newOpen(app, 'job', start), { kind: 'cancel', storno: true, start, doc, ...reversed(old.bon), refs: [{ bon: old.nr }], ref: old.nr, ...(dec(at).eq(0) ? {} : { pay: { docId, amount: m2(dec(at).neg()), ...noteOf(card) } }) })).docId!
})
/** Ein Verkauf, der sich ganz stornieren lässt, mit dem Betrag, der dabei zurückgeht */
export function cancelable(app: App, docId: number): { old: Receipt; at: string } {
  const old = saleBon(app, docId), paid = livePays(app, 'doc_id = ?', docId).reduce((s, p) => s.plus(p.amount), dec(0)), at = m2(old.bon.pays.reduce((s, p) => s.plus(p.amount), dec(0)))
  // Was inzwischen auf anderem Weg bezahlt wurde, geht nur als Rückgabe zurück.
  if (!paid.eq(at)) throw new AppError('sale_paid')
  draftOf(app, docId, 'cancellation')
  return { old, at }
}
/** Nimmt Ware zurück. `doc` ist die fertige Rechnungskorrektur, `back` der Betrag, der jetzt bar oder auf die Karte zurückgeht. */
export const tillReturn = (app: App, docId: number, doc: DocData, how: 'cash' | 'card' | null, back: string): Promise<number> => act(app, async () => {
  const old = saleBon(app, docId), lines = goods(app, doc), rest = m2(dec(total(lines)).plus(how ? back : '0')), start = localIso(new Date())
  if (how === 'cash') enough(app, back)
  return (await perform(app, newOpen(app, 'job', start), {
    kind: 'return', start, doc, lines: dec(rest).eq(0) ? lines : [...lines, flat('Offene Rechnung', 'Forderungsentstehung', m2(dec(rest).neg()))], pays: how ? [{ ...payBy(how, doc.card), amount: m2(dec(back).neg()) }] : [], refs: [{ bon: old.nr }], ref: old.nr,
    ...(how && dec(back).gt(0) ? { pay: { docId, amount: m2(dec(back).neg()), ...noteOf(doc.card) } } : {}),
  })).docId!
})
/** Folgebeleg für eine Rückgabe, geprüft wie jeder andere */
export const tillDraft = (app: App, docId: number): DocData => draftOf(app, docId, 'credit_note')

// ---- Geldbewegungen ----
/** Ein Kunde bezahlt eine Rechnung bar oder am Kartengerät. Ein negativer Betrag ist eine Erstattung. */
export const tillSettle = (app: App, docId: number, amount: string, card?: CardNote): Promise<number> => act(app, async () => {
  const src = app.source(docId), a = m2(dec(amount)), start = localIso(new Date()), old = app.db.get<{ id: number }>("SELECT id FROM till_receipts WHERE doc_id = ? AND kind = 'sale'", docId)
  if (dec(a).eq(0)) throw new AppError('amount_zero')
  if (!card) enough(app, m2(dec(a).neg()))
  const sign = src.data.kind === 'credit_note' ? -1 : 1
  return (await perform(app, newOpen(app, 'job', start), { kind: 'settle', start, lines: [flat(`Rechnung ${src.number}${src.data.partner.name ? `, ${src.data.partner.name}` : ''}`.slice(0, 250), 'Forderungsaufloesung', a)], pays: [{ ...payBy(card ? 'card' : 'cash', card), amount: a }], refs: [old ? { bon: old.id } : { invoice: src.number }], card, pay: { docId, amount: m2(dec(a).times(sign)), ...noteOf(card) } })).nr
})
const MOVES: Record<MoveKind, { gv: BonLine['gv']; out: boolean; text: string }> = {
  bank_out: { gv: 'Geldtransit', out: true, text: 'Zur Bank gebracht' }, bank_in: { gv: 'Geldtransit', out: false, text: 'Wechselgeld eingelegt' }, private_out: { gv: 'Privatentnahme', out: true, text: 'Privatentnahme' }, private_in: { gv: 'Privateinlage', out: false, text: 'Privateinlage' },
  expense: { gv: 'Auszahlung', out: true, text: 'Barausgabe' }, income: { gv: 'Einzahlung', out: false, text: 'Bareinnahme' },
}
function moveTask(app: App, x: TillMove): Task {
  const m = MOVES[x.kind], a = dec(x.amount).round(2, 1), c = app.company(), text = x.text?.trim().slice(0, 200) || '', start = localIso(new Date())
  if (a.lte(0)) throw new AppError('amount_zero')
  if (m.out) enough(app, m2(a))
  if (x.kind.startsWith('private') && corporate(c)) throw new AppError('till_private')
  const signed = m2(m.out ? a.neg() : a), pays: BonPay[] = [{ ...PAY.cash, amount: signed }]
  if (x.kind !== 'expense' && x.kind !== 'income') return { kind: x.kind, start, lines: [flat(text || m.text, m.gv, signed)], pays }
  if (!text) throw new AppError('required', 'supplier')
  const rate = c.smallBusiness ? '0' : x.rate ?? '19', key = rate === '19' ? 1 : rate === '7' ? 2 : NO_VAT, day = start.slice(0, 10), guess = guessCategory(text, x.kind === 'income')
  const entry: Task['entry'] = { supplier: text, date: day, category: x.category ?? guess?.category ?? (x.kind === 'income' ? 'income' : 'other'), gross: m2(a), taxes: key === NO_VAT ? [] : [{ rate, tax: taxIn(a, rate) }], paidDate: null, note: 'Bar über die Kasse' }
  return { kind: x.kind, start, lines: [flat(text, m.gv, signed, [part(key, signed)], m.text)], pays, entry }
}
/** Bargeld bewegt sich ohne Verkauf: Bank, privat, Ausgabe oder Einnahme. Der Beleg zur Ausgabe liegt danach bei den Ausgaben. */
export const tillMove = (app: App, x: TillMove): Promise<number> => act(app, async () => {
  const t = moveTask(app, x), { nr } = await perform(app, newOpen(app, 'job', t.start), t), entryId = receipt(app, nr).entryId
  if (entryId !== null && x.files?.length) app.db.tx(() => { const e = getEntry(app, entryId); writeEntry(app, { id: entryId, supplier: e.supplier, number: e.number, date: e.date, category: e.category, gross: e.gross, taxes: e.taxes, note: e.note, files: x.files }) })
  return nr
})
const UNDO = new Set<BonKind>(['settle', 'bank_out', 'bank_in', 'private_out', 'private_in', 'expense', 'income'])
/** Hebt eine Geldbewegung mit einem Gegenbeleg auf. */
export const tillUndo = (app: App, nr: number): Promise<number> => act(app, async () => {
  const old = receipt(app, nr), start = localIso(new Date()), back = reversed(old.bon)
  if (!UNDO.has(old.bon.kind) || app.db.get('SELECT 1 FROM till_receipts WHERE ref_id = ? AND storno = 1', nr)) throw new AppError('till_undone')
  enough(app, cashOf(old.bon))
  return (await perform(app, newOpen(app, 'job', start), { kind: 'undo', storno: true, start, ...back, refs: [{ bon: nr }], ref: nr, drop: nr })).nr
})

// ---- Tagesabschluss ----
/** Stammdaten, die zum Abschluss gehören. Sie werden mit ihm gespeichert, spätere Änderungen wirken nicht zurück. */
export interface ClosingData { register: string; sw: string; company: Pick<Company, 'name' | 'street' | 'zip' | 'city' | 'country' | 'taxNumber' | 'vatId'>; tses: { id: number; info: TseInfo }[]; sums: TillSums; difference: string; counted: string | null }
export interface Closing extends TillClosing { created: string; data: ClosingData }
function closeNow(app: App, auto: boolean, counted?: string): number {
  const list = period(app)
  if (!list.length) throw new AppError('till_nothing')
  const c = app.company(), rows = tseRows(app), used = new Set(list.map((r) => r.tse.tseId)), nr = (lastClosing(app)?.id ?? 0) + 1, sums = closingSums(list.map((r) => ({ bon: r.bon, signed: !r.tse.error })))
  const data: ClosingData = {
    register: rows.find((t) => t.id === list[0].tse.tseId)!.register, sw: list.at(-1)!.bon.sw, company: { name: c.name, street: c.street, zip: c.zip, city: c.city, country: c.country, taxNumber: c.taxNumber, vatId: c.vatId },
    tses: rows.filter((t) => used.has(t.id)).map((t) => ({ id: t.id, info: t.info })), sums, difference: m2(sums.cases.filter((x) => x.gv === 'DifferenzSollIst').reduce((s, x) => s.plus(x.gross), dec(0))), counted: counted ?? null,
  }
  app.db.tx(() => {
    app.db.run('INSERT INTO till_closings (id, first_id, last_id, created_at, day, cash, auto, data) VALUES (?,?,?,?,?,?,?,?)', nr, list[0].nr, list.at(-1)!.nr, localIso(new Date()), localDay(list[0].bon.end), sums.cash, auto ? 1 : 0, JSON.stringify(data))
    app.db.audit('till_close', 'till_closing', nr, { first: list[0].nr, last: list.at(-1)!.nr, hash: app.db.tillHash('closing', nr) })
  })
  return nr
}
/** Schließt den Tag ab. Wer zählt, bekommt die Differenz gebucht. `withdraw` geht vor dem Abschluss zur Bank oder ins Private. */
export const tillClose = (app: App, x: { counted?: string | null; withdraw?: string | null; to?: 'bank_out' | 'private_out' | null }): Promise<number> => act(app, async () => {
  if (carts.has(app) && app.db.get('SELECT 1 FROM till_open WHERE id = ?', carts.get(app)!)) throw new AppError('till_cart')
  if (!last(app)) throw new AppError('till_nothing')
  const start = localIso(new Date()), counted = x.counted === undefined || x.counted === null || x.counted === '' ? undefined : m2(dec(x.counted)), diff = counted === undefined ? dec(0) : dec(counted).minus(drawer(app))
  if (counted !== undefined && dec(counted).lt(0)) throw new AppError('amount_zero')
  if (dec(x.withdraw).gt(dec(counted ?? drawer(app)))) throw new AppError('till_short', counted ?? drawer(app))
  if (!diff.eq(0)) await perform(app, newOpen(app, 'job', start), { kind: 'count', start, lines: [flat(diff.gt(0) ? 'Kassenüberschuss' : 'Kassenfehlbetrag', 'DifferenzSollIst', m2(diff))], pays: [{ ...PAY.cash, amount: m2(diff) }] })
  if (dec(x.withdraw).gt(0)) { const t = moveTask(app, { kind: x.to ?? 'bank_out', amount: x.withdraw! }); await perform(app, newOpen(app, 'job', t.start), t) }
  return closeNow(app, false, counted)
}, false)

const MASTER = ['name', 'street', 'zip', 'city', 'country', 'taxNumber', 'vatId'] as const
/** Stammdaten dürfen sich nicht mitten in einem Abschluss ändern. Offene Belege werden deshalb vorher abgeschlossen. */
export function beforeCompany(app: App, before: Company | undefined, next: Company): void { if (before && MASTER.some((k) => (before[k] ?? '') !== (next[k] ?? '')) && last(app)) closeNow(app, true) }
/** Wer die Kasse abschaltet, soll keine offenen Belege zurücklassen. */
export function beforePrefs(app: App, cur: Prefs, next: Prefs): void { if (cur.modules.includes('till') && !next.modules.includes('till') && last(app)) throw new AppError('till_close_first') }

// ---- Einrichten ----
/** Verbindet die Kasse mit der TSE. Außer Schlüssel und Geheimnis muss niemand etwas wissen, alles andere legt das Programm an. */
export const tillSetup = (app: App, key: string, secret: string): Promise<TillState> => turn(app, async () => {
  app.company()
  const now = tseRow(app), saved = app.setting<string>('till_secrets') ? await access(app).catch(() => undefined) : undefined, old = saved && 'kind' in saved ? undefined : saved, id = { key: key.trim(), secret: secret.trim() }
  if (!id.key || !id.secret) throw new AppError('till_keys')
  if (now && now.provider !== 'fiskaly') throw new AppError('till_other_tse')
  if (now) {
    // Neuer Schlüssel zur vorhandenen TSE, etwa nach einem Umzug auf einen anderen Rechner
    const ids = app.setting<{ tss: string; client: string }>('till_ids'), a: Access = { ...old, ...id, ...ids }, info = await connect(app, a).info()
    if (info.serial !== now.info.serial) throw new AppError('till_other_tse')
    await keep(app, a); tillForget(app); pause.delete(app); return tillState(app)
  }
  const register = newRegister(app)
  // Ein begonnenes Einrichten geht mit demselben Zugang weiter.
  const a: Access = old && old.key === id.key ? { ...old, secret: id.secret } : id, tse = connect(app, a), info = await tse.setup(register, (x) => keep(app, x))
  app.db.tx(() => {
    const row = app.db.run("INSERT INTO till_tse (provider, register, info, created_at) VALUES ('fiskaly', ?, ?, ?)", register, JSON.stringify(info), new Date().toISOString())
    app.setSetting('till_ids', { tss: a.tss, client: a.client }); app.db.audit('create', 'till_tse', row, { register, serial: info.serial, test: info.test })
  })
  tillForget(app); pause.delete(app)
  return tillState(app)
})
const newRegister = (app: App): string => { const r = app.setting<string>('till_register') ?? `NR-${randomBytes(4).toString('hex').toUpperCase()}-${tseRows(app).length + 1}`; app.setSetting('till_register', r); return r }

// ---- TSE von Epson ----
interface Pins { puk?: string; admin: string; pin: string }
/** PUK und PINs, nach der Seriennummer des Geräts. Hier liegen sie nur, bis der Nutzer sie auf Papier hat. Vorher gelöscht, wäre ein halb eingerichtetes Gerät verloren. */
const pinRows = (app: App) => app.setting<Record<string, string>>('till_pins') ?? {}
const readPins = async (app: App, serial: string): Promise<Pins | undefined> => { const s = pinRows(app)[serial]; try { return s ? JSON.parse(await app.opt.secrets.decrypt(s)) as Pins : undefined } catch { return undefined } }
const writePins = async (app: App, serial: string, p?: Pins): Promise<void> => { const s = p && await app.opt.secrets.encrypt(JSON.stringify(p)), { [serial]: _, ...rest } = pinRows(app); app.setSetting('till_pins', s ? { ...rest, [serial]: s } : rest) }
/** Sucht eine TSE am Rechner und in Bondruckern im Netz */
export const tillFind = (app: App): Promise<EpsonFound[]> => search(app.opt.devices?.epson ?? [EPSON_PORT], (s) => probeEpson(s, !!app.opt.devices?.epson), app.opt.devices?.lan !== false)
/** Richtet die gefundene TSE ein oder verbindet sie neu. PINs braucht nur, wer sie schon anderswo eingerichtet hat. */
export const tillEpson = (app: App, x: { host: string; port?: number; admin?: string; pin?: string }): Promise<TillState> => turn(app, async () => {
  app.company()
  const now = tseRow(app), host = x.host.trim(), port = x.port || EPSON_PORT, given = x.admin?.trim() && x.pin?.trim() ? { admin: x.admin.trim(), pin: x.pin.trim() } : undefined
  if (!/^[A-Za-z0-9.-]{1,253}$/.test(host)) throw new AppError('card_host')
  const found = await probeEpson({ host, port }, !!app.opt.devices?.epson), { serial } = found!
  if (found!.state === 'missing') throw new AppError('tse_missing')
  if (now && (now.provider !== 'epson' || now.info.serial !== serial)) throw new AppError('till_other_tse')
  tillForget(app); pause.delete(app)
  const old = now && app.setting('till_secrets') ? await access<EpsonAccess>(app).catch(() => undefined) : undefined
  const a: EpsonAccess = { kind: 'epson', host, port, device: found!.device, register: now?.register ?? newRegister(app), ...(old?.pin ? { pin: old.pin } : {}), ...(await readPins(app, serial)), ...given }, tse = epson(app, a), secret = () => keep(app, { kind: 'epson', host: a.host, port: a.port, device: a.device, register: a.register, pin: a.pin })
  try {
    if (now) {
      // Dieselbe TSE an einem anderen Anschluss. An einem fremden Rechner oder Drucker muss sie der Admin neu anmelden.
      if (!a.pin) throw new AppError('tse_need_pins')
      if (a.admin) await tse.join(a.admin); else await tse.hello().catch((e: unknown) => { throw e instanceof AppError && ['tse_client', 'tse_foreign', 'tse_pin', 'tse_pin_left'].includes(e.code) ? new AppError('tse_need_pins') : e })
      await secret(); loose.set(app, true); return tillState(app)
    }
    const info = await tse.setup((s) => writePins(app, serial, { puk: s.puk, admin: s.admin!, pin: s.pin! }))
    await secret()
    app.db.tx(() => { const row = app.db.run("INSERT INTO till_tse (provider, register, info, created_at) VALUES ('epson', ?, ?, ?)", a.register, JSON.stringify(info), new Date().toISOString()); app.db.audit('create', 'till_tse', row, { register: a.register, serial: info.serial, test: info.test }) })
    return tillState(app)
  } finally { tse.close() }
})
/** PIN-Blatt, solange der Nutzer es noch nicht abgehakt hat */
export async function tillPins(app: App): Promise<TillPins | null> { const t = tseRow(app), p = t && (await readPins(app, t.info.serial)); return p ? { ...p, serial: t.info.serial, certId: t.info.certId, register: t.register } : null }
/** Der Nutzer hat PUK und PINs auf Papier. Ab jetzt kennt das Programm nur noch die PIN für den täglichen Betrieb. */
export async function tillPinsDone(app: App): Promise<void> { const t = active(app); await writePins(app, t.info.serial); app.db.tx(() => app.db.audit('tse_pins', 'till_tse', t.id)) }
/** Nach drei falschen Admin-PINs hilft nur der PUK. Danach gibt es ein neues PIN-Blatt. */
export const tillUnblock = (app: App, puk: string): Promise<void> => turn(app, async () => { const t = active(app), e = (await client(app)) as Epson, a = await access<EpsonAccess>(app); if (t.provider !== 'epson') throw new AppError('till_off'); const admin = await e.unblock(puk.trim()); await writePins(app, t.info.serial, { puk: puk.trim(), admin, pin: a.pin! }) })
/** Nimmt die Kasse außer Betrieb. Alle Daten bleiben. Danach lässt sich eine neue TSE verbinden. */
export const tillRetire = (app: App): Promise<void> => turn(app, async () => {
  const t = active(app)
  if (last(app)) throw new AppError('till_close_first')
  app.db.tx(() => {
    app.db.run('UPDATE till_tse SET retired_at = ? WHERE id = ?', new Date().toISOString(), t.id); app.db.audit('retire', 'till_tse', t.id, { register: t.register })
    for (const k of ['till_secrets', 'till_ids', 'till_register']) app.db.run('DELETE FROM settings WHERE key = ?', k)
    app.db.run('DELETE FROM till_open'); const o = outage(app); if (o) app.db.run('UPDATE till_outages SET to_at = ? WHERE id = ?', new Date().toISOString(), o.id)
  })
  tillForget(app); carts.delete(app); loose.delete(app)
})
/** Prüft nach einem Ausfall sofort, ob die TSE wieder da ist */
export const tillRetry = (app: App): Promise<TillState> => turn(app, async () => { pause.delete(app); tillForget(app); await ask(app, (t) => t.info()); await catchUp(app); return tillState(app) })
/** Eine falsche PIN ist kein Ausfall der TSE. */
export const tseExport = (app: App, pin?: string): Promise<Uint8Array> => turn(app, async () => { const t = active(app); return t.provider === 'epson' ? (await client(app)).export(pin?.trim() || (await readPins(app, t.info.serial))?.admin) : ask(app, (x) => x.export()) })

// ---- Ansichten ----
export function tillState(app: App): TillState {
  const t = tseRow(app), o = outage(app), c = app.company(), l = lastClosing(app)
  return {
    ready: tillReady(app), register: t?.register ?? null, started: !t && !!app.setting('till_secrets'), pins: !!t && t.info.serial in pinRows(app), tse: t ? { serial: t.info.serial, certId: t.info.certId, test: t.info.test, since: t.since, device: t.provider === 'epson', until: t.info.until ?? null, expires: !!t.info.until && t.info.until <= addDays(localToday(), 90) } : null, cash: drawer(app), count: Number(app.db.get<{ n: number }>('SELECT count(*) n FROM till_receipts WHERE id > ?', l?.last_id ?? 0)!.n), stale: stale(app),
    outage: o ? { since: o.from_at, reason: o.reason } : null, closings: l?.id ?? 0, hasData: nextNr(app) > 1, personal: !corporate(c), expenses: app.prefs().modules.includes('expenses'), vatFree: c.smallBusiness,
  }
}
const TITLE: Partial<Record<BonKind, string>> = { abort: 'Abgebrochener Vorgang', opening: 'Anfangsbestand', cancel: 'Storno', return: 'Rückgabe' }
/** Kassenbelege eines Abschlusses oder, ohne Angabe, seit dem letzten Abschluss. Neueste zuerst. */
export function tillRows(app: App, closing?: number | null): TillRow[] {
  const c = closing ? app.db.get<{ first_id: number; last_id: number }>('SELECT first_id, last_id FROM till_closings WHERE id = ?', closing) : { first_id: (lastClosing(app)?.last_id ?? 0) + 1, last_id: Number.MAX_SAFE_INTEGER }
  if (!c) throw new AppError('not_found')
  const undone = new Set(all<{ ref_id: number }>(app, 'SELECT ref_id FROM till_receipts WHERE storno = 1').map((r) => r.ref_id))
  return receipts(app, c.first_id, c.last_id).reverse().map(({ nr, docId, bon: b, tse }) => ({ nr, kind: b.kind, at: b.end, text: b.number ? '' : b.lines[0]?.text ?? TITLE[b.kind] ?? '', gross: b.gross, cash: cashOf(b), docId, number: b.number ?? null, storno: !!b.storno, signed: !tse.error, undo: UNDO.has(b.kind) && !undone.has(nr), undone: undone.has(nr) }))
}
export function closing(app: App, nr: number): Closing {
  const r = app.db.get<{ id: number; first_id: number; last_id: number; created_at: string; day: string; cash: string; auto: number; data: string }>('SELECT * FROM till_closings WHERE id = ?', nr)
  if (!r) throw new AppError('not_found')
  const data = JSON.parse(r.data) as ClosingData
  return { nr: r.id, day: r.day, at: r.created_at, created: r.created_at, first: r.first_id, last: r.last_id, cash: r.cash, turnover: data.sums.turnover, auto: !!r.auto, difference: data.difference, data }
}
export const closings = (app: App, from?: string, to?: string): Closing[] => all<{ id: number }>(app, 'SELECT id FROM till_closings WHERE day BETWEEN ? AND ? ORDER BY id DESC', from ?? '0000', to ?? '9999').map((r) => closing(app, r.id))
export const tillClosings = (app: App): TillClosing[] => closings(app, addDays(localToday(), -800)).map(({ data: _d, created: _c, ...x }) => x)
export const outages = (app: App, from: string, to: string): { from: string; to: string | null; reason: string }[] => all<{ from_at: string; to_at: string | null; reason: string }>(app, 'SELECT from_at, to_at, reason FROM till_outages ORDER BY id').filter((o) => localDay(o.from_at) <= to && (!o.to_at || localDay(o.to_at) >= from)).map((o) => ({ from: o.from_at, to: o.to_at, reason: o.reason }))
/** Kennzeichnet einen Beleg für den Ausdruck ohne Rechnung, etwa eine Barzahlung zu einer Rechnung */
export const slipMark = (app: App, r: Receipt): TillMark => { const t = tseRows(app).find((x) => x.id === r.tse.tseId)!, s = r.tse; return { nr: r.nr, register: t.register, start: s.start ?? r.bon.start, end: s.end ?? r.bon.end, ...(s.error ? { outage: s.error } : { tx: s.tx, counter: s.counter, signature: s.signature, tse: t.info.serial, qr: s.qr }), ...(t.info.test ? { test: true } : {}), pays: r.bon.pays.map((p) => ({ name: p.name, amount: p.amount })) } }
