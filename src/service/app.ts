import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Company, DocData, DocKind, FieldIssue, Party, RuleMessage, ValidationReport } from '../core/types.ts'
import { ossOf } from '../core/tax.ts'
import { addDays, computeTotals, dec, localToday, m2 } from '../core/calc.ts'
import { checkDraft } from '../core/check.ts'
import { DOC_TYPES } from '../core/doctypes.ts'
import { AppError } from '../core/errors.ts'
import { fillName, validNamePattern } from '../core/filename.ts'
import { unitLabel } from '../core/units.ts'
import { byCode, shelf } from '../core/goods.ts'
import { cleanCode } from '../core/barcode.ts'
import { obligation } from '../core/legal-rules.ts'
import { MODULES, type ModuleId } from '../core/modules.ts'
import { Db, sha256, type Raw } from '../db/db.ts'
import { writeCii } from '../einvoice/cii.ts'
import { toSemantic } from '../einvoice/model.ts'
import { writeUbl } from '../einvoice/ubl.ts'
import { renderReceipt } from '../pdf/receipt.ts'
import { renderPdf } from '../pdf/render.ts'
import { BUILTIN_TEMPLATES, sanitizeTemplate, type Template } from '../pdf/template.ts'
import type { ValidationResult } from '../validation/validator.ts'
import { exceeded, openLines, orderStatus, readChain } from './chain.ts'
import { DEFAULT_PREFS, rules } from './defaults.ts'
import { accountNames, accounts, docAccount, ensureAccounts, knownAccount, payee, syncCompany } from './accounts.ts'
import { bankOpen } from './bank.ts'
import { closedUntil, isClosed } from './closing.ts'
import { cashOn } from './cashbook.ts'
import { lowCount, moveForDoc, shortages } from './stock.ts'
import { dropPayment, putPayment } from './entries.ts'
import type { Fetch, SyncFolder } from '../cloud/store.ts'
import { cloudNotice } from './cloud.ts'
import { cardDevice } from './cards.ts'
import { followUp, type SourceDoc } from './followup.ts'
import type { EricHost } from '../elster/eric.ts'
import { elsterSettle } from './elster.ts'
import { fintsFault } from './fints.ts'
import { shopCount, shopDone, shopFault, shopHold } from './shops.ts'
import { vatDue, vatShown } from './vat.ts'
import { beforeCompany, beforePrefs, tillFlag, tillForget, tillReady } from './till.ts'
import { timer } from './times.ts'
import { moved } from './move.ts'
import { guardNotice, keepStand } from './watch.ts'
import { copyWork, releaseLines, worksheets, workState } from './work.ts'
import type { DatevPack } from './exports.ts'
import { formatNumber, sequenceKey, validFormat } from './numbering.ts'
import type { AppState, CheckResult, Contact, DocDetail, DocSummary, PayStatus, Person, Prefs, Product } from './types.ts'
import { safeName } from './zip.ts'

export const VERSION = '0.8.0'
export interface Secrets { encrypt(s: string): Promise<string>; decrypt(s: string): Promise<string> }
/** Lange Arbeiten, die nur lesen. Auf dem Server laufen sie in einem eigenen Faden, damit die übrigen Personen nicht warten. */
export interface Heavy {
  copy(target: string): Promise<void>
  archive(from: string, to: string, target: string): Promise<{ name: string; count: number; log: Record<string, unknown> }>
  datev(from: string, to: string, docs: boolean, target: string): Promise<Omit<DatevPack, 'files'> & { files: number }>
  /** Wartet, bis nichts mehr liest. Danach darf die Datenbank ausgetauscht werden. */
  idle(): Promise<void>
}
export interface AppOptions {
  /** Fehlt am Rechner, dort wartet nur, wer die Arbeit selbst angestoßen hat. */
  heavy?: Heavy
  /** Nur lesen, etwa für ein Archiv neben dem laufenden Programm */
  readOnly?: boolean
  dataDir: string; fontsDir: string; secrets: Secrets
  /** Kennung einer weiteren Firma. Steht im Namen automatischer Sicherungen, damit sich zwei Firmen im selben Ordner nicht in die Quere kommen. */
  tag?: string
  /** Netzzugang der Cloud-Sicherung. Das fertige Programm nutzt den Netzdienst des Systems mit dessen Zertifikaten und Proxy. */
  fetch?: Fetch
  syncFolders?(): SyncFolder[]
  /** Wer gerade arbeitet, für das Protokoll. Das gibt es nur auf dem Server mit mehreren Benutzern. */
  actor?(): string | null
  /** Dieselbe Person mit ihrer Kennung. Ihr gehören die eigenen Zeiteinträge und die laufende Zeitmessung. */
  user?(): { id: string; name: string } | null
  /** Wer mit dieser Firma arbeitet und was die Person darf, für die Verfahrensdokumentation */
  people?(): Person[]
  /** Läuft als Server. `split`: Das Programm arbeitet mit einem Datenbankbenutzer, der die Sperren nicht aufheben kann. */
  server?: { database: 'PostgreSQL' | 'SQLite'; split: boolean }
  /** Fester Ordner für die tägliche Sicherung. Auf dem Server wählt ihn niemand aus. */
  backupDir?: string
  /** Module, die es hier nicht gibt, etwa die Kasse auf dem Server */
  without?: readonly ModuleId[]
  /** Andere Datenbank als die Datei im Datenordner, zum Beispiel PostgreSQL auf dem Server */
  database?(path: string): Raw
  validate(bytes: Uint8Array, name?: string): Promise<ValidationResult>
  /** Nachgebaute TSE auf diesem Rechner, nur zum Entwickeln und Testen. Ihre Belege tragen immer den Aufdruck „Test“. */
  tseUrl?: string
  /** Nachgebaute Geräte auf diesem Rechner, nur zum Entwickeln und Testen: Anschlüsse von Kartengerät und Epson-Dienst, Adresse der SumUp-Schnittstelle. Das eigene Netz bleibt dabei unberührt. */
  devices?: { zvt?: number[]; epson?: number[]; sumup?: string; lan?: false }
  /** Nachgebaute Shops auf diesem Rechner, nur zum Entwickeln und Testen */
  shops?: { shopify?: string; amazon?: string }
  /** Nachgebaute Bank auf diesem Rechner, nur zum Entwickeln und Testen. Sonst sind für den Kontoabruf nur verschlüsselte Adressen erlaubt. */
  bankUrl?: string
  /** ERiC, die Bibliothek der Steuerverwaltung, in einem eigenen Prozess. Fehlt in der Browser-Demo. */
  elster?: EricHost
}
/** Ergänzt einen Beleg beim Festschreiben. `patch` läuft vor dem Erzeugen der Dateien, `commit` in derselben Transaktion wie der Beleg. */
export interface FinalHook { patch(number: string): Promise<Partial<DocData>>; commit(id: number, number: string): void }
type Series = keyof Prefs['numberFormats']
interface DocRow { id: number; status: 'draft' | 'final'; kind: DocKind; number: string | null; series: string; date: string; partner: string; net: string; tax: string; gross: string; due_date: string | null; data: string; report: string | null; rev: number; saved_by: string | null; ready: string | null }
const enc = new TextEncoder()
/** Zeilen nach einer Nummer geordnet, damit niemand für jeden Beleg alle Zeilen durchsehen muss. */
const groupBy = <T>(list: T[], key: (x: T) => number): Map<number, T[]> => { const m = new Map<number, T[]>(); for (const x of list) { const k = key(x), l = m.get(k); if (l) l.push(x); else m.set(k, [x]) } return m }
/** Welche Wörter eines Lieferanten welchen Artikel meinen, lernt das Programm nebenbei. */
const known = ({ alias: _a, ...x }: Omit<Product, 'id'>) => x

export class App {
  db: Db
  opt: AppOptions
  private queue: Promise<unknown> = Promise.resolve()
  constructor(opt: AppOptions) {
    this.opt = opt
    mkdirSync(opt.dataDir, { recursive: true })
    this.db = this.open(join(opt.dataDir, 'neu-rechnung.db'))
    if (opt.readOnly) return
    // Updates kommen von selbst. Das Protokoll hält deshalb fest, ab wann welche Version im Einsatz war.
    const from = this.setting<string>('version') ?? null
    if (from !== VERSION && this.setting('company')) this.db.tx(() => { this.db.audit('version', 'program', null, { from, to: VERSION }); this.setSetting('version', VERSION) })
    ensureAccounts(this); elsterSettle(this)
  }
  private open(file: string): Db { const db = new Db(file, this.opt.database?.(file)); if (this.opt.actor) db.actor = this.opt.actor; return db }
  close(): void { tillForget(this); keepStand(this); this.db.raw.close() }

  /** Reiht Vorgänge auf, die Nummern vergeben. So entsteht nie eine Lücke oder doppelte Nummer. */
  lock<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn)
    this.queue = run.catch(() => undefined)
    return run
  }

  // ---- Einstellungen ----
  setting<T>(key: string): T | undefined { const r = this.db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key); return r ? (JSON.parse(r.value) as T) : undefined }
  setSetting(key: string, value: unknown): void { this.db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value)) }
  company(): Company { const c = this.setting<Company>('company'); if (!c) throw new AppError('no_company'); return c }
  prefs(): Prefs {
    const p = this.setting<Partial<Prefs>>('prefs') ?? {}
    return { ...DEFAULT_PREFS, ...p, modules: MODULES.filter((m) => (p.modules ?? DEFAULT_PREFS.modules).includes(m) && !this.opt.without?.includes(m)), numberFormats: { ...DEFAULT_PREFS.numberFormats, ...p.numberFormats }, datev: { ...DEFAULT_PREFS.datev, ...p.datev } }
  }
  state(): AppState {
    const company = this.setting<Company>('company') ?? null
    const n = (s: string) => Number(this.db.get<{ n: number }>(s)!.n), prefs = this.prefs()
    return { moved: moved(this), ready: n("SELECT count(*) n FROM documents WHERE status = 'draft' AND ready IS NOT NULL"), setup: !!company, company, accounts: accounts(this), cashbook: cashOn(this), cloud: cloudNotice(this), guard: guardNotice(this), closed: closedUntil(this), prefs, version: VERSION, dataDir: this.opt.dataDir, overdueCount: company ? this.listDocs({ status: 'final' }).filter((d) => d.payStatus === 'overdue').length : 0, incomingNew: n("SELECT count(*) n FROM incoming WHERE status = 'new'"), bankOpen: bankOpen(this), stockLow: prefs.modules.includes('stock') ? lowCount(this) : 0, shopOpen: company && prefs.modules.includes('shops') ? shopCount(this) : 0, shopFault: prefs.modules.includes('shops') ? shopFault(this) : null, shopHold: prefs.modules.includes('shops') ? shopHold(this) : null, bankFault: prefs.modules.includes('bank') ? fintsFault(this) : null, vat: { shown: !!company && vatShown(this), due: company ? vatDue(this) : null }, timer: timer(this), till: tillFlag(this), card: cardDevice(this)?.provider ?? null, companies: [] }
  }
  saveCompany(input: Company): Company {
    let c = input
    if (!c.name?.trim()) throw new AppError('required', 'name')
    const before = this.setting<Company>('company')
    beforeCompany(this, before, c)
    this.db.tx(() => {
      c = syncCompany(this, before, c)
      this.setSetting('company', c)
      // Vom Logo zählt nur, ob es ein anderes ist.
      const plain = ({ logo, ...x }: Company) => ({ ...x, ...(logo ? { logo: sha256(logo) } : {}) })
      if (before) this.db.change('company', null, plain(before), plain(c)); else this.db.audit('create', 'company', null, plain(c))
    })
    return c
  }
  savePrefs(p: Partial<Prefs>): Prefs {
    const cur = this.prefs(), next = { ...cur, ...p }
    for (const [k, f] of Object.entries(next.numberFormats)) if (!validFormat(f)) throw new AppError('number_format', k)
    if (!validNamePattern(next.fileName)) throw new AppError('file_name')
    beforePrefs(this, cur, next)
    this.db.tx(() => {
      this.setSetting('prefs', next)
      if (JSON.stringify(cur.numberFormats) !== JSON.stringify(next.numberFormats)) this.db.audit('update', 'number_formats', null, { from: cur.numberFormats, to: next.numberFormats })
      this.db.change('prefs', null, rules(cur), rules(next))
    })
    return next
  }

  // ---- Nummern ----
  peekNumber(series: Series, date: string): { key: string; seq: number; number: string } {
    const fmt = this.prefs().numberFormats[series], key = sequenceKey(series, fmt, date)
    const seq = this.db.get<{ next: number }>('SELECT next FROM sequences WHERE key = ?', key)?.next ?? 1
    return { key, seq, number: formatNumber(fmt, date, seq) }
  }
  /** Nur in einer Transaktion aufrufen. */
  takeNumber(p: { key: string; seq: number }): void {
    const cur = this.db.get<{ next: number }>('SELECT next FROM sequences WHERE key = ?', p.key)?.next ?? 1
    if (cur !== p.seq) throw new AppError('number_race')
    if (moved(this)) throw new AppError('moved')
    this.db.run('INSERT INTO sequences (key, next) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET next = excluded.next', p.key, p.seq + 1)
  }
  /** Startnummer beim Umstieg von einem anderen Programm. Zurücksetzen ist nicht möglich. */
  setNextNumber(series: Series, next: number): string {
    const p = this.peekNumber(series, localToday())
    if (!Number.isInteger(next) || next < p.seq || next > 9_999_999) throw new AppError('number_back', String(p.seq))
    this.db.tx(() => {
      this.db.run('INSERT INTO sequences (key, next) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET next = excluded.next', p.key, next)
      this.db.audit('sequence', 'number', p.key, { from: p.seq, to: next })
    })
    return this.peekNumber(series, localToday()).number
  }

  // ---- Kontakte und Produkte ----
  listContacts(): Contact[] { return this.db.all<{ id: number; data: string }>('SELECT id, data FROM contacts WHERE archived = 0 ORDER BY lower(name)').map((r) => ({ ...(JSON.parse(r.data) as Contact), id: r.id })) }
  saveContact(c: Omit<Contact, 'id'> & { id?: number }): Contact { return this.db.tx(() => this.saveContactRow(c)) }
  /** Nur in einer Transaktion aufrufen. */
  saveContactRow(c: Omit<Contact, 'id'> & { id?: number }): Contact {
    if (!c.name?.trim()) throw new AppError('required', 'name')
    const { id: old, ...data } = c, now = new Date().toISOString()
    const was = old === undefined ? undefined : this.db.get<{ data: string }>('SELECT data FROM contacts WHERE id = ?', old)
    const id = old ?? this.db.run('INSERT INTO contacts (id, name, data, updated_at) VALUES ((SELECT max(n) + 1 FROM (SELECT coalesce(max(id), 0) n FROM contacts UNION ALL SELECT CAST(? AS INTEGER)) s), ?, ?, ?)', this.setting<number>('contactSeq') ?? 0, data.name, '{}', now)
    // Übernommene Kundennummern können in denselben Bereich fallen, daher die nächste freie Nummer.
    const taken = (n: number) => !!this.db.get("SELECT 1 FROM contacts WHERE id <> ? AND json_extract(data, '$.customerNo') = ?", id, String(n))
    if (!data.customerNo) { let n = 10000 + id; while (taken(n)) n++; data.customerNo = String(n) }
    this.db.run('UPDATE contacts SET name = ?, data = ?, updated_at = ? WHERE id = ?', data.name.trim(), JSON.stringify(data), now, id)
    this.db.change('contact', id, was ? (JSON.parse(was.data) as object) : null, data)
    return { ...data, id }
  }
  archiveContact(id: number): void { this.db.tx(() => { this.db.run('UPDATE contacts SET archived = 1 WHERE id = ?', id); this.db.audit('archive', 'contact', id) }) }
  listProducts(): Product[] { return this.db.all<{ id: number; data: string }>('SELECT id, data FROM products WHERE archived = 0 ORDER BY lower(name)').map((r) => ({ ...(JSON.parse(r.data) as Product), id: r.id })) }
  /** Auch archivierte Artikel, damit alte Belege und Bewegungen lesbar bleiben */
  product(id: number): Product | undefined { const r = this.db.get<{ data: string }>('SELECT data FROM products WHERE id = ?', id); return r && { ...(JSON.parse(r.data) as Product), id } }
  saveProduct(p: Omit<Product, 'id'> & { id?: number }): Product { return this.db.tx(() => this.saveProductRow(p)) }
  /** Nur in einer Transaktion aufrufen. */
  saveProductRow(p: Omit<Product, 'id'> & { id?: number; onHand?: string }): Product {
    if (!p.name?.trim()) throw new AppError('required', 'name')
    const { id: old, onHand: _live, ...rest } = p, now = new Date().toISOString(), gtin = cleanCode(rest.gtin) || undefined, data = { ...rest, gtin }
    // Ein Scan muss immer genau einen Artikel treffen.
    if (gtin) { const same = byCode(this.listProducts().filter((x) => x.id !== old && x.gtin), gtin); if (same?.gtin) throw new AppError('gtin_taken', same.name) }
    const before = old === undefined ? undefined : this.db.get<{ data: string; updated_at: string }>('SELECT data, updated_at FROM products WHERE id = ?', old)
    const id = old ?? this.db.run('INSERT INTO products (name, data, updated_at) VALUES (?, ?, ?)', data.name.trim(), JSON.stringify(data), now)
    if (old !== undefined) this.db.run('UPDATE products SET name = ?, data = ?, updated_at = ? WHERE id = ?', data.name.trim(), JSON.stringify(data), now, id)
    // „+ 0“ hält PostgreSQL davon ab, für einen Artikel die Preise aller Artikel von hinten durchzusehen.
    const price = shelf(data), last = old === undefined ? undefined : this.db.get<{ price: string }>('SELECT price FROM product_prices WHERE product_id = ? ORDER BY id + 0 DESC LIMIT 1', id)?.price
    // Der bisherige Preis eines älteren Artikels galt mindestens seit seiner letzten Änderung.
    if (last === undefined && before) { const was = shelf(JSON.parse(before.data) as Product); if (was !== price) this.db.run('INSERT INTO product_prices (product_id, price, at) VALUES (?,?,?)', id, was, before.updated_at) }
    if (last !== price) this.db.run('INSERT INTO product_prices (product_id, price, at) VALUES (?,?,?)', id, price, last === undefined && before && shelf(JSON.parse(before.data) as Product) === price ? before.updated_at : now)
    this.db.change('product', id, before ? known(JSON.parse(before.data) as Product) : null, known(data))
    return { ...data, id }
  }
  archiveProduct(id: number): void { this.db.tx(() => { this.db.run('UPDATE products SET archived = 1 WHERE id = ?', id); this.db.audit('archive', 'product', id) }) }

  // ---- Vorlagen ----
  listTemplates(): Template[] {
    return [...BUILTIN_TEMPLATES, ...this.db.all<{ id: string; data: string }>('SELECT id, data FROM templates ORDER BY lower(name)').map((r) => ({ ...sanitizeTemplate(JSON.parse(r.data)), id: r.id }))]
  }
  template(id: string): Template { const all = this.listTemplates(); return all.find((t) => t.id === id) ?? all.find((t) => t.id === this.prefs().defaultTemplate) ?? BUILTIN_TEMPLATES[0] }
  templateFor(kind: DocKind): string { return this.listTemplates().find((t) => t.defaultFor.includes(kind))?.id ?? this.prefs().defaultTemplate }
  saveTemplate(x: Partial<Template>): Template {
    const t = sanitizeTemplate(x as Partial<Template> & Record<string, unknown>)
    if (!t.id || BUILTIN_TEMPLATES.some((b) => b.id === t.id)) t.id = `t-${crypto.randomUUID()}`
    const now = new Date().toISOString()
    this.db.tx(() => {
      // Je Belegart gibt es höchstens eine Standardvorlage.
      for (const o of this.listTemplates()) if (!o.builtin && o.id !== t.id && o.defaultFor.some((k) => t.defaultFor.includes(k))) { const next = { ...o, defaultFor: o.defaultFor.filter((k) => !t.defaultFor.includes(k)) }; this.db.run('UPDATE templates SET data = ? WHERE id = ?', JSON.stringify(next), o.id); this.db.change('template', o.id, o, next) }
      const was = this.db.get<{ data: string }>('SELECT data FROM templates WHERE id = ?', t.id)
      this.db.run('INSERT INTO templates (id, name, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, data = excluded.data, updated_at = excluded.updated_at', t.id, t.name, JSON.stringify(t), now)
      this.db.change('template', t.id, was ? (JSON.parse(was.data) as object) : null, t)
    })
    return t
  }
  deleteTemplate(id: string): void {
    this.db.tx(() => { const was = this.db.get<{ data: string }>('SELECT data FROM templates WHERE id = ?', id); if (!was) return; this.db.run('DELETE FROM templates WHERE id = ?', id); this.db.change('template', id, JSON.parse(was.data) as object, null) })
    if (this.prefs().defaultTemplate === id) this.savePrefs({ defaultTemplate: 'classic' })
  }
  importTemplate(json: string): Template {
    let x: Record<string, unknown>
    try { x = JSON.parse(json) as Record<string, unknown> } catch { throw new AppError('template_invalid') }
    if (!x || typeof x !== 'object' || typeof x.layout !== 'string') throw new AppError('template_invalid')
    return this.saveTemplate({ ...x, id: '' } as Partial<Template>)
  }

  // ---- Belege ----
  /** Offene Beträge und Zustände aller festgeschriebenen Belege. */
  private payStates(rows: DocRow[]): Map<number, { open: string; status: PayStatus; refund: string }> {
    const today = localToday()
    const docs = rows.filter((r) => r.status === 'final')
    const paid = new Map<number, string>()
    for (const p of this.db.all<{ doc_id: number; amount: string }>('SELECT doc_id, amount FROM live_payments WHERE doc_id IS NOT NULL')) paid.set(p.doc_id, m2(dec(paid.get(p.doc_id)).plus(dec(p.amount))))
    const links = this.db.all<{ doc_id: number; ref_id: number; kind: DocKind }>('SELECT doc_id, ref_id, kind FROM doc_links'), to = groupBy(links, (l) => l.ref_id), of = groupBy(links, (l) => l.doc_id)
    const gross = new Map(docs.map((d) => [d.id, d.gross])), voids = new Set(this.db.all<{ doc_id: number }>('SELECT doc_id FROM doc_voids').map((r) => r.doc_id))
    const chain = docs.some((d) => d.kind === 'order' || d.kind === 'delivery') ? readChain(this) : undefined
    const by = (ref: number, kind: DocKind) => (to.get(ref) ?? []).filter((l) => l.kind === kind)
    const inherited = (id: number): string => (of.get(id) ?? []).filter((l) => l.kind === 'correction').reduce((s, l) => m2(dec(s).plus(dec(paid.get(l.ref_id))).plus(dec(inherited(l.ref_id)))), '0.00')
    const out = new Map<number, { open: string; status: PayStatus; refund: string }>()
    for (const d of docs) {
      const set = (status: PayStatus, open = '0.00', refund = dec(0)) => out.set(d.id, { open, status, refund: refund.gt(0) ? m2(refund) : '0.00' })
      if (!DOC_TYPES[d.kind].isInvoice) {
        const linked = !!to.get(d.id)?.some((l) => !voids.has(l.doc_id))
        set(voids.has(d.id) ? (d.kind === 'quote' ? 'declined' : 'cancelled') : d.kind === 'order' || d.kind === 'delivery' ? orderStatus(chain!, d.id, linked) : linked ? 'settled' : 'none')
        continue
      }
      const got = dec(paid.get(d.id)).plus(dec(inherited(d.id)))
      if (by(d.id, 'cancellation').length) { set('cancelled', '0.00', got); continue }
      if (by(d.id, 'correction').length) { set('corrected'); continue }
      // Eine Erstattung ohne Bezug auf eine Rechnung wird direkt ausgezahlt, sonst zählt sie bei der Rechnung.
      if (d.kind === 'cancellation' || d.kind === 'credit_note') { set('settled', '0.00', d.kind === 'credit_note' && !of.has(d.id) ? dec(d.gross).plus(got) : dec(0)); continue }
      const credits = by(d.id, 'credit_note').reduce((s, l) => s.plus(dec(gross.get(l.doc_id))), dec(0))
      const total = dec(d.gross).minus(credits)
      const open = total.minus(got)
      if (total.gte(0) ? open.lte(0) : open.gte(0)) set('paid', '0.00', open.abs())
      else set(d.due_date && d.due_date < today ? 'overdue' : got.gt(0) ? 'partial' : 'open', m2(open))
    }
    return out
  }
  private kept?: { db: Db; writes: number; day: string; rows: DocSummary[] }
  /** Alle Belege mit ihrem Zustand. Das Ergebnis gilt, bis etwas geschrieben wird oder ein neuer Tag beginnt. */
  private summaries(): DocSummary[] {
    const day = localToday(), k = this.kept; if (k && k.db === this.db && k.writes === this.db.writes && k.day === day) return k.rows
    const sent = new Map(this.db.all<{ doc_id: number; at: string }>('SELECT doc_id, max(sent_at) at FROM mail_log WHERE doc_id IS NOT NULL GROUP BY doc_id').map((r) => [r.doc_id, r.at]))
    const levels = new Map<number, number>()
    for (const d of this.db.all<{ level: number; doc_ids: string }>('SELECT level, doc_ids FROM dunnings')) for (const id of JSON.parse(d.doc_ids) as number[]) levels.set(id, Math.max(levels.get(id) ?? 0, d.level))
    const all = this.db.all<DocRow>("SELECT id, status, kind, number, date, partner, net, gross, due_date, ready FROM documents ORDER BY status = 'final', date DESC, id DESC"), states = this.payStates(all)
    const rows = all.map((r): DocSummary => { const s = states.get(r.id); return { id: r.id, status: r.status, kind: r.kind, number: r.number, date: r.date, dueDate: r.due_date, partner: r.partner, net: r.net, gross: r.gross, open: s?.open ?? '0.00', refund: s?.refund ?? '0.00', payStatus: s?.status ?? 'draft', sentAt: sent.get(r.id) ?? null, dunningLevel: levels.get(r.id) ?? 0, ready: r.ready && r.status === 'draft' ? (JSON.parse(r.ready) as DocSummary['ready']) : null } })
    this.kept = { db: this.db, writes: this.db.writes, day, rows }
    return rows
  }
  listDocs(f: { status?: 'draft' | 'final'; kinds?: DocKind[]; q?: string; from?: string; to?: string } = {}): DocSummary[] {
    const q = f.q?.trim().toLocaleLowerCase('de')
    return this.summaries()
      .filter((r) => (!f.status || r.status === f.status) && (!f.kinds || f.kinds.includes(r.kind)) && (!f.from || r.date >= f.from) && (!f.to || r.date <= f.to)
        && (!q || `${r.number ?? ''} ${r.partner} ${r.gross.replace('.', ',')}`.toLocaleLowerCase('de').includes(q)))
      .map((r) => ({ ...r }))
  }
  private row(id: number): DocRow { const r = this.db.get<DocRow & Record<string, never>>('SELECT * FROM documents WHERE id = ?', id); if (!r) throw new AppError('not_found'); return r }
  /** Entstand der Beleg an der Kasse? Dann gehören auch Storno und Rückgabe dorthin, solange sie in Betrieb ist. */
  tillDoc(id: number): boolean { return tillReady(this) && !!this.db.get('SELECT 1 FROM till_receipts WHERE doc_id = ?', id) }
  source(id: number): SourceDoc { const r = this.row(id); if (r.status !== 'final') throw new AppError('not_final'); return { id, number: r.number!, date: r.date, data: JSON.parse(r.data) } }
  getDoc(id: number): DocDetail {
    const r = this.row(id), data = JSON.parse(r.data) as DocData, names = accountNames(this)
    const sum = this.summaries().find((d) => d.id === id)!
    return {
      ...sum, rev: r.rev, data, totals: computeTotals(data), report: r.report ? (JSON.parse(r.report) as ValidationReport) : null,
      artifacts: this.db.all('SELECT id, role, name, mime, sha256, length(bytes) size FROM artifacts WHERE doc_id = ? ORDER BY id', id),
      till: this.tillDoc(id), payments: this.db.all<DocDetail['payments'][number] & { account: string | null; tx: string | null }>('SELECT p.id, p.date, p.amount, p.type, p.note, p.id NOT IN (SELECT id FROM live_payments WHERE doc_id = p.doc_id) voided, p.bank_tx IS NOT NULL bank, p.cash, p.till_receipt till, p.cash_id cashNo, p.account, t.account tx FROM payments p LEFT JOIN bank_tx t ON t.id = p.bank_tx WHERE p.doc_id = ? AND p.undoes IS NULL ORDER BY p.date, p.id', id).map(({ tx, ...p }) => ({ ...p, account: names({ account: p.account, tx })?.label ?? null })),
      links: [
        ...this.db.all<{ id: number; number: string; kind: DocKind }>('SELECT d.id, d.number, d.kind FROM doc_links l JOIN documents d ON d.id = l.ref_id WHERE l.doc_id = ?', id).map((x) => ({ ...x, direction: 'from' as const })),
        ...this.db.all<{ id: number; number: string; kind: DocKind }>('SELECT d.id, d.number, d.kind FROM doc_links l JOIN documents d ON d.id = l.doc_id WHERE l.ref_id = ?', id).map((x) => ({ ...x, direction: 'to' as const })),
      ],
      mails: this.db.all('SELECT to_addr, cc, subject, files, sent_at FROM mail_log WHERE doc_id = ? ORDER BY id', id),
    }
  }
  newDraft(kind: DocKind = 'invoice'): DocData {
    const p = this.prefs(), c = this.company(), today = localToday()
    return {
      kind, date: today, serviceDate: ['recurring_invoice', 'collective', 'quote', 'order'].includes(kind) ? undefined : today, dueDate: DOC_TYPES[kind].isInvoice ? addDays(today, p.paymentDays) : undefined,
      validUntil: kind === 'quote' ? addDays(today, 30) : undefined, partner: { name: '', country: 'DE' },
      lines: [{ id: Math.random().toString(36).slice(2, 10), name: '', qty: '1', unit: 'C62', unitPrice: '', taxCase: c.smallBusiness && kind !== 'self_billing' ? 'KU' : 'S19' }],
      payment: 'transfer', eformat: DOC_TYPES[kind].isInvoice ? p.defaultEFormat : 'pdf', templateId: this.templateFor(kind), language: p.docLanguage,
    }
  }
  /** `rev` nennt den Stand, von dem die Eingaben ausgehen. Hat inzwischen jemand anderes gesichert, bleibt dessen Stand stehen. */
  saveDraft(data: DocData, id?: number, recurringId?: number, rev?: number | null): number {
    const t = computeTotals(data), now = new Date().toISOString(), type = DOC_TYPES[data.kind], who = this.opt.user?.()?.name ?? null
    if (!type) throw new AppError('not_found')
    const v = [data.kind, type.series, data.date || localToday(), data.partner.name ?? '', data.contactId ?? null, t.net, t.tax, t.gross, data.dueDate ?? null, JSON.stringify(data)]
    if (id === undefined) return this.db.run("INSERT INTO documents (status, kind, series, date, partner, contact_id, net, tax, gross, due_date, data, created_at, recurring_id, saved_by) VALUES ('draft',?,?,?,?,?,?,?,?,?,?,?,?,?)", ...v, now, recurringId ?? null, who)
    const old = this.row(id)
    if (old.status !== 'draft') throw new AppError('locked')
    this.sameDraft(id, rev, old)
    // Wer nach dem Vorlegen noch etwas ändert, legt neu vor.
    this.db.run('UPDATE documents SET kind=?, series=?, date=?, partner=?, contact_id=?, net=?, tax=?, gross=?, due_date=?, data=?, rev = rev + 1, saved_by = ?, ready = NULL WHERE id=?', ...v, who, id)
    releaseLines(this, id, data)
    return id
  }
  sameDraft(id: number, rev?: number | null, r = this.row(id)): void { if (typeof rev === 'number' && r.status === 'draft' && r.rev !== rev) throw new AppError('draft_changed', { by: r.saved_by, rev: r.rev }) }
  /** Legt einen fertigen Entwurf jemandem vor, der festschreiben darf, oder zieht ihn zurück. */
  readyDoc(id: number, on: boolean): void {
    const r = this.row(id); if (r.status !== 'draft') throw new AppError('locked')
    if (on) { const errors = this.check(JSON.parse(r.data) as DocData).issues.filter((i) => i.severity === 'error'); if (errors.length) throw new AppError('check_failed', errors) }
    this.db.run('UPDATE documents SET ready = ? WHERE id = ?', on ? JSON.stringify({ by: this.opt.user?.()?.name ?? '', at: new Date().toISOString() }) : null, id)
  }
  /** Ein Entwurf ist noch kein Beleg. Das Protokoll nennt nur Art, Datum und Betrag, damit vom Kunden nichts zurückbleibt. */
  deleteDraft(id: number): void { const r = this.row(id); if (r.status !== 'draft') throw new AppError('locked'); this.db.tx(() => { this.db.run('DELETE FROM documents WHERE id = ?', id); this.db.audit('delete', 'draft', id, { kind: r.kind, date: r.date, gross: r.gross }) }) }

  check(d: DocData): CheckResult {
    const c = payee(this, d), issues = checkDraft(d, c), totals = computeTotals(d)
    const cases = d.lines.map((l) => l.taxCase)
    const self = d.kind === 'self_billing'
    const ob = obligation({
      supplyDate: d.serviceDate ?? d.periodEnd ?? d.date, issueDate: d.date, gross: Math.abs(Number(totals.gross)), sellerCountry: self ? d.partner.country : c.country, buyerCountry: self ? c.country : d.partner.country,
      buyerIsBusiness: self || !d.partner.isPrivate, smallBusiness: !self && c.smallBusiness, turnoverAbove800k: c.turnoverAbove800k, smallAmountExcluded: cases.some((x) => ['RC13B', 'IC', 'RC_EU'].includes(x) || !!ossOf(x)),
    })
    if (DOC_TYPES[d.kind].isInvoice && d.eformat === 'pdf' && ob === 'mandatory') issues.push({ field: 'eformat', code: 'einvoice_required', severity: 'error' })
    for (const [i, r] of (d.preceding ?? []).entries()) {
      if (r.id === undefined) continue
      const taken = this.db.get<{ number: string }>("SELECT d.number FROM doc_links l JOIN documents d ON d.id = l.doc_id WHERE l.ref_id = ? AND l.kind IN ('cancellation','correction')", r.id)
      if (taken && ['cancellation', 'correction', 'credit_note'].includes(d.kind)) issues.push({ field: `preceding.${i}`, code: 'already_cancelled', severity: 'error', params: { number: taken.number } })
      if (taken || !['cancellation', 'correction', 'credit_note'].includes(d.kind)) continue
      // Mehr als der ursprüngliche Betrag darf nie zurückgehen: Storno ganz oder gar nicht, Erstattungen zusammen höchstens in Rechnungshöhe.
      const src = this.db.get<{ gross: string }>('SELECT gross FROM documents WHERE id = ?', r.id)
      const credits = this.db.all<{ number: string; gross: string }>("SELECT d.number, d.gross FROM doc_links l JOIN documents d ON d.id = l.doc_id WHERE l.ref_id = ? AND l.kind = 'credit_note'", r.id)
      const rest = dec(src?.gross).minus(credits.reduce((s, x) => s.plus(dec(x.gross)), dec(0)))
      if (d.kind === 'credit_note') { if (src && d.preceding!.length === 1 && dec(totals.gross).gt(rest)) issues.push({ field: 'lines', code: 'credit_exceeds', severity: 'error', params: { rest: m2(rest).replace('.', ',') } }) }
      else if (credits.length) issues.push({ field: `preceding.${i}`, code: 'already_credited', severity: 'error', params: { number: credits.map((x) => x.number).join(', ') } })
      else if (d.kind === 'cancellation' && src && !dec(totals.gross).eq(dec(src.gross).neg())) issues.push({ field: 'lines', code: 'cancel_differs', severity: 'error', params: { gross: m2(dec(src.gross).neg()).replace('.', ',') } })
    }
    if (d.lines.some((l) => l.trace?.length)) for (const i of exceeded(readChain(this, (d.preceding ?? []).flatMap((r) => (r.id === undefined ? [] : [r.id]))), d)) issues.push({ field: `lines.${i}.qty`, code: d.kind === 'delivery' ? 'over_delivery' : 'already_billed', severity: 'warning' })
    for (const s of shortages(this, d)) issues.push({ field: `lines.${s.line}.qty`, code: 'stock_short', severity: 'warning', params: { n: `${s.have.replace('.', ',')} ${unitLabel(s.product.unit)}` } })
    if (isClosed(this, d.date)) issues.push({ field: 'date', code: 'month_closed', severity: 'warning' })
    const work = workState(this, d)
    if (d.sheet !== false) for (const w of work.differs) issues.push({ field: `lines.${w.line}.qty`, code: 'work_differs', severity: 'warning', params: { n: w.qty } })
    return { issues, totals, obligation: ob, sheets: work.sheets }
  }

  async preview(d: DocData, tpl?: Partial<Template>, as?: Company): Promise<Uint8Array> {
    const template = tpl ? { ...sanitizeTemplate(tpl as Partial<Template> & Record<string, unknown>), id: 'preview' } : this.template(d.templateId)
    const own = this.setting<Company>('company'), c = as ?? (own ? payee(this, d, own) : undefined) ?? { name: 'Ihre Firma', country: 'DE', smallBusiness: false, turnoverAbove800k: false }
    const x = { data: d, company: c, number: 'ENTWURF', template, fontsDir: this.opt.fontsDir, draft: true }
    return d.paper && d.eformat === 'pdf' ? renderReceipt(x) : renderPdf(x)
  }

  fileName(title: string, number: string, date: string, p: Party): string {
    return safeName(fillName(this.prefs().fileName, { BELEGART: title.replace(/ \(.*\)/, ''), NUMMER: number, DATUM: date, JAHR: date.slice(0, 4), MONAT: date.slice(5, 7), KUNDE: p.name, KUNDENNUMMER: p.customerNo ?? '' }))
  }
  /** Erzeugt PDF und XML eines Belegs. Läuft vor der Festschreibung, damit nur Geprüftes gespeichert wird. */
  private async build(d: DocData, c: Company, number: string, sheets: { title: string; bytes: Uint8Array }[] = []): Promise<{ files: { role: string; name: string; mime: string; bytes: Uint8Array }[]; report: ValidationReport | null }> {
    const type = DOC_TYPES[d.kind], base = this.fileName(type.titleDe, number, d.date, d.partner), template = this.template(d.templateId)
    const common = { data: d, company: c, number, template, fontsDir: this.opt.fontsDir }
    // Stundennachweis und Aufmaß liegen als eigene Dateien bei und stecken bei XRechnung zusätzlich in der XML-Datei (BG-24).
    const extra = sheets.map((s, i) => ({ role: 'sheet', name: `${this.fileName(s.title, number, d.date, d.partner)}${sheets.findIndex((x) => x.title === s.title) < i ? `_${i + 1}` : ''}.pdf`, mime: 'application/pdf', bytes: s.bytes }))
    if (!type.isInvoice || d.eformat === 'pdf') return { files: [{ role: 'pdf', name: `${base}.pdf`, mime: 'application/pdf', bytes: await (d.paper ? renderReceipt : renderPdf)(common) }, ...extra], report: null }
    const x = d.eformat !== 'zugferd'
    const sem = toSemantic(d, c, number, x ? 'xrechnung' : 'zugferd')
    if (x && extra.length) sem.attachments = extra.map((f, i) => ({ id: `Anlage ${i + 1}`, description: sheets[i].title, name: f.name, mime: f.mime, bytes: f.bytes }))
    const xml = d.eformat === 'xrechnung-ubl' ? writeUbl(sem) : writeCii(sem)
    const pdf = await renderPdf(x ? common : { ...common, xml })
    const main = x ? { role: 'xml', name: `${base}.xml`, mime: 'application/xml', bytes: enc.encode(xml) } : { role: 'pdf', name: `${base}.pdf`, mime: 'application/pdf', bytes: pdf }
    const { report } = await this.opt.validate(main.bytes, main.name)
    if (!['valid', 'warnings'].includes(report.verdict)) throw new AppError('validation_failed', report.messages.filter((m: RuleMessage) => m.severity === 'fatal' || m.severity === 'error'))
    return { files: x ? [main, { role: 'pdf', name: `${base}_Ansicht.pdf`, mime: 'application/pdf', bytes: pdf }, ...extra] : [main, ...extra], report }
  }

  /** Schreibt einen Entwurf unveränderbar fest: prüfen, erzeugen, validieren, Nummer vergeben, protokollieren. */
  finalize(id: number, hook?: FinalHook): Promise<number> {
    return this.lock(async () => {
      const row = this.row(id)
      if (row.status !== 'draft') throw new AppError('locked')
      let d = JSON.parse(row.data) as DocData
      const c = payee(this, d), series = DOC_TYPES[d.kind].series
      const errors = this.check(d).issues.filter((i: FieldIssue) => i.severity === 'error')
      if (errors.length) throw new AppError('check_failed', errors)
      // Bargeld und Korrekturen von Kassenbelegen gehen nur über die Kasse, sonst fehlte dort die Gegenbuchung.
      if (!hook && (d.payment === 'cash' || (d.preceding ?? []).some((p) => p.id !== undefined && this.tillDoc(p.id)))) throw new AppError('till_only')
      const num = this.peekNumber(series, d.date), sheets = await worksheets(this, id, d, c, num.number)
      if (hook) {
        // Eine Signatur der TSE lässt sich nicht zurücknehmen. Deshalb muss vorher feststehen, dass der Beleg gelingt.
        if (d.eformat !== 'pdf') await this.build(d, c, num.number, sheets)
        d = { ...d, ...(await hook.patch(num.number)) }
      }
      const { files, report } = await this.build(d, c, num.number, sheets), data = hook ? JSON.stringify(d) : row.data
      const { logo: _logo, ...snapshot } = c
      const now = new Date().toISOString(), t = computeTotals(d)
      this.db.tx(() => {
        if (this.row(id).data !== row.data) throw new AppError('changed_meanwhile')
        this.takeNumber(num)
        for (const f of files) this.db.run('INSERT INTO artifacts (doc_id, role, name, mime, sha256, bytes, created_at) VALUES (?,?,?,?,?,?,?)', id, f.role, f.name, f.mime, sha256(f.bytes), f.bytes, now)
        const refs = new Set([...(d.preceding ?? []).map((r) => r.id), ...(d.sourceIds ?? [])].filter((x): x is number => x !== undefined && !!this.db.get("SELECT 1 FROM documents WHERE id = ? AND status = 'final'", x)))
        for (const ref of refs) this.db.run('INSERT INTO doc_links (doc_id, ref_id, kind) VALUES (?,?,?)', id, ref, d.kind)
        this.db.run("UPDATE documents SET status = 'final', data = ?, number = ?, net = ?, tax = ?, gross = ?, company = ?, report = ?, finalized_at = ? WHERE id = ?", data, num.number, t.net, t.tax, t.gross, JSON.stringify(snapshot), report ? JSON.stringify(report) : null, now, id)
        moveForDoc(this, id, d); shopDone(this, id, d)
        this.db.audit('finalize', 'document', id, { number: num.number, kind: d.kind, gross: t.gross, hash: this.db.docHash(id) })
        hook?.commit(id, num.number)
      })
      return id
    })
  }

  /** Legt einen Folgebeleg als Entwurf an. `more` sind weitere Quellen (Abschläge oder Lieferscheine), `pick` die gewählten Wahlpositionen eines Angebots. */
  createFollowUp(id: number, kind: DocKind | 'copy', more: number[] = [], pick: string[] = [], till = false): number {
    const row = this.row(id), src: SourceDoc = row.status === 'final' ? this.source(id) : { id, number: '', date: row.date, data: JSON.parse(row.data) }
    if (kind !== 'copy' && row.status !== 'final') throw new AppError('not_final')
    if (kind !== 'copy' && !till && this.tillDoc(id)) throw new AppError('till_only')
    const next = kind === 'copy' ? undefined : DOC_TYPES[kind], before = DOC_TYPES[row.kind], others = more.map((x) => this.source(x))
    if (row.status === 'final' && kind !== 'copy' && this.db.get('SELECT 1 FROM doc_voids WHERE doc_id = ?', id)) throw new AppError('doc_void')
    if (kind !== 'copy') for (const s of [src, ...others]) {
      let lines = s.data.lines.flatMap(({ optional, ...l }) => (optional && !pick.includes(l.id) ? [] : [l]))
      // Aus Auftrag und Lieferschein kommt nur, was noch nicht geliefert oder berechnet ist.
      if ((s.data.kind === 'order' || s.data.kind === 'delivery') && (kind === 'delivery' || (next!.isInvoice && !['partial', 'prepayment'].includes(kind)))) lines = openLines(readChain(this), lines, kind === 'delivery' ? 'delivery' : 'invoice')
      if (!lines.length) throw new AppError(kind === 'delivery' ? 'all_delivered' : 'all_billed', s.number)
      s.data = { ...s.data, lines }
    }
    const d = followUp(src, kind, this.prefs().paymentDays, others)
    d.templateId = kind === 'copy' ? d.templateId : this.templateFor(d.kind)
    const type = DOC_TYPES[d.kind]
    if (type.isInvoice && !before.isInvoice && kind !== 'copy') d.eformat = this.listContacts().find((c) => c.id === d.contactId)?.eformat ?? (this.company().smallBusiness ? 'zugferd' : this.prefs().defaultEFormat)
    if (!type.isInvoice) d.eformat = 'pdf'
    if (['cancellation', 'correction', 'credit_note'].includes(d.kind)) {
      const bad = this.check(d).issues.find((i) => i.code === 'already_cancelled' || i.code === 'already_credited')
      if (bad) throw new AppError(bad.code, bad.params?.number)
    }
    if (d.kind !== 'correction') return this.saveDraft(d)
    return this.db.tx(() => { const n = this.saveDraft(d); copyWork(this, id, src.data, n, d); return n })
  }
  /** Nachweise zu einem Entwurf, wie sie der Rechnung beiliegen werden */
  async sheets(id: number): Promise<{ title: string; bytes: Uint8Array }[]> { return worksheets(this, id, { ...this.getDoc(id).data, sheet: undefined }, this.company()) }
  /** Noch nicht berechnete Lieferscheine desselben Kunden für eine Sammelrechnung. */
  openDeliveries(id: number): DocSummary[] {
    const row = this.db.get<{ contact_id: number | null; partner: string }>('SELECT contact_id, partner FROM documents WHERE id = ?', id)
    if (!row) throw new AppError('not_found')
    const ids = new Set(this.db.all<{ id: number }>("SELECT id FROM documents WHERE status = 'final' AND kind = 'delivery' AND partner = ? AND contact_id IS ?", row.partner, row.contact_id).map((r) => r.id))
    return this.listDocs({ status: 'final', kinds: ['delivery'] }).filter((d) => d.id !== id && ids.has(d.id) && d.payStatus === 'unbilled')
  }
  /** Angebot abgelehnt, Auftrag oder Lieferschein storniert. Rechnungen brauchen dafür immer einen Stornobeleg. */
  voidDoc(id: number, on: boolean): void {
    const row = this.row(id)
    if (row.status !== 'final' || DOC_TYPES[row.kind].isInvoice) throw new AppError('locked')
    const later = this.db.get<{ number: string }>('SELECT d.number FROM doc_links l JOIN documents d ON d.id = l.doc_id WHERE l.ref_id = ? AND l.doc_id NOT IN (SELECT doc_id FROM doc_voids)', id)
    if (on && later) throw new AppError('void_linked', later.number)
    this.db.tx(() => {
      if (on) this.db.run('INSERT INTO doc_voids (doc_id, at) VALUES (?, ?) ON CONFLICT DO NOTHING', id, new Date().toISOString()); else this.db.run('DELETE FROM doc_voids WHERE doc_id = ?', id)
      moveForDoc(this, id, JSON.parse(row.data) as DocData, on ? 'void' : 'restore')
      this.db.audit(on ? 'void' : 'unvoid', 'document', id, { number: row.number })
    })
  }
  /** Abschläge desselben Kunden, die eine Schlussrechnung abziehen kann. */
  partialsFor(contactId: number | undefined, partner: string): DocSummary[] {
    const used = new Set(this.db.all<{ ref_id: number }>("SELECT ref_id FROM doc_links WHERE kind IN ('final','partial_final','cancellation','correction')").map((r) => r.ref_id))
    const ids = new Set(this.db.all<{ id: number }>("SELECT id FROM documents WHERE status = 'final' AND (contact_id = ? OR partner = ?)", contactId ?? -1, partner).map((r) => r.id))
    return this.listDocs({ status: 'final', kinds: ['partial', 'prepayment', 'part_invoice'] }).filter((d) => ids.has(d.id) && !used.has(d.id))
  }
  artifact(id: number): { name: string; mime: string; bytes: Uint8Array } { const a = this.db.get<{ name: string; mime: string; bytes: Uint8Array }>('SELECT name, mime, bytes FROM artifacts WHERE id = ?', id); if (!a) throw new AppError('not_found'); return a }

  // ---- Zahlungen ----
  addPayment(p: { docId: number; date: string; amount: string; type: 'payment' | 'skonto' | 'writeoff'; note?: string; /** Konto, auf dem das Geld einging. Ohne Angabe das Konto der Rechnung. */ account?: string }): number {
    const amount = dec(p.amount)
    if (amount.eq(0)) throw new AppError('amount_zero')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date)) throw new AppError('required', 'date')
    if (this.row(p.docId).status !== 'final') throw new AppError('not_final')
    return this.db.tx(() => putPayment(this, { ...p, amount: m2(amount), account: p.type === 'payment' ? knownAccount(this, p.account) ?? docAccount(this, p.docId)?.id : undefined }))
  }
  voidPayment(id: number): void {
    if (this.db.get('SELECT 1 FROM payments WHERE id = ? AND till_receipt IS NOT NULL', id)) throw new AppError('till_only')
    this.db.tx(() => dropPayment(this, id))
  }

  // ---- Übersicht ----
  dashboard() {
    const docs = this.listDocs(), finals = docs.filter((d) => d.status === 'final' && DOC_TYPES[d.kind].isInvoice && d.kind !== 'self_billing')
    const sum = (l: DocSummary[], f: (d: DocSummary) => string) => m2(l.reduce((s, d) => s.plus(dec(f(d))), dec(0)))
    const openDocs = finals.filter((d) => ['open', 'overdue', 'partial'].includes(d.payStatus)), overdue = finals.filter((d) => d.payStatus === 'overdue')
    const today = localToday(), months: { month: string; net: string }[] = []
    for (let i = 11; i >= 0; i--) {
      const t = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - i, 1)).toISOString().slice(0, 7)
      months.push({ month: t, net: sum(finals.filter((d) => d.date.startsWith(t) && d.payStatus !== 'corrected'), (d) => (d.kind === 'credit_note' ? m2(dec(d.net).neg()) : d.net)) })
    }
    return { open: sum(openDocs, (d) => d.open), openCount: openDocs.length, overdue: sum(overdue, (d) => d.open), overdueCount: overdue.length, drafts: docs.filter((d) => d.status === 'draft').length, months, recent: docs.slice(0, 8), overdueList: overdue.slice(0, 5) }
  }

  // ---- Sicherung ----
  /** Vollständige, geprüfte Kopie der Datenbank */
  snapshot(target: string): void {
    rmSync(target, { force: true })
    this.db.raw.prepare('VACUUM INTO ?').run(target); Db.check(target)
  }
  /** Dieselbe Kopie, auf dem Server ohne die anderen aufzuhalten */
  async copySoon(target: string): Promise<void> { if (this.opt.heavy) await this.opt.heavy.copy(target); else this.snapshot(target) }
  backup(target: string, auto = false): void {
    // Erst vollständig schreiben und prüfen, dann an den Zielnamen verschieben.
    const tmp = `${target}.${Date.now()}.tmp`
    try { this.snapshot(tmp); renameSync(tmp, target) } finally { rmSync(tmp, { force: true }) }
    this.backedUp(target, auto)
  }
  async backupSoon(target: string, auto = false): Promise<void> {
    const tmp = `${target}.${Date.now()}.tmp`, db = this.db
    try { await this.copySoon(tmp); renameSync(tmp, target) } finally { rmSync(tmp, { force: true }) }
    // Inzwischen kann ein anderer Stand eingespielt worden sein. Der weiß von dieser Sicherung nichts.
    if (this.db === db) this.backedUp(target, auto)
  }
  private backedUp(target: string, auto: boolean): void {
    this.db.tx(() => { this.setSetting('prefs', { ...this.prefs(), lastBackup: new Date().toISOString() }); this.db.audit('backup', 'database', null, { name: basename(target), ...(auto ? { auto } : {}) }) })
    keepStand(this)
  }
  /** Anfang der Namen automatischer Sicherungen dieser Firma */
  autoName(): string { return `neu-rechnung-auto-${this.opt.tag ? `${this.opt.tag}-` : ''}` }
  autoDir(): string | undefined { return this.opt.backupDir ?? this.prefs().backupDir }
  /** Tägliche Kopie in den gewählten Ordner. Es werden nur eigene Dateien ab der 15. entfernt. */
  autoBackup(): string | null { const x = this.autoDue(); if (!x) return null; this.backup(join(x.dir, x.name), true); this.autoTidy(x.dir); return x.name }
  async autoBackupSoon(): Promise<string | null> { const x = this.autoDue(); if (!x) return null; await this.backupSoon(join(x.dir, x.name), true); this.autoTidy(x.dir); return x.name }
  private autoDue(): { dir: string; name: string } | null {
    const dir = this.autoDir(), name = `${this.autoName()}${localToday()}.nrbackup`
    // Kopien eines umgezogenen Stands verdrängten nur die letzten guten.
    return dir && !moved(this) && existsSync(dir) && !existsSync(join(dir, name)) ? { dir, name } : null
  }
  private autoTidy(dir: string): void {
    const own = this.autoName()
    for (const old of readdirSync(dir).filter((f) => f.startsWith(own) && /^\d{4}-\d\d-\d\d\.nrbackup$/.test(f.slice(own.length))).sort().slice(0, -14)) rmSync(join(dir, old))
  }
  /** Ersetzt die Datenbank und behält den bisherigen Stand als Sicherheitskopie. */
  restore(source: string): string {
    Db.check(source)
    // Ohne Kassenmodul liefe eine angemeldete Kasse unbemerkt weiter. Sie muss vorher am Rechner abgeschlossen und stillgelegt sein.
    if (this.opt.without?.includes('till') && Db.liveTill(source)) throw new AppError('server_till')
    const file = this.db.path, dir = join(this.opt.dataDir, 'backups'), was = this.db.head()
    mkdirSync(dir, { recursive: true })
    const safety = join(dir, `vor-wiederherstellung-${new Date().toISOString().replace(/[:.]/g, '-')}.nrbackup`)
    this.db.raw.prepare('VACUUM INTO ?').run(safety)
    let rows: number | undefined
    const put = (from: string) => { if (this.db.raw.load) { rows = this.db.raw.load(from); this.db.raw.close() } else { this.db.raw.close(); for (const s of ['-wal', '-shm']) rmSync(file + s, { force: true }); copyFileSync(from, file) } this.db = this.open(file) }
    try { put(source); const now = this.db.head(); this.db.run("DELETE FROM settings WHERE key IN ('guard', 'check', 'moved')"); this.db.audit('restore', 'database', null, { source: basename(source), was, now, ...(rows === undefined ? {} : { rows }) }) }
    catch (e) { put(safety); throw e }
    keepStand(this, true)
    return safety
  }
}
