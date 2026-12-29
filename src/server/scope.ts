/**
 * Wer nur einen Teil sehen darf, bekommt hier eine eigene Fassung der Aufrufe: Mitarbeiter ihre eigenen Zeiten, eine Betriebsprüfung ihre Jahre.
 * Was in der Liste für die Prüfung fehlt, ist für sie gesperrt. Neue Aufrufe sind damit erst einmal zu.
 */
import type { Contact, Prefs, TimeInput } from '../service/types.ts'
import type { MeasureData } from '../core/measure.ts'
import { AppError } from '../core/errors.ts'
import type { ModuleId } from '../core/modules.ts'
import { isPeriod } from '../core/vat.ts'
import type { Api } from '../service/api.ts'
import type { App } from '../service/app.ts'
import { setIncomingStatus } from '../service/incoming.ts'
import { granted, NEEDS, ROLES, type AuditCall, type Me, type OwnCall, type Right } from '../service/rights.ts'
import { timer, timesState, usualRate } from '../service/times.ts'

export interface Scope { app: App; api: Api; me: Me }
type Fn<K extends keyof Api> = (c: Scope, ...a: Parameters<Api[K]>) => ReturnType<Api[K]> | Awaited<ReturnType<Api[K]>>

// ---- Nur das Eigene ----
const mine = (c: Scope, id: number): { rate: string } => { const r = c.app.db.get<{ owner: string | null; rate: string }>('SELECT owner, rate FROM times WHERE id = ?', id); if (!r || r.owner !== c.me.id) throw new AppError('not_found'); return r }
/** Den Stundensatz sieht und wählt hier niemand, der Server nimmt den üblichen. */
const bare = <T extends { rate: string }>(e: T): T => ({ ...e, rate: '' })
/** Aufmaße sieht hier jede Person ohne Preise. Beim Sichern kommen sie aus dem gespeicherten Stand oder vom Artikel, nie aus der Anfrage. */
const unpriced = (d: MeasureData): MeasureData => ({ ...d, positions: d.positions.map(({ gross: _g, discountPct: _d, labor: _l, ...p }) => ({ ...p, unitPrice: '' })) })
function priced(c: Scope, id: number, d: MeasureData): MeasureData {
  const old = c.api.measure(id).data, products = new Map(c.app.listProducts().map((p) => [p.id, p]))
  return { ...d, prices: old.prices, source: old.source, positions: d.positions.map((p) => {
    const was = old.positions.find((x) => x.id === p.id), from = p.productId !== undefined && p.productId !== was?.productId ? products.get(p.productId) : undefined
    return from ? { ...p, unitPrice: from.price, gross: old.prices === 'gross' ? from.gross : undefined, discountPct: undefined, labor: from.labor } : { ...p, unitPrice: was?.unitPrice ?? '', gross: was?.gross, discountPct: was?.discountPct, labor: was?.labor }
  }) }
}
export const OWN: { [K in OwnCall]: Fn<K> } = {
  // Nur Namen zum Auswählen, keine Anschriften und keine Preise
  contacts: ({ app }) => app.listContacts().map((x) => ({ id: x.id, name: x.name, country: x.country }) as Contact),
  products: ({ app }) => app.listProducts().map((x) => ({ id: x.id, name: x.name, unit: x.unit, price: '', taxCase: x.taxCase })),
  times: ({ app, me }, f) => {
    const s = timesState(app, { ...f, owner: me.id })
    return { ...s, rows: s.rows.map(bare), last: s.last && bare(s.last), activities: s.activities.map(bare), openNet: '0.00', customers: s.customers.map((x) => ({ ...x, net: '0.00' })), persons: [] }
  },
  timeSave: (c, x) => { const rate = x.id ? mine(c, x.id).rate : usualRate(c.app, x); return c.api.timeSave({ ...x, person: c.me.name, rate } satisfies TimeInput) },
  timeDelete: (c, id) => { mine(c, id); return c.api.timeDelete(id) },
  timerStart: (c, x) => c.api.timerStart({ ...x, person: c.me.name, rate: usualRate(c.app, x) }),
  timerStop: (c) => c.api.timerStop(),
  measures: ({ api }) => api.measures().map((m) => ({ ...m, net: '0.00', docId: null, number: null })),
  measure: ({ api }, id) => { const m = api.measure(id); return { ...m, data: unpriced(m.data), docs: m.docs.map((d) => ({ ...d, gross: '0.00' })) } },
  // Aufträge und Angebote sieht diese Person nicht, also auch nicht auf diesem Weg.
  measureNew: ({ api }, docId) => { if (docId) throw new AppError('no_right'); return api.measureNew() },
  measureSave: (c, id, d, at) => c.api.measureSave(id, priced(c, id, d), at), measurePreview: (c, id, d) => c.api.measurePreview(id, priced(c, id, d)),
  timerEdit: (c, x) => { const t = timer(c.app), next = { ...t, ...x }; return c.api.timerEdit({ ...x, person: c.me.name, rate: usualRate(c.app, next) }) },
}

// ---- Wo es auf den Inhalt ankommt ----
const need = (c: Scope, r: Right): void => { if (!c.me.rights.includes(r)) throw new AppError('no_right') }
/** Ein Verkauf am Tresen darf bezahlt und erstattet werden. Für andere Rechnungen braucht das das Recht auf Zahlungen. */
const sold = (c: Scope, id: number): void => { if (!c.app.db.get("SELECT 1 x FROM documents WHERE id = ? AND json_extract(data, '$.sale') = 1", id)) need(c, 'pay') }
const DEPENDS: { [K in keyof Api]?: Fn<K> } = {
  salePaid: (c, id) => { sold(c, id); return c.api.salePaid(id) }, saleReturn: (c, id, items, o) => { if (o.refund) sold(c, id); return c.api.saleReturn(id, items, o) },
  // Ohne das Recht auf Ausgaben wird nur geprüft. Gebucht wird dann von jemand anderem.
  incomingStatus: (c, id, s, note) => { setIncomingStatus(c.app, id, s, note, c.me.rights.includes('book')) },
  csvImport: (c, kind, ...a) => { if (kind !== 'contact') need(c, 'goods'); return c.api.csvImport(kind, ...a) },
}

// ---- Betriebsprüfung ----
const inYears = (c: Scope, day: string | null | undefined): boolean => !!day && !!c.me.years?.includes(Number(day.slice(0, 4)))
const only = (c: Scope, ok: boolean): void => { if (!ok) throw new AppError('not_found') }
const dated = (c: Scope, sql: string, id: number): void => only(c, inYears(c, c.app.db.get<{ d: string }>(sql, id)?.d))
const ofDoc = "SELECT date d FROM documents WHERE status = 'final' AND id = ?", ofPaper = 'SELECT d.date d FROM artifacts a JOIN documents d ON d.id = a.doc_id WHERE a.id = ?', ofEntry = 'SELECT date d FROM live_entries WHERE id = ?'
const ofReceipt = 'SELECT e.date d FROM entry_files f JOIN entries e ON e.id = f.entry_id WHERE f.id = ?', ofMail = 'SELECT coalesce(date, substr(received_at, 1, 10)) d FROM incoming WHERE id = ?', ofDunning = 'SELECT date d FROM dunnings WHERE id = ?', ofClosing = 'SELECT day d FROM till_closings WHERE id = ?'
const span = (c: Scope, from: string, to: string): void => { const a = Number(from.slice(0, 4)), b = Number(to.slice(0, 4)); only(c, a >= 1990 && b <= 2100 && a <= b); for (let y = a; y <= b; y++) only(c, !!c.me.years?.includes(y)) }
const month = (c: Scope, m: string | null | undefined): string => { if (m) { only(c, /^\d{4}-(0[1-9]|1[0-2])$/.test(m) && inYears(c, m)); return m } return `${Math.max(...(c.me.years ?? [0]))}-12` }
export const AUDIT: { [K in AuditCall]: Fn<K> } = {
  // Nur Kunden, für die es in diesen Jahren einen Beleg gibt
  contacts: (c) => { const met = new Set(c.app.db.all<{ id: number; d: string }>("SELECT DISTINCT contact_id id, substr(date, 1, 4) d FROM documents WHERE status = 'final' AND contact_id IS NOT NULL").filter((x) => inYears(c, x.d)).map((x) => x.id)); return c.api.contacts().filter((x) => met.has(x.id)).map(({ note: _n, ...x }) => x) }, products: ({ api }) => api.products(),
  docs: (c, f) => c.api.docs({ ...f, status: 'final' }).filter((d) => inYears(c, d.date)),
  // Interne Notizen und Dateien gehören nicht zu den Belegen.
  doc: (c, id) => { dated(c, ofDoc, id); return c.api.doc(id) },
  artifactBytes: (c, id) => { dated(c, ofPaper, id); return c.api.artifactBytes(id) }, artifactSave: (c, id) => { dated(c, ofPaper, id); return c.api.artifactSave(id) }, docPrint: (c, id, use, printer) => { dated(c, ofPaper, id); return c.api.docPrint(id, use, printer) },
  dunnings: (c) => c.api.dunnings().filter((d) => inYears(c, d.date)), dunningBytes: (c, id) => { dated(c, ofDunning, id); return c.api.dunningBytes(id) }, dunningSave: (c, id) => { dated(c, ofDunning, id); return c.api.dunningSave(id) },
  entries: (c, f) => c.api.entries(f).filter((e) => inYears(c, e.date)), entry: (c, id) => { dated(c, ofEntry, id); return c.api.entry(id) },
  entryFile: (c, id) => { dated(c, ofReceipt, id); return c.api.entryFile(id) }, entryFileSave: (c, id) => { dated(c, ofReceipt, id); return c.api.entryFileSave(id) },
  entryWaiting: () => 0, suppliers: () => [],
  incoming: (c) => c.api.incoming().filter((x) => inYears(c, x.date ?? x.received_at)), incomingGet: (c, id) => { dated(c, ofMail, id); return { ...c.api.incomingGet(id), note: null } },
  incomingBytes: (c, id) => { dated(c, ofMail, id); return c.api.incomingBytes(id) }, incomingSave: (c, id) => { dated(c, ofMail, id); return c.api.incomingSave(id) },
  cash: (c, m) => { const s = c.api.cash(month(c, m)); return { ...s, months: s.months.filter((x) => inYears(c, x)), balance: s.closing, counted: null, receipt: '' } }, cashSave: (c, m) => c.api.cashSave(month(c, m)),
  bank: (c) => { const s = c.api.bank(), rows = s.rows.filter((r) => inYears(c, r.date)).map((r) => ({ ...r, suggestion: null })); return { ...s, rows, open: 0, sure: 0, imports: [], accounts: s.accounts.map((a) => { const mine = rows.filter((r) => r.account === a.key); return { ...a, balance: null, open: 0, count: mine.length, last: mine[0]?.date ?? null } }) } },
  profit: (c, y) => { only(c, !!c.me.years?.includes(y)); const p = c.api.profit(y); return { ...p, years: p.years.filter((x) => c.me.years!.includes(x)) } }, profitExport: (c, y, as) => { only(c, !!c.me.years?.includes(y)); return c.api.profitExport(y, as) },
  vat: (c, p) => {
    const some = p ?? c.api.vat().periods.filter((x) => c.me.years?.includes(Number(x.period.slice(0, 4)))).at(-1)?.period, s = c.api.vat(some), ok = !!some && c.me.years!.includes(Number(some.slice(0, 4)))
    if (p) only(c, isPeriod(p) && ok)
    const years = c.me.years!, setup = { ...s.setup, special: Object.fromEntries(Object.entries(s.setup.special).filter(([y]) => years.includes(Number(y)))), own: s.setup.own.filter((o) => { const a = Number(o.from.slice(0, 4)), b = !o.each ? a : o.to ? Number(o.to.slice(0, 4)) : Infinity; return years.some((y) => y >= a && y <= b) }) }
    return { ...s, setup, report: ok ? s.report : null, close: null, elster: ok && s.elster ? { ...s.elster, ready: false, special: null, ask: null } : null, periods: s.periods.filter((x) => c.me.years!.includes(Number(x.period.slice(0, 4)))), years: s.years.filter((y) => c.me.years!.includes(y)) }
  },
  elsterPdf: (c, id) => { only(c, !!c.me.years?.includes(Number(c.app.db.get<{ period: string }>('SELECT period FROM elster_ops WHERE id = ?', id)?.period.slice(0, 4)))); return c.api.elsterPdf(id) },
  vatExport: (c, p, as) => { only(c, isPeriod(p) && !!c.me.years?.includes(Number(p.slice(0, 4)))); return c.api.vatExport(p, as) },
  datevExport: (c, from, to, docs) => { span(c, from, to); return c.api.datevExport(from, to, docs) }, archiveExport: (c, from, to) => { span(c, from, to); return c.api.archiveExport(from, to) },
  tillOld: (c) => { const o = c.api.tillOld(), l = o?.closings.filter((x) => inYears(c, x.day)) ?? []; return o && l.length ? { ...o, closings: l } : null }, tillExport: (c, from, to) => { span(c, from, to); return c.api.tillExport(from, to) },
  tillClosingSave: (c, nr) => { dated(c, ofClosing, nr); return c.api.tillClosingSave(nr) }, tillClosingPrint: (c, nr, printer) => { dated(c, ofClosing, nr); return c.api.tillClosingPrint(nr, printer) },
  records: (c) => { const r = c.api.records(); return { ...r, open: r.open.filter((m) => inYears(c, m)) } }, verify: ({ api }) => api.verify(), procedureBytes: ({ api }, id) => api.procedureBytes(id), procedureFile: ({ api }, id) => api.procedureFile(id),
}

// ---- Einstellungen ----
/** Was nur den eigenen Bildschirm betrifft, darf jede Person für sich ändern. */
const MINE = ['uiLanguage', 'theme'] as const
/** Einstellungen, die auch ohne das Recht auf alle Einstellungen gelten, weil sie zu einer Aufgabe gehören */
const TASK: Partial<Record<keyof Prefs, Right>> = { datev: 'export', baseRate: 'pay', receiptPaper: 'final', receiptPrint: 'final' }
export function splitPrefs(p: Partial<Prefs>, has: ReadonlySet<Right>): { mine: Partial<Pick<Prefs, (typeof MINE)[number]>>; firm: Partial<Prefs> } {
  // Einen Ordner auf dem Server wählt niemand über das Netz.
  const { uiLanguage, theme, backupDir: _b, lastBackup: _l, ...firm } = p
  if (!has.has('settings')) for (const k of Object.keys(firm) as (keyof Prefs)[]) { const need = TASK[k]; if (!need || !has.has(need)) throw new AppError('no_right') }
  return { mine: { ...(uiLanguage && ['de', 'en', 'tr'].includes(uiLanguage) ? { uiLanguage } : {}), ...(theme && ['system', 'light', 'dark'].includes(theme) ? { theme } : {}) }, firm }
}

type State = ReturnType<Api['state']>
/** Ein Modul zeigt sich, wer mit mindestens einem dieser Rechte darin etwas zu sehen hat. */
const SHOWS: Record<ModuleId, readonly Right[]> = {
  quotes: ['docs'], orders: ['docs'], recurring: ['docs'], progress: ['docs'], self_billing: ['docs'], bank: ['books', 'pay'], cashbook: ['books', 'pay'], expenses: ['books'], vat: ['books'],
  stock: ['goods', 'books'], labels: ['goods'], quick_sale: ['final'], time: ['time', 'times'], measure: ['measure'], shops: ['shops'],
}
const shows = (m: ModuleId, me: Me) => SHOWS[m].some((r) => me.rights.includes(r)) && !(me.years && SHOWS[m].every((r) => !ROLES.auditor.includes(r as never)))
/** Einstellungen, wie diese Person sie sieht: die der Firma, darüber die eigenen */
export function prefsFor(p: Prefs, me: Me, mine: Partial<Prefs>): Prefs {
  // Angaben für das Steuerbüro braucht nur, wer Belege sieht.
  const datev = me.rights.includes('docs') ? p.datev : { ...p.datev, consultant: '', client: '', debtor: '', accounts: {} }
  return { ...p, ...mine, datev, backupDir: undefined, modules: me.rights.includes('settings') ? p.modules : p.modules.filter((m) => shows(m, me)) }
}
/** Was die Oberfläche über die Firma wissen muss. Wer etwas nicht sehen darf, bekommt es auch hier nicht. */
export function stateFor(s: State, me: Me, prefs: Partial<Prefs>): State {
  const can = (...r: Right[]) => r.some((x) => me.rights.includes(x)), audit = !!me.years, full = can('docs'), c = s.company
  return {
    ...s, me, dataDir: '',
    prefs: prefsFor(s.prefs, me, prefs),
    company: c && !full ? { name: c.name, country: c.country, smallBusiness: c.smallBusiness, turnoverAbove800k: false, logo: c.logo } : c,
    accounts: can('docs') ? s.accounts : [], ready: can('final') && !audit ? s.ready : 0, overdueCount: full && !audit ? s.overdueCount : 0, incomingNew: can('inbox') ? s.incomingNew : 0, bankOpen: can('pay') ? s.bankOpen : 0, stockLow: can('goods') ? s.stockLow : 0,
    ...(can('shops') ? {} : { shopOpen: 0, shopFault: null, shopHold: null }), ...(can('pay') ? {} : { bankFault: null }), vat: { shown: s.vat.shown && can('books'), due: can('close') ? s.vat.due : null },
    ...(can('backup') ? {} : { cloud: null }), ...(can('settings') ? {} : { guard: null }), timer: can('time') && s.timer ? (can('times') ? s.timer : bare(s.timer)) : null, card: null,
  }
}

/** Findet die Fassung eines Aufrufs, die für diese Person gilt. Ohne Erlaubnis gibt es keine. */
export function pick(call: keyof Api, me: Me): ((c: Scope, ...a: never[]) => unknown) | null {
  const how = granted(call, me); if (!how) return null
  const plain = (c: Scope, ...a: never[]) => (c.api[call] as (...x: never[]) => unknown)(...a)
  if (how === 'own') return OWN[call as OwnCall] as (c: Scope, ...a: never[]) => unknown
  if (me.years) return NEEDS[call] === 'any' ? plain : (AUDIT[call as AuditCall] as (c: Scope, ...a: never[]) => unknown)
  return (DEPENDS[call] as ((c: Scope, ...a: never[]) => unknown) | undefined) ?? plain
}
