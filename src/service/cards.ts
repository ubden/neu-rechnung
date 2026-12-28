/**
 * Kartenzahlung am angeschlossenen Gerät. Der Auftrag steht in der Datenbank, bevor er hinausgeht. Erst wenn das Gerät bestätigt, entsteht der Beleg.
 * Reißt die Verbindung ab, fragt das Programm das Gerät nach dem Ausgang. Nur wenn auch das nichts bringt, entscheidet ein Mensch.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import type { CardNote, DocData } from '../core/types.ts'
import { cardLabel } from '../core/card.ts'
import { dec, localToday, m2 } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import { noteOf, type CardReply, type CardStep, type CardTerminal } from '../devices/card.ts'
import { search } from '../devices/find.ts'
import { SumUp, type SumUpAccess } from '../devices/sumup.ts'
import { Zvt, ZVT_PORTS } from '../devices/zvt.ts'
import { roll, rollSlip } from '../pdf/roll.ts'
import type { App } from './app.ts'
import { putPayment } from './entries.ts'
import { checkSale, returnAmount, saleCancel, saleDoc, saleResult, saleReturn, sellDoc } from './sale.ts'
import { cancelable, tillReady, tillResume, tillSettle } from './till.ts'
import type { CardDevice, CardFound, CardInput, CardOp } from './types.ts'

interface Device extends CardDevice { merchant?: string; reader?: string; /** Letzte bekannte Vorgangsnummer des Geräts */ trace?: string }
interface Secret { key?: string; password?: string }
type Task = { doc: DocData } | { docId: number; items?: { line: string; qty: string }[]; restock?: boolean }
type State = 'open' | 'approved' | 'unknown' | 'paid' | 'booked' | 'failed'
interface Row { id: number; kind: CardOp['kind']; provider: string; amount: string; state: State; task: string; sent: number; ref: string | null; result: string | null; reason: string | null; doc_id: number | null; till_receipt: number | null; created_at: string }
/** Was gerade läuft. `busy` heißt: Gerät oder Buchung arbeitet noch. */
interface Live { id: number; step: CardStep; stop: AbortController; busy: 'pay' | 'check' | 'book' | null; done: Promise<void> }

// ---- Gerät ----
const device = (app: App): Device | undefined => app.setting<Device>('card_device')
export function cardDevice(app: App): CardDevice | null { const d = device(app); return d ? { provider: d.provider, name: d.name, host: d.host, port: d.port, tid: d.tid, slips: d.slips, close: d.close } : null }
async function secret(app: App): Promise<Secret> {
  const s = app.setting<string>('card_secret')
  if (!s) return {}
  try { return JSON.parse(await app.opt.secrets.decrypt(s)) as Secret } catch { throw new AppError('card_reenter') }
}
const quick = (app: App) => !!app.opt.devices
const zvt = (app: App, d: { host?: string; port?: number; slips?: boolean }, password?: string) => new Zvt({ host: d.host!, port: d.port!, password, slips: d.slips, width: app.prefs().receiptPaper === 58 ? 32 : 40 }, quick(app) ? { connect: 800, idle: 2000 } : undefined)
const sumup = (app: App, a: SumUpAccess) => new SumUp(a, app.opt.fetch ?? ((u, i) => fetch(u, i)), app.opt.devices?.sumup)
async function terminal(app: App): Promise<CardTerminal> {
  const d = device(app), s = await secret(app)
  if (!d) throw new AppError('card_setup')
  if (d.provider === 'zvt') return zvt(app, d, s.password)
  if (!s.key) throw new AppError('card_reenter')
  return sumup(app, { key: s.key, merchant: d.merchant, reader: d.reader })
}
async function keep(app: App, d: Device, s: Secret): Promise<CardDevice> {
  const enc = s.key || s.password ? await app.opt.secrets.encrypt(JSON.stringify(s)) : undefined
  app.db.tx(() => {
    app.setSetting('card_device', d)
    if (enc) app.setSetting('card_secret', enc); else app.db.run("DELETE FROM settings WHERE key = 'card_secret'")
    app.db.audit('connect', 'card_device', d.tid ?? d.reader ?? null, { provider: d.provider })
  })
  return cardDevice(app)!
}
const idle = (app: App) => { if (cardPending(app)) throw new AppError('card_open') }
/** Sucht Kartengeräte auf diesem Rechner und im eigenen Netz */
export const cardFind = (app: App): Promise<CardFound[]> => search(app.opt.devices?.zvt ?? ZVT_PORTS, async (s): Promise<CardFound | undefined> => {
  try { const r = await new Zvt(s, { connect: 1500, idle: 4000 }).state(); return r.need === 'offline' ? undefined : { ...s, tid: r.tid } } catch (e) { return e instanceof AppError && e.code === 'card_declined' ? { ...s } : undefined }
}, app.opt.devices?.lan !== false)
export async function cardConnect(app: App, x: { host: string; port: number; password?: string }): Promise<CardDevice> {
  const host = x.host.trim(), port = Number(x.port) || ZVT_PORTS[0]
  if (!/^[\w.:-]{1,100}$/.test(host) || port < 1 || port > 65535) throw new AppError('card_host')
  idle(app)
  const old = device(app), password = x.password?.replace(/\D/g, '') || undefined, r = await zvt(app, { host, port }, password).state()
  if (r.need === 'offline') throw new AppError('card_offline')
  return keep(app, { provider: 'zvt', name: '', host, port, tid: r.tid, slips: old?.slips ?? false, close: old?.close ?? true }, password ? { password } : {})
}
export async function cardConnectSumUp(app: App, key: string, code: string): Promise<CardDevice> {
  idle(app)
  const k = key.trim() || (await secret(app).catch((): Secret => ({}))).key
  if (!k) throw new AppError('card_key')
  const a = await sumup(app, { key: k }).connect(code)
  return keep(app, { provider: 'sumup', name: a.name ?? 'SumUp', merchant: a.merchant, reader: a.reader, slips: false, close: false }, { key: k })
}
export function cardSet(app: App, x: { slips?: boolean; close?: boolean }): CardDevice { const d = device(app); if (!d) throw new AppError('card_setup'); app.db.tx(() => { app.setSetting('card_device', { ...d, ...x }); app.db.audit('update', 'card_device', null, x) }); return cardDevice(app)! }
export function cardOff(app: App): void { idle(app); app.db.tx(() => { app.db.run("DELETE FROM settings WHERE key IN ('card_device', 'card_secret')"); app.db.audit('disconnect', 'card_device', null) }) }
/** Ist das Gerät bereit? */
export const cardTest = async (app: App) => (await terminal(app)).state()
/** Kassenschnitt am Gerät. Er darf den Tagesabschluss nie aufhalten und läuft deshalb für sich. */
export async function cardClose(app: App, auto = false): Promise<boolean> {
  const d = device(app)
  if (d?.provider !== 'zvt' || (auto && !d.close) || cardPending(app)) return false
  await (await terminal(app)).close?.(); return true
}

// ---- Ablage ----
const COLS = 'id, kind, provider, amount, state, task, sent, ref, result, reason, doc_id, till_receipt, created_at'
const row = (app: App, id: number): Row => { const r = app.db.get<Row & Record<string, never>>(`SELECT ${COLS} FROM card_ops WHERE id = ?`, id); if (!r) throw new AppError('not_found'); return r }
function put(app: App, id: number, x: { state?: State; sent?: number; ref?: string; result?: CardReply; reason?: string | null; doc?: number; till?: number }): void {
  const end = x.state === 'booked' || x.state === 'failed'
  // Der Warenkorb steht danach im Beleg oder wurde nicht verkauft. In beiden Fällen braucht ihn hier niemand mehr.
  app.db.run(`UPDATE card_ops SET state = coalesce(?, state), sent = coalesce(?, sent), ref = coalesce(?, ref), result = coalesce(?, result), reason = ?, doc_id = coalesce(?, doc_id), till_receipt = coalesce(?, till_receipt), updated_at = ?${end ? ", task = '{}'" : ''} WHERE id = ?`, x.state ?? null, x.sent ?? null, x.ref ?? null, x.result ? JSON.stringify(x.result) : null, x.reason ?? null, x.doc ?? null, x.till ?? null, new Date().toISOString(), id)
}
const live = new WeakMap<App, Live>()
const running = (app: App, id: number): Live | undefined => { const l = live.get(app); return l?.id === id && l.busy ? l : undefined }
const fail = (app: App, id: number, reason: string): void => app.db.tx(() => { put(app, id, { state: 'failed', reason }); app.db.audit('card_failed', 'card_op', id, { reason }) })
function paid(app: App, id: number, r: CardReply): void {
  const d = device(app)
  app.db.tx(() => { put(app, id, { state: 'paid', result: r }); app.db.audit('card_paid', 'card_op', id, { amount: row(app, id).amount, trace: r.trace, ref: r.ref }); if (d && r.trace) app.setSetting('card_device', { ...d, trace: r.trace }) })
}
/** Ein Vorgang, der noch nicht erledigt ist. Nach einem Neustart wird hier klar, ob schon etwas unterwegs war. */
export function cardPending(app: App): CardOp | null {
  const r = app.db.get<{ id: number; state: State; sent: number }>("SELECT id, state, sent FROM card_ops WHERE state NOT IN ('booked','failed')")
  if (!r) return null
  if ((r.state === 'open' || r.state === 'approved') && !running(app, r.id)) { if (!r.sent) { fail(app, r.id, 'card_offline'); return null } put(app, r.id, { state: 'unknown' }) }
  return cardOp(app, r.id)
}
export function cardOp(app: App, id: number): CardOp {
  const r = row(app, id), l = running(app, id), c = r.result ? (JSON.parse(r.result) as CardReply) : undefined
  return {
    id, kind: r.kind, amount: r.amount, step: l?.step ?? 'wait', reason: r.reason, docId: r.doc_id, nr: r.till_receipt, stop: l?.busy === 'pay' && !l.stop.signal.aborted && l.step !== 'remove' && r.state === 'open',
    state: r.state === 'booked' ? 'done' : r.state === 'failed' ? 'failed' : r.state === 'unknown' ? (l ? 'check' : 'ask') : r.state === 'paid' ? (l ? 'book' : 'stuck') : 'run',
    card: c?.brand || c?.pan ? cardLabel(c) : '', sign: !!c?.sign?.length, slip: !!c?.slip?.length, sale: r.state === 'booked' && r.doc_id !== null && (r.kind === 'sale' || r.kind === 'return') ? saleResult(app, r.doc_id, true) : null,
  }
}

// ---- Ablauf ----
/** Die Zahlung, die jetzt zurückgeht */
const original = (app: App, docId: number, provider: string): CardReply | undefined => { const r = app.db.get<{ result: string }>("SELECT result FROM card_ops WHERE doc_id = ? AND kind IN ('sale','settle') AND state = 'booked' AND provider = ? ORDER BY id DESC LIMIT 1", docId, provider); return r?.result ? (JSON.parse(r.result) as CardReply) : undefined }
/** Kann das Gerät diese Zahlung zurückgeben? SumUp braucht dafür den ursprünglichen Vorgang. */
export const cardCan = (app: App, docId: number): boolean => { const d = device(app); return !!d && (d.provider === 'zvt' || !!original(app, docId, d.provider)?.ref) }
function plan(app: App, x: CardInput): { task: Task; amount: string } {
  if (x.kind === 'sale') {
    const doc = checkSale(saleDoc(app, { ...x.sale, pay: 'card' })), errors = app.check(doc).issues.filter((i) => i.severity === 'error')
    // Was den Beleg verhindern würde, muss vor der Zahlung auffallen.
    if (errors.length) throw new AppError('check_failed', errors)
    return { task: { doc }, amount: app.check(doc).totals.gross }
  }
  if (x.kind === 'settle') {
    const d = app.getDoc(x.docId), a = dec(x.amount)
    if (d.status !== 'final') throw new AppError('not_final')
    if (a.lte(0)) throw new AppError('amount_zero')
    if (a.gt(dec(d.open))) throw new AppError('card_over')
    return { task: { docId: x.docId }, amount: m2(a) }
  }
  const back = dec(x.kind === 'cancel' ? cancelable(app, x.docId).at : returnAmount(app, x.docId, x.items))
  if (back.lte(0)) throw new AppError('amount_zero')
  return { task: x.kind === 'cancel' ? { docId: x.docId } : { docId: x.docId, items: x.items, restock: x.restock }, amount: m2(back.neg()) }
}
/** Schickt den Betrag ans Gerät und kommt gleich zurück. Wie es weitergeht, zeigt `cardOp`. */
export async function cardStart(app: App, x: CardInput): Promise<CardOp> {
  idle(app)
  const t = await terminal(app), d = device(app)!, { task, amount } = plan(app, x)
  const id = app.db.tx(() => { const now = new Date().toISOString(), n = app.db.run("INSERT INTO card_ops (kind, provider, amount, state, task, created_at, updated_at) VALUES (?,?,?,'open',?,?,?)", x.kind, d.provider, amount, JSON.stringify(task), now, now); app.db.audit('create', 'card_op', n, { kind: x.kind, amount }); return n })
  const l: Live = { id, step: 'connect', stop: new AbortController(), busy: 'pay', done: Promise.resolve() }
  live.set(app, l); l.done = go(app, l, async () => {
    const hooks = { step: (s: CardStep) => { l.step = s }, sent: (ref?: string) => put(app, id, { sent: 1, ref }), approved: (r: CardReply) => put(app, id, { state: 'approved', result: r }), signal: l.stop.signal }, a = m2(dec(amount).abs())
    try {
      if (dec(amount).gt(0)) paid(app, id, await t.pay(a, hooks))
      else { const was = original(app, (task as { docId: number }).docId, d.provider); paid(app, id, await t.refund(a, was, !!was?.amount && dec(was.amount).eq(a), hooks)) }
    } catch (e) {
      const known = e instanceof AppError ? e : undefined
      if (known?.code !== 'card_lost' && (known || !row(app, id).sent)) { fail(app, id, known?.code === 'card_declined' ? String(known.detail) : known?.code ?? 'card_offline'); return }
      put(app, id, { state: 'unknown' }); await clear(app, l, t)
    }
  })
  return cardOp(app, id)
}
/** Führt einen Schritt im Hintergrund aus und bucht, sobald die Zahlung feststeht. */
async function go(app: App, l: Live, fn: () => Promise<void>): Promise<void> {
  try { await fn(); if (row(app, l.id).state === 'paid') { l.busy = 'book'; await book(app, l.id) } }
  catch { /* Die Zeile in der Datenbank sagt, was offen ist, auch wenn das Programm gerade schließt. */ }
  finally { l.busy = null }
}
/** Fragt das Gerät, wie ein abgerissener Vorgang ausging. SumUp weiß es erst nach ein paar Minuten sicher. */
async function clear(app: App, l: Live, t: CardTerminal): Promise<void> {
  l.busy = 'check'
  const r = row(app, l.id), cloud = r.provider === 'sumup', waits = quick(app) ? [0, 50, 300, 900] : cloud ? Array.from({ length: 40 }, (_, i) => (i ? 5000 : 1000)) : [800, 2500, 5000, 9000]
  for (const ms of waits) {
    await sleep(ms)
    if (row(app, l.id).state !== 'unknown') return
    const v = await t.check({ amount: r.amount, started: Date.parse(r.created_at), ref: row(app, l.id).ref ?? undefined, reply: r.result ? (JSON.parse(r.result) as CardReply) : undefined, before: cloud ? undefined : device(app)?.trace }).catch(() => undefined)
    if (row(app, l.id).state !== 'unknown') return
    if (v?.is === 'paid') { paid(app, l.id, { ...(r.result ? (JSON.parse(r.result) as CardReply) : { ok: true, code: '' }), ...v.reply }); return }
    if (v?.is === 'not') { fail(app, l.id, 'not_paid'); return }
    // Das Gerät hat geantwortet und weiß es nicht. Weiteres Fragen ändert daran nichts.
    if (v && !cloud) return
  }
}
/** Bricht ab, solange die Karte noch nicht belastet ist */
export function cardStop(app: App, id: number): CardOp { const l = running(app, id); if (l?.busy === 'pay') l.stop.abort(); return cardOp(app, id) }
const resume = (app: App, id: number, busy: 'check' | 'book', fn: (l: Live) => Promise<void>): CardOp => { const l: Live = { id, step: 'wait', stop: new AbortController(), busy, done: Promise.resolve() }; live.set(app, l); l.done = go(app, l, () => fn(l)); return cardOp(app, id) }
export async function cardCheck(app: App, id: number): Promise<CardOp> {
  const t = await terminal(app)
  if (running(app, id) || row(app, id).state !== 'unknown') return cardOp(app, id)
  return resume(app, id, 'check', (l) => clear(app, l, t))
}
/** Der Verkäufer hat am Gerät nachgesehen. Bei `stuck` heißt `false`: Der Betrag wurde dort zurückgegeben. */
export function cardAnswer(app: App, id: number, ok: boolean): CardOp {
  const r = row(app, id), l = running(app, id)
  if (r.state === 'paid' && !l) { if (ok) return resume(app, id, 'book', async () => undefined); fail(app, id, 'given_back'); return cardOp(app, id) }
  if (r.state !== 'unknown') return cardOp(app, id)
  app.db.tx(() => app.db.audit('card_answer', 'card_op', id, { paid: ok }))
  if (!ok) { fail(app, id, 'not_paid'); return cardOp(app, id) }
  paid(app, id, r.result ? (JSON.parse(r.result) as CardReply) : { ok: true, code: 'manual' })
  return resume(app, id, 'book', async () => undefined)
}
/** Schreibt den Beleg. Ein zweiter Versuch nach einem Absturz findet, was schon da ist. */
async function book(app: App, id: number): Promise<void> {
  const r = row(app, id), c = JSON.parse(r.result!) as CardReply, note: CardNote = { ...noteOf(c), op: id }, task = JSON.parse(r.task) as Task, done = (x: { doc?: number; till?: number }) => { put(app, id, { state: 'booked', ...x }); app.db.audit('card_booked', 'card_op', id, x) }
  try {
    if (tillReady(app)) await tillResume(app)
    const doc = app.db.get<{ id: number }>("SELECT id FROM documents WHERE status = 'final' AND json_extract(data, '$.card.op') = ?", id), nr = app.db.get<{ id: number }>("SELECT id FROM till_receipts WHERE doc_id IS NULL AND json_extract(data, '$.card.op') = ?", id)
    if (doc || nr) { app.db.tx(() => done({ doc: doc?.id ?? (task as { docId: number }).docId, till: nr?.id })); return }
    if ('doc' in task) {
      const day = task.doc.date, now = localToday(), s = await sellDoc(app, { ...task.doc, card: note, ...(day === now ? {} : { date: now, serviceDate: day, paidOn: day }) }, 'card'); app.db.tx(() => done({ doc: s.id }))
    } else if (r.kind === 'settle') {
      if (tillReady(app)) { const till = await tillSettle(app, task.docId, r.amount, note); app.db.tx(() => done({ doc: task.docId, till })) }
      else app.db.tx(() => { putPayment(app, { docId: task.docId, date: localToday(), amount: r.amount, type: 'payment', note: cardLabel(note) }); done({ doc: task.docId }) })
    } else if (r.kind === 'cancel') { const n = await saleCancel(app, task.docId, note); app.db.tx(() => done({ doc: n })) }
    else { const s = await saleReturn(app, task.docId, task.items!, { restock: !!task.restock, refund: true, how: 'card' }, note); app.db.tx(() => done({ doc: s.id })) }
  } catch (e) { put(app, id, { reason: e instanceof AppError ? e.code : 'unexpected' }) }
}
/** Wartet, bis der laufende Vorgang steht. Nur für Tests und das Beenden des Programms. */
export const cardIdle = async (app: App): Promise<void> => { await live.get(app)?.done }

/** Beleg des Geräts als Bon. `merchant` ist der Händlerbeleg, auf dem der Kunde unterschreibt. */
export async function cardSlip(app: App, id: number, merchant: boolean): Promise<{ name: string; bytes: Uint8Array }> {
  const c = JSON.parse(row(app, id).result ?? '{}') as Partial<CardReply>, lines = merchant ? c.sign : c.slip
  if (!lines?.length) throw new AppError('not_found')
  return { name: `Kartenbeleg_${id}.pdf`, bytes: await roll({ paper: app.prefs().receiptPaper, title: `Kartenbeleg ${id}`, author: app.company().name, fontsDir: app.opt.fontsDir }, (x) => { rollSlip(x, lines) }) }
}
