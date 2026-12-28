/**
 * Kontoabruf über FinTS. Er ist aus, bis ihn jemand in den Einstellungen einschaltet und seine eigene Registrierungsnummer einträgt.
 * Die Umsätze gehen durch dasselbe Einlesen wie Dateien. Eine falsche PIN wird nie von selbst ein zweites Mal geschickt, sonst sperrt die Bank den Zugang.
 */
import { randomBytes } from 'node:crypto'
import { bankGuess, blzOfIban } from '../bank/address.ts'
import type { BankAnswer, Talk } from '../bank/fints.ts'
import type { BankingInformation, FinTSClient } from 'lib-fints'
import { bankOf } from '../core/accounts.ts'
import { addDays, localToday } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import { cleanIban, isIban } from '../core/ids.ts'
import { accountFromFile, accounts, byKey } from './accounts.ts'
import { VERSION, type App } from './app.ts'
import { importBank } from './bank.ts'
import type { BankImportResult, FintsDone, FintsInput, FintsLink, FintsState, FintsStep } from './types.ts'
import { zip } from './zip.ts'

interface Link extends Omit<FintsLink, 'saved'> { url: string; blz: string; method?: number; media?: string; /** Vorher fragt der tägliche Abruf nicht wieder an */ next?: string }
interface Store { on: boolean; product?: string; links: Link[] }
const read = (app: App): Store => app.setting<Store>('fints') ?? { on: false, links: [] }
const write = (app: App, s: Store): void => app.setSetting('fints', s)
const find = (app: App, id: string): Link => { const l = read(app).links.find((x) => x.id === id); if (!l) throw new AppError('fints_gone'); return l }
const note = (app: App, id: string, x: Partial<Link>): void => { const s = read(app); if (s.links.some((l) => l.id === id)) write(app, { ...s, links: s.links.map((l) => (l.id === id ? { ...l, ...x } : l)) }) }
const forget = (app: App, ...keys: string[]): void => { for (const k of keys) app.db.run('DELETE FROM settings WHERE key = ?', k) }
const pinKey = (id: string) => `fints_${id}_pin`, infoKey = (id: string) => `fints_${id}_info`
const net = (app: App): typeof fetch => (app.opt.fetch ?? fetch) as typeof fetch
const now = () => new Date().toISOString(), later = (hours: number) => new Date(Date.now() + hours * 3600_000).toISOString()

/** Eingeschaltet und mit Nummer. Ohne beides taucht der Abruf nirgends auf. */
export const fintsReady = (app: App): boolean => { const s = read(app); return s.on && !!s.product }
export function fintsState(app: App): FintsState {
  const s = read(app)
  return { on: s.on, ready: s.on && !!s.product, number: s.product ? `…${s.product.slice(-4)}` : null, links: s.links.map(({ id, bank, login, accounts, methodName, lastOk, error }) => ({ id, bank, login, accounts, methodName, lastOk, error, saved: !!app.setting(pinKey(id)) })) }
}
export function fintsOn(app: App, on: boolean): FintsState {
  const s = read(app)
  if (s.on === on) return fintsState(app)
  if (!on) stopAll(app)
  app.db.tx(() => {
    // Ausschalten trennt die Banken. Die Nummer bleibt, damit niemand sie später noch einmal suchen muss.
    if (!on) for (const l of s.links) forget(app, pinKey(l.id), infoKey(l.id))
    write(app, { ...s, on, links: on ? s.links : [] }); app.db.audit('update', 'fints', null, { on })
  })
  return fintsState(app)
}
/** Die Registrierungsnummer, die der Nutzer von der Deutschen Kreditwirtschaft bekommen hat */
export function fintsNumber(app: App, raw: string): FintsState {
  const product = raw.replace(/[\s-]/g, '').toUpperCase()
  if (product && !/^[0-9A-Z]{10,25}$/.test(product)) throw new AppError('fints_number')
  app.db.tx(() => { write(app, { ...read(app), product: product || undefined }); app.db.audit('update', 'fints', null, { number: product ? `…${product.slice(-4)}` : null }) })
  return fintsState(app)
}
/** Nur verschlüsselte Adressen, denn die Nachricht enthält die PIN. Beim Testen ist auch die nachgebaute Bank auf diesem Rechner erlaubt. */
function address(app: App, raw: string): string {
  const s = raw.trim(), text = /^[a-z]+:\/\//i.test(s) ? s : `https://${s}`
  let u: URL; try { u = new URL(text) } catch { throw new AppError('fints_url') }
  if (app.opt.bankUrl && text === app.opt.bankUrl) return text
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.')) throw new AppError('fints_url')
  u.hash = ''
  // Beim Entwickeln geht nichts an eine echte Bank, auch wenn deren Adresse vorgegeben ist.
  return app.opt.bankUrl ?? u.href
}

// ---- Gespräche mit der Bank ----
interface Run { id: string; /** Um welche Verbindung es geht. Bei einer neuen steht das erst nach der Anmeldung fest. */ who: { key: string }; talk: Talk<FintsDone>; last?: FintsStep; /** Vorher wäre die nächste Nachfrage zu früh */ until: number; dies: number; busy: boolean }
/** Laufende Gespräche. Sie stehen nur im Speicher, denn darin steckt die PIN. */
const runs = new WeakMap<App, Map<string, Run>>()
const of = (app: App): Map<string, Run> => {
  let m = runs.get(app); if (!m) runs.set(app, (m = new Map()))
  for (const [id, r] of m) if (!r.busy && r.dies < Date.now()) { m.delete(id); void r.talk.return(undefined as never) }
  return m
}
const stopAll = (app: App): void => { const m = of(app); for (const r of m.values()) void r.talk.return(undefined as never); m.clear() }
export function fintsStop(app: App, id: string): void { const m = of(app), r = m.get(id); if (r) { m.delete(id); void r.talk.return(undefined as never) } }

/** Hält fest, warum es nicht ging. Nach einer falschen PIN ist die gespeicherte weg. */
function failed(app: App, key: string, e: unknown): never {
  const x = e instanceof AppError ? e : new AppError('fints_reply')
  if (read(app).links.some((l) => l.id === key)) app.db.tx(() => {
    if (x.code === 'fints_pin' || x.code === 'fints_locked') forget(app, pinKey(key))
    note(app, key, { error: { code: x.code, ...(typeof x.detail === 'string' ? { detail: x.detail } : {}) } })
  })
  throw x
}
async function step(app: App, r: Run, answer?: BankAnswer): Promise<FintsStep> {
  if (r.busy) throw new AppError('fints_busy')
  r.busy = true
  try {
    const x = await r.talk.next(answer)
    if (x.done) { of(app).delete(r.id); return { ask: 'done', ...x.value } }
    r.until = Date.now() + (x.value.ask === 'app' ? x.value.wait * 1000 : 0); r.dies = Date.now() + 10 * 60_000
    return (r.last = { ...x.value, run: r.id })
  } catch (e) { of(app).delete(r.id); return failed(app, r.who.key, e) } finally { r.busy = false }
}
async function begin(app: App, who: Run['who'], talk: Talk<FintsDone>): Promise<FintsStep> {
  const m = of(app)
  for (const r of m.values()) if (r.who.key === who.key) { if (r.busy) throw new AppError('fints_busy'); m.delete(r.id); void r.talk.return(undefined as never) }
  const r: Run = { id: randomBytes(12).toString('hex'), who, talk, until: 0, dies: Date.now() + 10 * 60_000, busy: false }
  m.set(r.id, r); return step(app, r)
}
/** Antwortet auf die Frage der Bank. Zu frühe Nachfragen nach einer Freigabe erreichen die Bank nicht, sonst bräche sie ab. */
export async function fintsAnswer(app: App, id: string, answer: BankAnswer = {}): Promise<FintsStep> {
  const r = of(app).get(id)
  if (!r?.last) throw new AppError('fints_expired')
  if (r.last.ask === 'app' && Date.now() < r.until) return { ...r.last, wait: Math.ceil((r.until - Date.now()) / 1000) }
  return step(app, r, answer)
}

async function* login(app: App, l: Pick<Link, 'url' | 'blz' | 'login' | 'method' | 'media'>, pin: string, info?: BankingInformation): Talk<FinTSClient> {
  const { product } = read(app), { bankLogin } = await import('../bank/fints.ts')
  if (!product) throw new AppError('fints_number')
  return yield* bankLogin({ product, version: VERSION.slice(0, 5), url: l.url, blz: l.blz, login: l.login, pin, info, method: l.method, media: l.media }, net(app))
}
const learned = (c: FinTSClient) => ({ method: c.config.selectedTanMethod?.id, methodName: c.config.selectedTanMethod?.name ?? '', media: c.config.tanMediaName })
/** Holt die Umsätze aller gewählten Konten und liest sie ein wie eine Datei. */
async function* load(app: App, id: string, c: FinTSClient, pin: string, keep: boolean): Talk<FintsDone> {
  const { bankLeave } = await import('../bank/fints.ts')
  try { return yield* fetchAll(app, id, c, pin, keep) } finally { await bankLeave(c) }
}
async function* fetchAll(app: App, id: string, c: FinTSClient, pin: string, keep: boolean): Talk<FintsDone> {
  const { bankAccounts, bankDays, bankStatements } = await import('../bank/fints.ts'), out: BankImportResult[] = [], today = localToday(), found = bankAccounts(c)
  // Was die Bank über Konten und Verfahren gesagt hat, spart beim nächsten Mal Nachrichten. Ein neues Konto steht hier zuerst, eingeschaltet wird es nicht von selbst.
  const save = () => { app.setSetting(infoKey(id), c.config.bankingInformation); const old = find(app, id).accounts; note(app, id, { ...learned(c), accounts: [...old.map((a) => ({ ...a, name: found.find((f) => f.iban === a.iban)?.name ?? a.name })), ...found.filter((f) => !old.some((a) => a.iban === f.iban)).map((f) => ({ iban: f.iban, name: f.name, on: false }))] }) }
  const sealed = keep ? await app.opt.secrets.encrypt(pin) : null
  app.db.tx(() => { save(); if (sealed) { app.setSetting(pinKey(id), sealed); app.db.audit('update', 'fints', id, { pin: true }) } })
  let gap: string | undefined
  for (const { iban } of find(app, id).accounts.filter((a) => a.on)) {
    const f = found.find((x) => x.iban === iban); if (!f) throw new AppError('fints_account', iban.slice(-4))
    const last = app.db.get<{ d: string | null }>('SELECT max(date) d FROM bank_tx WHERE account = ?', iban)?.d, first = addDays(today, -bankDays(c, iban)), want = last ? addDays(last, -10) : addDays(today, -30), from = want < first ? first : want
    const docs = yield* bankStatements(c, iban, from)
    // Jemand hat die Bank inzwischen getrennt oder das Konto ausgeschaltet.
    if (!find(app, id).accounts.some((a) => a.iban === iban && a.on)) continue
    if (last && last < first && (!gap || first > gap)) gap = first
    app.db.tx(() => { accountFromFile(app, { key: iban, bic: f.bic || undefined, bankName: find(app, id).bank || undefined, holder: f.holder || undefined }) })
    if (!docs.length) continue
    const name = `FinTS ${iban.slice(-4)} ${today}`
    out.push(...await importBank(app, [docs.length === 1 ? { name: `${name}${/\.\w+$/.exec(docs[0].name)![0]}`, bytes: docs[0].bytes } : { name: `${name}.zip`, bytes: zip(docs.map((d) => ({ name: d.name, data: d.bytes }))) }], byKey(accounts(app), iban)?.id))
  }
  const bad = out.find((x) => x.error); if (bad) throw new AppError('fints_reply')
  app.db.tx(() => { save(); note(app, id, { lastOk: now(), error: null, next: later(20) }) })
  const sum = (k: 'added' | 'known' | 'pending' | 'foreign') => out.reduce((n, x) => n + x[k], 0), l = find(app, id)
  return { link: id, bank: l.bank, added: sum('added'), known: sum('known'), pending: sum('pending'), foreign: sum('foreign'), none: !l.accounts.some((a) => a.on), ...(gap ? { gap } : {}) }
}

/** Verbindet eine Bank und holt gleich die ersten Umsätze. Gemerkt wird sie erst, wenn die Anmeldung gelungen ist. */
export async function fintsConnect(app: App, x: FintsInput): Promise<FintsStep> {
  if (!fintsReady(app)) throw new AppError('fints_number')
  const iban = cleanIban(x.iban), blz = blzOfIban(iban), user = x.login.trim(), pin = x.pin
  if (!blz) throw new AppError('account_iban')
  if (!user || !pin) throw new AppError('fints_fields')
  const url = address(app, x.url || bankGuess(iban).url), same = read(app).links.find((l) => l.blz === blz && l.login === user)
  const who = { key: same?.id ?? `${blz}/${user}` }
  return begin(app, who, (async function* (): Talk<FintsDone> {
    const c = yield* login(app, { url, blz, login: user }, pin), { bankAccounts, bankLeave } = await import('../bank/fints.ts'), found = bankAccounts(c)
    if (!found.length) { await bankLeave(c); throw new AppError('fints_accounts') }
    const s = read(app), id = same?.id ?? `b${s.links.reduce((m, l) => Math.max(m, Number(l.id.slice(1)) || 0), 0) + 1}`, own = new Set(accounts(app).filter((a) => !a.off && a.iban).map((a) => a.iban!)), bank = bankOf(iban) || c.config.bankingInformation.bpd?.bankName?.trim().slice(0, 60) || 'Bank'
    // Eingeschaltet ist nur, was schon als Firmenkonto bekannt ist. Private Konten derselben Anmeldung bleiben draußen.
    const list = found.map((f) => ({ iban: f.iban, name: f.name, on: f.iban === iban || own.has(f.iban) }))
    app.db.tx(() => {
      const now = read(app), link: Link = { id, bank, login: user, url, blz, accounts: list, ...learned(c), lastOk: null, error: null }
      write(app, { ...now, links: [...now.links.filter((l) => l.id !== id), link] }); app.db.audit(same ? 'update' : 'create', 'fints', id, { bank, host: new URL(url).host, accounts: list.filter((a) => a.on).map((a) => a.iban) })
    })
    who.key = id
    return yield* load(app, id, c, pin, x.keep)
  })())
}
async function savedPin(app: App, id: string): Promise<string | null> {
  const e = app.setting<string>(pinKey(id)); if (!e) return null
  try { return await app.opt.secrets.decrypt(e) } catch { app.db.tx(() => { forget(app, pinKey(id)) }); throw new AppError('fints_reenter') }
}
/** Holt neue Umsätze. Ohne gespeicherte PIN muss sie dabei sein. `keep` merkt sie sich für den täglichen Abruf. */
export async function fintsFetch(app: App, id: string, x?: { pin: string; keep?: boolean } | null): Promise<FintsStep> {
  if (!fintsReady(app)) throw new AppError('fints_number')
  const l = find(app, id), pin = x?.pin || await savedPin(app, id)
  if (!pin) throw new AppError('fints_need_pin')
  const info = app.setting<BankingInformation>(infoKey(id))
  return begin(app, { key: id }, (async function* (): Talk<FintsDone> { return yield* load(app, id, yield* login(app, l, pin, info), pin, !!x?.keep) })())
}

// ---- Einstellungen einer Verbindung ----
export function fintsAccount(app: App, id: string, iban: string, on: boolean): FintsState {
  const l = find(app, id); if (!l.accounts.some((a) => a.iban === iban && isIban(iban))) throw new AppError('not_found')
  app.db.tx(() => { note(app, id, { accounts: l.accounts.map((a) => (a.iban === iban ? { ...a, on } : a)) }); app.db.audit('update', 'fints', id, { iban, on }) })
  return fintsState(app)
}
/** Löscht die gespeicherte PIN. Damit endet auch der tägliche Abruf. */
export function fintsForget(app: App, id: string): FintsState { find(app, id); app.db.tx(() => { forget(app, pinKey(id)); app.db.audit('update', 'fints', id, { pin: false }) }); return fintsState(app) }
/** Trennt die Bank. Eingelesene Umsätze bleiben. */
export function fintsOff(app: App, id: string): FintsState {
  const l = find(app, id)
  for (const r of [...of(app).values()]) if (r.who.key === id) fintsStop(app, r.id)
  app.db.tx(() => { const s = read(app); write(app, { ...s, links: s.links.filter((x) => x.id !== id) }); forget(app, pinKey(id), infoKey(id)); app.db.audit('delete', 'fints', id, { bank: l.bank }) })
  return fintsState(app)
}

/** Fehler, nach denen der tägliche Abruf es später noch einmal versuchen darf. Alle anderen brauchen erst einen Menschen. */
const PASSING = new Set(['fints_offline', 'fints_down', 'fints_reply', 'fints_busy'])
/** Täglicher Abruf für Banken mit gespeicherter PIN. Verlangt die Bank eine Freigabe, bricht er ab und meldet sich, statt jemanden mit unerwarteten Anfragen zu wecken. `null`: Es war nichts fällig. */
export async function fintsDaily(app: App): Promise<number | null> {
  if (!fintsReady(app) || !app.prefs().modules.includes('bank')) return null
  let added: number | null = null
  for (const l of read(app).links) {
    if (!app.setting(pinKey(l.id)) || (l.error && !PASSING.has(l.error.code)) || (l.next && l.next > now()) || [...of(app).values()].some((r) => r.who.key === l.id)) continue
    // Steht schon vor dem Versuch fest, damit auch nach einem Absturz nicht ständig angefragt wird.
    note(app, l.id, { next: later(6) }); added ??= 0
    try {
      const r = await fintsFetch(app, l.id)
      if (r.ask === 'done') added += r.added
      else { fintsStop(app, r.run); note(app, l.id, { error: { code: 'fints_ask' } }) }
    } catch (e) {
      const code = e instanceof AppError ? e.code : ''
      if (code === 'fints_reenter') note(app, l.id, { error: { code } })
      if (code === 'fints_offline') note(app, l.id, { next: later(0.5) })
    }
  }
  return added
}
/** Für Hinweise außerhalb der Bankseite: eine Verbindung, die einen Menschen braucht */
export const fintsFault = (app: App): string | null => (fintsReady(app) ? read(app).links.find((x) => x.error && !PASSING.has(x.error.code))?.bank ?? null : null)
