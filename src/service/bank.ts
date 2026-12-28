import type Big from 'big.js'
import type { DocData } from '../core/types.ts'
import { readBankFile, type RawTx } from '../bank/read.ts'
import { addDays, dec, m2, r2, taxIn } from '../core/calc.ts'
import { bareName, category, fold, guessCategory, type CategoryId } from '../core/categories.ts'
import { DOC_TYPES } from '../core/doctypes.ts'
import { AppError } from '../core/errors.ts'
import { cleanIban } from '../core/ids.ts'
import { accountKey, accountLabel, PRIVATE } from '../core/accounts.ts'
import { guessVat } from '../core/vat.ts'
import { sha256 } from '../db/db.ts'
import { accountFromFile, accounts, activeAccounts, byKey, knownAccount, mainId } from './accounts.ts'
import type { App } from './app.ts'
import { isClosed } from './closing.ts'
import { cashFromBank, cashOn, cashUnbank, isCashTx } from './cashbook.ts'
import { tillReady } from './till.ts'
import { again, dropPayment, entrySign, lately, learned, listEntries, livePays, putPayment, removeEntry, suppliers, writeEntry, type Pay } from './entries.ts'
import type { BankChoices, BankCreate, BankImportResult, BankItem, BankRow, BankState, BankSuggestion, BankTarget, Supplier } from './types.ts'

interface Tx extends RawTx { id: number; import_id: number }
const docSign = (kind: string): 1 | -1 => (kind === 'self_billing' ? -1 : 1)

// ---- Einlesen ----
const words = (t: RawTx) => new Set(fold(`${t.name} ${t.purpose} ${t.ref}`).split(/[^a-z0-9]+/).filter((w) => w.length > 2))
/** Wie ähnlich zwei Umsätze beschrieben sind. Dasselbe Konto kann einmal als CSV und einmal als CAMT kommen. */
function alike(a: RawTx, b: RawTx): number {
  if (a.ref && a.ref === b.ref) return 1
  const x = words(a), y = words(b)
  if (!x.size || !y.size) return x.size === y.size ? 1 : 0.5
  let same = 0; for (const w of x) if (y.has(w)) same++
  return same / Math.min(x.size, y.size)
}
/** Nennt die Datei kein Konto, verraten es oft die Umsätze: Sie überschneiden sich mit denen, die von dort schon da sind. */
function overlaps(app: App, tx: RawTx[]): string[] {
  const hits = new Map<string, number>()
  for (const t of tx.slice(0, 200)) for (const o of app.db.all<Tx>("SELECT * FROM bank_tx WHERE date = ? AND amount = ? AND account <> ''", t.date, t.amount)) if (alike(t, o) >= 0.6) hits.set(o.account, (hits.get(o.account) ?? 0) + 1)
  return [...hits.keys()]
}
/** Übernimmt Kontoauszüge. Bereits bekannte Umsätze werden übersprungen, auch wenn sich Zeiträume oder Formate überschneiden. `into` nennt das Konto für Dateien, in denen keines steht. */
export async function importBank(app: App, files: { name: string; bytes: Uint8Array }[], into?: string | null): Promise<BankImportResult[]> {
  const out: BankImportResult[] = []
  for (const f of files) {
    try {
      const r = await readBankFile(f.bytes)
      out.push(app.db.tx(() => {
        const own = activeAccounts(app), nameless = r.tx.some((t) => !t.account), same = nameless && own.length > 1 ? overlaps(app, r.tx.filter((t) => !t.account)) : []
        const pick = own.find((a) => a.id === knownAccount(app, into)) ?? (own.length === 1 ? own[0] : same.length === 1 ? byKey(own, same[0]) : undefined), fallback = pick ? accountKey(pick) : ''
        if (nameless && !pick && own.length > 1) throw new AppError('bank_which')
        const keys = [...new Set(r.tx.map((t) => t.account || fallback))].filter(Boolean), before = accounts(app), created = keys.some((k) => !byKey(before, k))
        for (const k of keys) { const a = r.accounts?.find((x) => x.key === k); accountFromFile(app, { ...a, key: k }) }
        const groups = new Map<string, RawTx[]>()
        for (const t of r.tx) { const x = { ...t, account: t.account || fallback }, k = `${x.account}|${x.date}|${x.amount}`, l = groups.get(k); if (l) l.push(x); else groups.set(k, [x]) }
        const fresh: RawTx[] = []
        for (const [k, list] of groups) {
          const [account, date, amount] = k.split('|'), old = app.db.all<Tx>("SELECT * FROM bank_tx WHERE account IN (?, '') AND date = ? AND amount = ?", account, date, amount), left = [...list]
          for (const o of old) { const best = left.map((x, i) => ({ i, s: alike(x, o) })).sort((a, b) => b.s - a.s)[0]; if (best && best.s >= 0.6) left.splice(best.i, 1) }
          fresh.push(...left)
        }
        if (fresh.length) {
          const id = app.db.run('INSERT INTO bank_imports (name, format, sha256, created_at) VALUES (?,?,?,?)', f.name, r.format, sha256(f.bytes), new Date().toISOString())
          // Reihenfolge der Datei bleibt erhalten, damit gleiche Tage lesbar sind.
          for (const t of r.tx.length === fresh.length ? r.tx.map((x) => ({ ...x, account: x.account || fallback })) : fresh) app.db.run('INSERT INTO bank_tx (import_id, account, date, amount, name, iban, purpose, ref) VALUES (?,?,?,?,?,?,?,?)', id, t.account, t.date, t.amount, t.name.slice(0, 300), t.iban, t.purpose.slice(0, 2000), t.ref.slice(0, 100))
          app.db.audit('import', 'bank', id, { name: f.name, sha256: sha256(f.bytes), added: fresh.length })
        }
        for (const b of r.balances ?? []) {
          const key = b.account || fallback, last = app.db.get<{ date: string }>('SELECT max(date) date FROM bank_balances WHERE account = ?', key)?.date ?? '', at = app.db.get<{ id: number }>('SELECT max(import_id) id FROM bank_tx WHERE account = ?', key)?.id
          if (at && (b.date > last || (b.date === last && fresh.length))) app.db.run('INSERT INTO bank_balances (import_id, account, date, amount) VALUES (?,?,?,?)', at, key, b.date, b.amount)
        }
        const list = accounts(app)
        return { name: f.name, added: fresh.length, known: r.tx.length - fresh.length, pending: r.pending, foreign: r.foreign, into: keys.map((k) => accountLabel(byKey(list, k)!)), created }
      }))
    } catch (e) { out.push({ name: f.name, added: 0, known: 0, pending: 0, foreign: 0, error: e instanceof AppError ? e.code : 'bank_format' }) }
  }
  return out
}
/** Macht einen Import rückgängig, solange kein Umsatz daraus zugeordnet ist. */
export function undoImport(app: App, id: number): void {
  const used = app.db.get<{ n: number }>('SELECT count(DISTINCT t.id) n FROM bank_tx t JOIN live_payments p ON p.bank_tx = t.id WHERE t.import_id = ?', id)?.n ?? 0
  if (used) throw new AppError('bank_used', String(used))
  // Gehört ein Umsatz zu einem abgeschlossenen Monat oder zu einer Gegenbuchung, bleibt die Datei.
  const first = app.db.get<{ d: string | null }>('SELECT min(date) d FROM bank_tx WHERE import_id = ?', id)!.d
  if ((first && isClosed(app, first)) || app.db.get('SELECT 1 FROM bank_tx t JOIN payments p ON p.bank_tx = t.id WHERE t.import_id = ?', id)) throw new AppError('month_import')
  app.db.tx(() => { app.db.run('DELETE FROM bank_imports WHERE id = ?', id); app.db.audit('import_undo', 'bank', id) })
}

// ---- Was offen ist ----
interface Target extends Omit<BankTarget, 'skonto'> { left: Big; key: string; match(text: string): boolean; skonto?: { until: string; pay: Big }; /** Zahlung am Kartengerät */ card?: boolean }
const squash = (s: string) => fold(s).replace(/[^a-z0-9]/g, '')
// Derselbe Text wird nacheinander mit allen offenen Belegen verglichen, deshalb nur einmal aufbereitet.
let ready = { text: '', folded: '', glued: '' }
const prepare = (text: string) => (ready.text === text ? ready : (ready = { text, folded: fold(text), glued: squash(text) }))
/** Sucht eine Belegnummer im Verwendungszweck. Trennzeichen, Leerzeichen und ein weggelassenes Kürzel stören nicht. */
export function numberMatcher(number: string): (text: string) => boolean {
  const parts = fold(number).split(/[^a-z0-9]+/).filter(Boolean), all = parts.join('')
  if (!/\d/.test(all)) return () => false
  const rx = (p: string[]) => p.join('[^a-z0-9]{0,3}'), short = all.length < 5
  const bare = /^[a-z]+$/.test(parts[0]) && parts.length > 2 ? parts.slice(1) : null
  const exact = new RegExp(short ? `(?:rechnungs?|rechn|rg|re|inv|invoice|nr|nummer)[^a-z0-9]{0,8}(?:nr|nummer|no)?[^a-z0-9]{0,4}${rx(parts)}(?!\\d)` : `(?<![a-z0-9])${rx(parts)}(?!\\d)`), tail = bare && bare.join('').length > 4 ? new RegExp(`(?<!\\d)${rx(bare)}(?!\\d)`) : null
  // Manche Banken brechen den Text mitten in der Nummer um.
  const glued = short ? null : new RegExp(`${/^\d/.test(all) ? '(?<!\\d)' : ''}${all}(?!\\d)`)
  return (text) => { const t = prepare(text); return exact.test(t.folded) || !!tail?.test(t.folded) || !!glued?.test(t.glued) }
}
const known = new Map<string, Set<string>>()
function tokens(s: string): Set<string> {
  let t = known.get(s)
  if (!t) { if (known.size > 5000) known.clear(); known.set(s, (t = new Set(bareName(s).split(' ').filter((w) => w.length > 2)))) }
  return t
}
export function sameParty(a: string, b: string): boolean {
  const x = tokens(a), y = tokens(b)
  if (!x.size || !y.size) return false
  let n = 0; for (const w of x) if (y.has(w)) n++
  return n >= 2 || n === Math.min(x.size, y.size)
}
/** Zahlungsdienste stehen als Empfänger im Auszug, der eigentliche Händler im Verwendungszweck. */
function partyOf(t: Tx): { name: string; iban: string } {
  const via = /paypal|klarna|amazon pay/.test(fold(t.name)), shop = via ? /(?:einkauf bei|purchase at)\s+(.{3,60}?)(?:,|$)/i.exec(t.purpose)?.[1] : undefined
  return via ? { name: shop ?? t.name, iban: '' } : { name: t.name.split('//')[0].trim() || t.purpose.slice(0, 60), iban: t.iban }
}
function targets(app: App): Target[] {
  const out: Target[] = [], skonto = new Map<number, DocData['skonto']>()
  for (const r of app.db.all<{ id: number; s: string | null }>("SELECT id, json_extract(data, '$.skonto') s FROM documents WHERE status = 'final' AND json_extract(data, '$.skonto') IS NOT NULL")) if (r.s) skonto.set(r.id, JSON.parse(r.s) as DocData['skonto'])
  for (const d of app.listDocs({ status: 'final' })) {
    if (!DOC_TYPES[d.kind].isInvoice) continue
    const base = { docId: d.id, number: d.number!, party: d.partner, date: d.date, dueDate: d.dueDate, match: numberMatcher(d.number!) }, sign = docSign(d.kind)
    if (!dec(d.open).eq(0)) {
      const s = skonto.get(d.id), left = dec(d.open).times(sign), pay = s && d.open === d.gross ? left.minus(r2(dec(d.gross).times(s.percent).div(100)).times(sign)) : null
      out.push({ ...base, key: `d${d.id}`, kind: 'invoice', amount: m2(left), left, ...(pay ? { skonto: { until: addDays(d.date, s!.days), pay } } : {}) })
    }
    if (dec(d.refund).gt(0)) { const left = dec(d.refund).times(-sign); out.push({ ...base, key: `r${d.id}`, kind: 'refund', amount: m2(left), left }) }
  }
  for (const e of listEntries(app)) if (e.status !== 'paid') { const left = dec(e.open).times(entrySign(e.category)); out.push({ key: `e${e.id}`, entryId: e.id, kind: 'entry', number: e.number, party: e.supplier, date: e.date, dueDate: e.dueDate, amount: m2(left), left, match: e.number ? numberMatcher(e.number) : () => false, iban: e.iban }) }
  return out
}
/** Von Hand eingetragene Zahlungen, zu denen noch kein Kontoumsatz gehört */
function handPays(app: App): Target[] {
  const docs = new Map(app.listDocs({ status: 'final' }).map((d) => [d.id, d])), entries = new Map(listEntries(app).map((e) => [e.id, e]))
  const cards = new Set(app.db.all<{ id: number }>("SELECT id FROM documents WHERE status = 'final' AND json_extract(data, '$.payment') IN ('card', 'cash')").map((r) => r.id))
  return livePays(app, "bank_tx IS NULL AND cash = 0 AND type = 'payment' AND coalesce(account, '') <> ?", PRIVATE).flatMap((p): Target[] => {
    const d = p.doc_id === null ? undefined : docs.get(p.doc_id), e = p.entry_id === null ? undefined : entries.get(p.entry_id)
    if (!d && !e) return []
    const left = dec(p.amount).times(d ? docSign(d.kind) : entrySign(e!.category)), number = d?.number ?? e?.number ?? ''
    return [{ key: `p${p.id}`, paymentId: p.id, docId: d?.id, entryId: e?.id, kind: 'payment', card: !!d && cards.has(d.id), number, party: d?.partner ?? e!.supplier, date: p.date, dueDate: null, amount: m2(left), left, match: number ? numberMatcher(number) : () => false, iban: e?.iban }]
  })
}

// ---- Vorschläge ----
interface Ctx { targets: Target[]; pays: Target[]; past: Supplier[]; ibans: Map<string, Set<string>>; own: Set<string>; small: boolean; /** Bargeld wird hier geführt */ cash: boolean }
function context(app: App): Ctx {
  const ibans = new Map<string, Set<string>>()
  for (const r of app.db.all<{ iban: string; partner: string }>("SELECT DISTINCT t.iban, d.partner FROM live_payments p JOIN bank_tx t ON t.id = p.bank_tx JOIN documents d ON d.id = p.doc_id WHERE t.iban <> ''")) { const s = ibans.get(r.iban); if (s) s.add(r.partner); else ibans.set(r.iban, new Set([r.partner])) }
  for (const c of app.listContacts()) if (c.iban) { const k = cleanIban(c.iban), s = ibans.get(k); if (s) s.add(c.name); else ibans.set(k, new Set([c.name])) }
  const c = app.company()
  return { targets: targets(app), pays: handPays(app), past: suppliers(app), ibans, own: new Set(accounts(app).map((a) => a.iban ?? '').filter(Boolean)), small: c.smallBusiness, cash: cashOn(app) || tillReady(app) }
}
const item = (t: Target, amount: Big, rest?: 'skonto'): BankItem => ({ docId: t.docId, entryId: t.entryId, paymentId: t.paymentId, amount: m2(amount), rest, number: t.number, party: t.party, kind: t.kind, ...(rest || t.left.eq(amount) ? {} : { stays: m2(t.left.minus(amount).abs()) }) })
/** Findet zwei oder drei offene Posten, die zusammen genau den Betrag ergeben. */
function combine(list: Target[], sum: Big): Target[] | null {
  const l = list.slice(0, 15)
  for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
    const two = l[i].left.plus(l[j].left)
    if (two.eq(sum)) return [l[i], l[j]]
    for (let k = j + 1; k < l.length; k++) if (two.plus(l[k].left).eq(sum)) return [l[i], l[j], l[k]]
  }
  return null
}
const CARD_BANKS = /sumup|zettle|nexi|concardis|payone|adyen|stripe|mypos|worldline|six payment|vr.?payment|telecash|first data|fiserv|elavon|worldpay|viva wallet|viva\.com|flatpay|ccv|card ?process|kartenzahlung|kartenumsa/
/**
 * Findet die Kartenzahlungen, die in einer Sammelauszahlung stecken. Der Anbieter zieht seine Gebühr vorher ab,
 * deshalb darf die Summe der Verkäufe bis zu vier Prozent höher sein. Verglichen werden zuerst ganze Tage, danach einzelne Zahlungen.
 */
function cardPayout(pays: Target[], t: Tx, rest: Big): { list: Target[]; fee: Big } | null {
  const mine = pays.filter((x) => x.card && x.date <= t.date && x.date >= addDays(t.date, -35)).sort((a, b) => a.date.localeCompare(b.date) || a.paymentId! - b.paymentId!).slice(-400)
  const byDay = new Map<string, Target[]>(); for (const x of mine) { const l = byDay.get(x.date); if (l) l.push(x); else byDay.set(x.date, [x]) }
  const max = rest.div('0.96').plus('0.30')
  for (const groups of [[...byDay.values()], mine.map((x) => [x])]) for (let i = 0; i < groups.length; i++) {
    let sum = dec(0)
    for (let j = i; j < groups.length && sum.lte(max); j++) { sum = groups[j].reduce((s, x) => s.plus(x.left), sum); if (sum.gte(rest) && sum.lte(max)) return { list: groups.slice(i, j + 1).flat(), fee: sum.minus(rest) } }
  }
  return null
}
function suggest(c: Ctx, t: Tx, rest: Big): { s: BankSuggestion; use: [Target, Big][] } | null {
  const text = `${t.purpose} ${t.ref}`, who = partyOf(t), inflow = rest.gt(0), learnedNames = who.iban ? c.ibans.get(who.iban) : undefined
  const mine = (x: Target) => (!!x.iban && x.iban === who.iban) || !!learnedNames?.has(x.party) || sameParty(x.party, who.name)
  const pick = (level: BankSuggestion['level'], why: BankSuggestion['why'], list: [Target, Big, 'skonto'?][]): { s: BankSuggestion; use: [Target, Big][] } => ({ s: { level, why, items: list.map(([x, a, r]) => item(x, a, r)) }, use: list.map(([x, a, r]): [Target, Big] => [x, r ? x.left : a]) })
  const create = (level: BankSuggestion['level'], why: BankSuggestion['why'], x: BankCreate) => ({ s: { level, why, items: [], create: x }, use: [] })
  if (t.iban && c.own.has(t.iban)) return create('sure', 'own', { category: 'transfer', taxRate: '0', supplier: who.name })

  const paid = c.pays.filter((x) => x.left.eq(rest) && lately(t.date, x.date, 14)), paidMine = paid.filter((x) => x.match(text) || mine(x))
  if (paidMine.length) return pick('sure', 'linked', [[paidMine[0], rest]])

  if (inflow && CARD_BANKS.test(fold(`${t.name} ${t.purpose}`))) {
    const pay = cardPayout(c.pays.filter((x) => !x.left.eq(0)), t, rest)
    if (pay) { const r = pick(pay.fee.eq(0) ? 'sure' : 'likely', 'cards', pay.list.map((x) => [x, x.left])); if (pay.fee.gt(0)) r.s.create = { category: 'other', taxRate: '0', supplier: who.name, note: 'Gebühr für Kartenzahlungen' }; return r }
  }

  const cands = c.targets.filter((x) => !x.left.eq(0) && x.left.gt(0) === inflow), inTime = (x: Target) => t.date >= addDays(x.date, -3)
  const withSkonto = (x: Target) => !!x.skonto && x.skonto.pay.minus(rest).abs().lte('0.01') && t.date <= addDays(x.skonto.until, 3)
  const hits = cands.filter((x) => x.match(text))
  if (hits.length) {
    const sum = hits.reduce((s, x) => s.plus(x.left), dec(0)), level = hits.every(inTime) ? 'sure' : 'likely'
    if (sum.eq(rest)) return pick(level, 'number', hits.map((x) => [x, x.left]))
    if (hits.length === 1 && withSkonto(hits[0])) return pick(level, 'skonto', [[hits[0], rest, 'skonto']])
    const one = hits.find((x) => x.left.eq(rest)); if (one) return pick(level, 'number', [[one, rest]])
    // Beim Lieferanten Skonto gezogen: bis 5 Prozent weniger als offen
    if (hits.length === 1 && hits[0].kind === 'entry' && rest.abs().lt(hits[0].left.abs()) && rest.abs().gte(hits[0].left.abs().times('0.95'))) return pick('likely', 'skonto', [[hits[0], rest, 'skonto']])
    let left = rest; const list: [Target, Big][] = []
    for (const x of [...hits].sort((a, b) => a.date.localeCompare(b.date))) { if (left.eq(0)) break; const a = x.left.abs().lt(left.abs()) ? x.left : left; list.push([x, a]); left = left.minus(a) }
    return pick('likely', 'number', list)
  }
  const exact = cands.filter((x) => inTime(x) && (x.left.eq(rest) || withSkonto(x))), named = exact.filter(mine), take = (x: Target): [Target, Big, 'skonto'?] => (x.left.eq(rest) ? [x, rest] : [x, rest, 'skonto'])
  if (named.length) return pick(named.length === 1 ? 'sure' : 'likely', named[0].left.eq(rest) ? 'name' : 'skonto', [take([...named].sort((a, b) => a.date.localeCompare(b.date))[0])])
  const several = cands.filter((x) => mine(x) && inTime(x))
  if (several.length > 1) { const sum = several.reduce((s, x) => s.plus(x.left), dec(0)), set = sum.eq(rest) ? several : combine(several, rest); if (set) return pick('likely', 'sum', set.map((x) => [x, x.left])) }

  // Bargeld zwischen Bank und Kasse ist weder Einnahme noch Ausgabe. Es kann aber auch privat sein, deshalb nur ein Vorschlag.
  if (c.cash && isCashTx(t)) return create('likely', 'cash', { category: 'transfer', taxRate: '0', supplier: who.name })
  const past = learned(c.past, who.name, who.iban, inflow) ?? learned(c.past, who.name, who.iban, !inflow)
  if (past) return create(past.count > 1 && past.taxRate !== 'mix' && past.category !== 'asset' && (category(past.category).group === 'neutral' || (category(past.category).dir === 'in') === inflow) ? 'sure' : 'likely', 'learned', { category: past.category, taxRate: c.small || past.taxRate === 'mix' ? '0' : past.taxRate, vat: past.vat || undefined, supplier: who.name, years: past.years ?? undefined })
  const g = guessCategory(`${who.name} ${t.purpose}`, inflow)
  // Google, Meta und andere rechnen aus dem EU-Ausland ab, ohne deutsche Steuer auszuweisen.
  const vat = g && !inflow ? guessVat(who.name, g.category) : ''
  if (g) return create('likely', 'word', { category: g.category, taxRate: c.small || vat ? '0' : g.tax, vat: vat || undefined, supplier: who.name })
  if (paid.length === 1) return pick('likely', 'linked', [[paid[0], rest]])
  return exact.length === 1 ? pick('likely', 'amount', [take(exact[0])]) : null
}
function assigned(app: App): Map<number, Pay[]> { const m = new Map<number, Pay[]>(); for (const p of livePays(app, 'bank_tx IS NOT NULL')) { const l = m.get(p.bank_tx!); if (l) l.push(p); else m.set(p.bank_tx!, [p]) } return m }
const restOf = (t: Tx, pays: Pay[] | undefined): Big => dec(t.amount).minus((pays ?? []).reduce((s, p) => s.plus(dec(p.bank_amount)), dec(0)))
/** Vorschläge für alle offenen Umsätze. Ein Beleg wird nie zwei Umsätzen vorgeschlagen, sichere Treffer gehen vor. */
function suggestions(app: App, txs: Tx[], pays: Map<number, Pay[]>): Map<number, BankSuggestion> {
  const c = context(app), out = new Map<number, BankSuggestion>(), open = txs.map((t) => ({ t, rest: restOf(t, pays.get(t.id)) })).filter((x) => !x.rest.eq(0)).sort((a, b) => a.t.date.localeCompare(b.t.date) || a.t.id - b.t.id)
  const spend = (use: [Target, Big][]) => { for (const [x, a] of use) x.left = x.left.minus(a) }
  for (const level of ['sure', 'likely']) for (const x of open) {
    if (out.has(x.t.id)) continue
    const r = suggest(c, x.t, x.rest)
    if (r && (r.s.level === level || level === 'likely')) { out.set(x.t.id, r.s); spend(r.use) }
  }
  return out
}

/** Zahl der Umsätze, die noch nicht vollständig zugeordnet sind */
export const bankOpen = (app: App, year?: number, span?: { from: string; to: string }): number => app.db.get<{ n: number }>('SELECT count(*) n FROM bank_tx t WHERE CAST(round(CAST(t.amount AS NUMERIC) * 100) AS INTEGER) <> (SELECT coalesce(sum(CAST(round(CAST(p.bank_amount AS NUMERIC) * 100) AS INTEGER)), 0) FROM payments p WHERE p.bank_tx = t.id AND p.voided = 0) AND t.date BETWEEN ? AND ?', span?.from ?? (year === undefined ? '' : `${year}-01-01`), span?.to ?? (year === undefined ? '9999' : `${year}-12-31`))!.n
export function bankState(app: App): BankState {
  const txs = app.db.all<Tx>('SELECT * FROM bank_tx ORDER BY date DESC, id DESC'), pays = assigned(app), sug = suggestions(app, txs, pays)
  const docs = new Map(app.db.all<{ id: number; number: string; partner: string }>("SELECT id, number, partner FROM documents WHERE status = 'final'").map((d) => [d.id, d])), entries = new Map(app.db.all<{ id: number; supplier: string; number: string; category: CategoryId }>('SELECT id, supplier, number, category FROM entries').map((e) => [e.id, e]))
  const files = new Set(app.db.all<{ id: number }>('SELECT entry_id id FROM entry_files WHERE voided = 0 UNION SELECT id FROM entries WHERE incoming_id IS NOT NULL').map((r) => r.id))
  const list = accounts(app), main = mainId(app), home = list.find((a) => a.id === main)
  const rows = txs.map((t): BankRow => {
    const mine = pays.get(t.id) ?? []
    return {
      id: t.id, account: t.account || (home ? accountKey(home) : ''), date: t.date, amount: t.amount, name: t.name, iban: t.iban, purpose: t.purpose, rest: m2(restOf(t, mine)), suggestion: sug.get(t.id) ?? null,
      items: mine.map((p) => { const d = p.doc_id === null ? undefined : docs.get(p.doc_id), e = p.entry_id === null ? undefined : entries.get(p.entry_id); return { docId: d?.id, entryId: e?.id, number: d?.number ?? e?.number ?? '', party: d?.partner ?? e?.supplier ?? '', category: e?.category, amount: p.bank_amount!, type: p.type, paid: p.amount, noFile: !!e && !category(e.category).free && !files.has(e.id) } }),
    }
  })
  const stand = new Map(app.db.all<{ account: string; date: string; amount: string }>('SELECT account, date, amount FROM bank_balances ORDER BY date, import_id').map((b) => [b.account, { date: b.date, amount: b.amount }]))
  const cards = list.map((a) => { const key = accountKey(a), mine = rows.filter((r) => r.account === key); return { ...a, key, main: a.id === main, balance: stand.get(key) ?? null, open: mine.filter((r) => r.rest !== '0.00').length, count: mine.length, last: mine[0]?.date ?? null } })
  return { rows, open: rows.filter((r) => r.rest !== '0.00').length, sure: rows.filter((r) => r.suggestion?.level === 'sure').length, accounts: cards.filter((a) => !a.off || a.count), imports: app.db.all('SELECT i.id, i.name, i.created_at at, count(t.id) count, min(t.date) "from", max(t.date) "to" FROM bank_imports i JOIN bank_tx t ON t.import_id = i.id GROUP BY i.id ORDER BY i.id DESC') }
}
const txOf = (app: App, id: number): Tx => { const t = app.db.get<Tx & Record<string, never>>('SELECT * FROM bank_tx WHERE id = ?', id); if (!t) throw new AppError('not_found'); return t }
/** Alles, was sich einem Umsatz zuordnen lässt, das Wahrscheinlichste zuerst. */
export function bankChoices(app: App, id: number): BankChoices {
  const t = txOf(app, id), c = context(app), rest = restOf(t, livePays(app, 'bank_tx = ?', id)), who = partyOf(t), inflow = rest.gt(0)
  const rank = (x: Target) => (x.match(`${t.purpose} ${t.ref}`) ? 0 : 4) + (x.left.eq(rest) ? 0 : 2) + (sameParty(x.party, who.name) || (!!x.iban && x.iban === t.iban) || !!c.ibans.get(t.iban)?.has(x.party) ? 0 : 1)
  const list = [...c.targets, ...c.pays.filter((x) => x.left.eq(rest) && lately(t.date, x.date, 60))].filter((x) => x.left.gt(0) === inflow).map((x) => ({ x, r: rank(x) })).sort((a, b) => a.r - b.r || b.x.date.localeCompare(a.x.date)).map(({ x }): BankTarget => ({ docId: x.docId, entryId: x.entryId, paymentId: x.paymentId, kind: x.kind, number: x.number, party: x.party, date: x.date, dueDate: x.dueDate, amount: m2(x.left), skonto: x.skonto ? m2(x.skonto.pay) : undefined }))
  const past = learned(c.past, who.name, who.iban, inflow) ?? learned(c.past, who.name, who.iban, !inflow), g = guessCategory(`${who.name} ${t.purpose}`, inflow), vat = inflow ? '' : guessVat(who.name, g?.category)
  const pays = assigned(app), same = app.db.all<Tx>('SELECT * FROM bank_tx WHERE id <> ?', id).filter((x) => { const p = partyOf(x); return (p.iban ? p.iban === who.iban : bareName(p.name) === bareName(who.name)) && dec(x.amount).gt(0) === inflow && !pays.has(x.id) }).map((x) => x.id)
  return { targets: list, alike: same, create: past ? { category: past.category, taxRate: past.taxRate === 'mix' ? '0' : past.taxRate, vat: past.vat || undefined, supplier: who.name, years: past.years ?? undefined } : { category: g?.category ?? (inflow ? 'income' : 'other'), taxRate: c.small || vat ? '0' : g?.tax ?? '19', vat: vat || undefined, supplier: who.name } }
}

// ---- Zuordnen ----
function apply(app: App, id: number, items: BankItem[], create?: BankCreate | null): void {
  const t = txOf(app, id)
  let rest = restOf(t, livePays(app, 'bank_tx = ?', id))
  const total = items.reduce((s, x) => s.plus(dec(x.amount)), dec(0))
  // Nie mehr verteilen, als auf dem Konto bewegt wurde. Abzüge wie Gebühren dürfen das Vorzeichen wechseln.
  // Kartenanbieter zahlen weniger aus, als verkauft wurde. Die Differenz ist dann die Gebühr und wird als Ausgabe gebucht.
  const cardFee = !!create && category(create.category).dir === 'out' && rest.gt(0) && total.gt(rest) && total.minus(rest).lte(total.times('0.1')) && items.every((x) => x.paymentId)
  if (rest.eq(0) || (total.abs().gt(rest.abs()) && !cardFee) || (!total.eq(0) && total.gt(0) !== rest.gt(0)) || (!items.length && !create)) throw new AppError('bank_amount')
  for (const x of items) {
    const b = dec(x.amount)
    if (x.paymentId) {
      const p = livePays(app, 'id = ? AND bank_tx IS NULL', x.paymentId)[0]
      if (!p) throw new AppError('changed_meanwhile')
      app.db.run('UPDATE payments SET bank_tx = ?, bank_amount = ? WHERE id = ?', id, m2(b), p.id); app.db.audit('bank_link', 'payment', p.id, { bank: id, amount: m2(b) })
      continue
    }
    const doc = x.docId ? app.listDocs({ status: 'final' }).find((d) => d.id === x.docId) : undefined, entry = x.entryId ? listEntries(app).find((e) => e.id === x.entryId) : undefined
    if (b.eq(0) || (!doc && !entry)) throw new AppError(b.eq(0) ? 'amount_zero' : 'not_found')
    const amount = b.times(doc ? docSign(doc.kind) : entrySign(entry!.category)), open = dec(doc ? doc.open : entry!.open), ref = doc ? { docId: doc.id } : { entryId: entry!.id }
    if (entry && amount.abs().gt(open.abs())) throw new AppError('bank_amount')
    putPayment(app, { ...ref, date: t.date, amount: m2(amount), type: 'payment', bankTx: id, bankAmount: m2(b) })
    const diff = open.minus(amount)
    if (x.rest && !diff.eq(0) && diff.gt(0) === open.gt(0)) putPayment(app, { ...ref, date: t.date, amount: m2(diff), type: x.rest, bankTx: id, bankAmount: '0.00' })
  }
  rest = rest.minus(total)
  if (create && !rest.eq(0)) {
    const gross = rest.times(entrySign(create.category)), taxed = category(create.category).tax !== undefined && create.taxRate !== '0' && !app.company().smallBusiness
    const e = writeEntry(app, { supplier: create.supplier || t.name || t.purpose.slice(0, 60) || '?', number: '', date: t.date, category: create.category, gross: m2(gross), taxes: taxed ? [{ rate: create.taxRate, tax: taxIn(gross, create.taxRate) }] : [], vat: create.vat, years: create.years, note: create.note ?? t.purpose.slice(0, 500), iban: partyOf(t).iban, files: create.files }, id)
    putPayment(app, { entryId: e, date: t.date, amount: m2(gross), type: 'payment', bankTx: id, bankAmount: m2(rest) })
    if (create.category === 'transfer') cashFromBank(app, t, rest)
  }
}
/** Ordnet einen Umsatz zu. Mit `also` bekommen weitere Umsätze desselben Partners dieselbe Kategorie. */
export function assignBank(app: App, id: number, items: BankItem[], create?: BankCreate | null, also: number[] = []): number {
  return app.db.tx(() => { apply(app, id, items, create); if (create) for (const x of also) apply(app, x, [], { ...create, files: undefined, note: undefined }); return 1 + also.length })
}
/** Übernimmt Vorschläge: die angegebenen oder alle sicheren. */
export function acceptBank(app: App, ids?: number[] | null): number {
  return app.db.tx(() => {
    const all = suggestions(app, app.db.all<Tx>('SELECT * FROM bank_tx'), assigned(app)), take = [...all].filter(([id, s]) => (ids ? ids.includes(id) : s.level === 'sure'))
    for (const [id, s] of take) apply(app, id, s.items, s.create)
    return take.length
  })
}
/** Löst eine Zuordnung. Zahlungen, die dadurch entstanden sind, entfallen. Vorher eingetragene bleiben bestehen. */
export function releaseBank(app: App, id: number): void {
  txOf(app, id)
  app.db.tx(() => {
    cashUnbank(app, id)
    for (const p of livePays(app, 'bank_tx = ?', id)) if (p.bank_made) dropPayment(app, p.id); else if (isClosed(app, p.date)) {
      // Nach dem Monatsabschluss bleibt die alte Zuordnung stehen, die Zahlung entsteht ohne sie neu.
      dropPayment(app, p.id, true); putPayment(app, again(p, false))
    } else { app.db.run('UPDATE payments SET bank_tx = NULL, bank_amount = NULL WHERE id = ?', p.id); app.db.audit('bank_unlink', 'payment', p.id, { bank: id }) }
    // Ausgaben, die nur aus diesem Umsatz entstanden sind, verschwinden mit. Hat jemand einen Beleg angehängt, bleiben sie offen stehen.
    for (const e of app.db.all<{ id: number }>('SELECT id FROM live_entries e WHERE bank_tx = ? AND NOT EXISTS (SELECT 1 FROM entry_files f WHERE f.entry_id = e.id AND f.voided = 0)', id)) removeEntry(app, e.id)
  })
}
