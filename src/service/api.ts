import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Company, DocData, DocKind } from '../core/types.ts'
import { localToday } from '../core/calc.ts'
import { DOC_TYPES } from '../core/doctypes.ts'
import { AppError } from '../core/errors.ts'
import { MAIL_PRESETS } from '../mail/presets.ts'
import type { Template } from '../pdf/template.ts'
import { RULES_LABEL } from '../validation/label.ts'
import type { App } from './app.ts'
import { accountBack, accountDrop, accountMain, accountSave, docAccount, type AccountInput } from './accounts.ts'
import { cashCount, cashMove, cashPay, cashSheet, cashStart, cashState, cashUndo } from './cashbook.ts'
import type { BankAnswer } from '../bank/fints.ts'
import type { ElsterTask } from './types.ts'
import { elsterAgree, elsterAnswer, elsterCert, elsterCheck, elsterFolder, elsterMaker, elsterOn, elsterPdf, elsterSend, elsterState, elsterTest, elsterView } from './elster.ts'
import { fintsAccount, fintsAnswer, fintsConnect, fintsDaily, fintsFetch, fintsForget, fintsNumber, fintsOff, fintsOn, fintsState, fintsStop } from './fints.ts'
import { acceptBank, assignBank, bankChoices, bankState, importBank, releaseBank, undoImport } from './bank.ts'
import { bookWaiting, draftFromIncoming, dropFile, entryFile, gaps, getEntry, knownFile, listEntries, saveEntry, suppliers, voidEntry, waiting } from './entries.ts'
import { profit, profitExport } from './profit.ts'
import { dropVatOwn, fileVat, saveVatOwn, saveVatRule, saveVatSpecial, unfileVat, vatExport, vatPage } from './vat.ts'
import { ACCOUNTS } from './defaults.ts'
import { createDunning, dunningFile, listDunnings, previewDunning, type DunningInput } from './dunning.ts'
import { archiveExport, datevExport } from './exports.ts'
import { getIncoming, importFiles, incomingFile, listIncoming, setIncomingStatus } from './incoming.ts'
import { checkImap, checkSmtp, fetchMail, mailDraft, mailSettings, saveMailSettings, sendDocument } from './mailer.ts'
import { contactUse, deleteContact } from './contacts.ts'
import { deleteRecurring, listRecurring, runRecurring, saveRecurring } from './recurring.ts'
import type { ImportKind, Mapping } from '../core/csv.ts'
import { importCsv, previewCsv } from './csvimport.ts'
import { cardAnswer, cardCan, cardCheck, cardClose, cardConnect, cardConnectSumUp, cardDevice, cardFind, cardOff, cardOp, cardPending, cardSet, cardSlip, cardStart, cardStop, cardTest } from './cards.ts'
import { drawerAfter, drawerOpen } from './drawer.ts'
import { ossExport, ossReport } from './oss.ts'
import { closedUntil, closeMonth, closingInfo } from './closing.ts'
import { procedureFile, procedurePreview, procedureSave } from './procedure.ts'
import { checkNow, guardOk, recordsState } from './watch.ts'
import { legalText, systemName, type LegalFile } from './legal.ts'
import { linkOk } from '../core/links.ts'
import { shopBill, shopConnect, shopDraft, shopFile, shopLinkFile, shopOff, shopProducts, deliver, shopRefund, shopRefundDraft, shopRefundSkip, shopRows, shopSend, shopSent, shopSet, shopSettled, shopSkip, shopState, shopSync, shopView } from './shops.ts'
import { cloudConnect, cloudFind, cloudOff, cloudRelink, cloudRestore, cloudRun, cloudState, rescueFile, rescueSaved, type CloudInput } from './cloud.ts'
import { moveBack, moved, moveOut } from './move.ts'
import { still } from './reads.ts'
import { addFiles, deleteFile, extraFile, getExtras, saveNote, setFileSend } from './extras.ts'
import { deleteDesign, keepLabelPrefs, labels, listDesigns, saveDesign, type LabelRequest } from './labels.ts'
import { bestSellers, saleCancel, saleDay, saleDoc, saleLines, salePaid, saleQr, saleReturn, sell, type SaleInput } from './sale.ts'
import { arrivals, arrivedOn, bookArrival, bookStock, countStock, onHand, stockExport, stockMoves, stockState, trackStock, undoMove, type Booking } from './stock.ts'
import { billMeasure, deleteMeasure, getMeasure, listMeasures, measureBill, measureSheet, newMeasure, saveMeasure, type MeasureInvoice } from './measures.ts'
import { billTimes, deleteTime, editTimer, openTimesFor, previewTimes, saveTime, startTimer, stopTimer, timesCsv, timeSheet, timesState, type TimeBill } from './times.ts'
import { inTurn, tillClear, tillClose, tillClosings, tillEpson, tillFind, tillMove, tillPins, tillPinsDone, tillRetire, tillRetry, tillRows, tillSettle, tillSetup, tillStart, tillState, tillUnblock, tillUndo } from './till.ts'
import { closingPdf, pinPdf, slipPdf, tillExport, tillNotice } from './tillexport.ts'
import type { MeasureData } from '../core/measure.ts'
import type { LabelDesign } from '../core/labels.ts'
import { computeTotals } from '../core/calc.ts'
import { byMail, type ShopId } from '../shops/order.ts'
import type { BankCreate, BankItem, CardInput, CashInput, CompanyInfo, EntryInput, FintsInput, MailSettings, Prefs, ProcedureAnswers, ProductRow, ShopChange, ShopInput, TillMove, TimeInput, Timer, UpdateState } from './types.ts'

/** Was die Umgebung bereitstellt: Dateidialoge und das Öffnen von Links. */
export interface Host {
  saveFile(name: string, bytes: Uint8Array): Promise<string | null>
  /** Zielpfad für eine Datei, die der Dienst selbst schreibt */
  pickSave(name: string): Promise<string | null>
  pickOpen(kind: 'invoice' | 'backup' | 'template' | 'image' | 'rescue' | 'cert'): Promise<string[]>
  pickDir(): Promise<string | null>
  openExternal(url: string): Promise<void>
  showFolder(path: string): Promise<void>
  printers(): Promise<PrinterInfo[]>
  /** Druckt ein PDF in Originalgröße. Ohne Drucker fragt das Betriebssystem. `false` heißt: abgebrochen. Maße in Millimetern. */
  print(bytes: Uint8Array, o: { printer?: string; width: number; height: number }): Promise<boolean>
  /** Neue Versionen. Fehlt beim Entwickeln im Browser. */
  updates?: { state(): UpdateState; check(): Promise<UpdateState>; load(): Promise<UpdateState>; setAuto(on: boolean): UpdateState; install(): void }
  /** Übernimmt eine fertige Datei, statt sie erst in den Speicher zu holen */
  giveFile?(name: string, path: string): string
  /** Schickt Bytes ungefiltert an einen Drucker, für die Kassenlade */
  raw(printer: string, bytes: Uint8Array): Promise<void>
}
/** Die Firmen, zwischen denen man wechseln kann. Am Rechner sind es Ordner, auf dem Server die Firmen, zu denen jemand Zugang hat. */
export interface Hub { list(): CompanyInfo[]; add(): void; select(id: string): void; discard(): void }
export interface PrinterInfo { name: string; label: string; isDefault: boolean }
const NO_UPDATES: UpdateState = { mode: 'none', auto: false, restart: false, checked: null, updated: false, state: 'idle' }
type PrintUse = keyof Prefs['printers']
/** Seitengröße der ersten Seite in Millimetern */
const paperOf = (pdf: Uint8Array): { width: number; height: number } => { const x = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(Buffer.from(pdf).toString('latin1')); return x ? { width: Number(x[1]) / 2.834645669, height: Number(x[2]) / 2.834645669 } : { width: 210, height: 297 } }

/** Vollständige Schnittstelle zwischen Oberfläche und Dienst. Nur diese Namen sind von außen aufrufbar. */
export function createApi(app: App, host: Host, hub?: Hub) {
  const file = async (f: { name: string; bytes: Uint8Array }) => host.saveFile(f.name, f.bytes)
  const print = async (bytes: Uint8Array, use: PrintUse, printer?: string | null, size = paperOf(bytes)) => {
    const ok = await host.print(bytes, { ...size, ...(printer ? { printer } : {}) }), known = app.prefs().printers
    // Auf dem Server druckt der Browser, da gibt es keinen Drucker zu merken.
    if (ok && !app.opt.server && (printer || undefined) !== known[use]) app.savePrefs({ printers: { ...known, [use]: printer || undefined } })
    return ok
  }
  /** Führt einen Vorgang an der Kasse aus und öffnet danach die Lade, falls Bargeld dabei war. Fehler der Lade halten ihn nicht auf. */
  const cashNr = async (run: Promise<number>) => { const nr = await run; void drawerAfter(app, host, { nr }).catch(() => undefined); return nr }
  const cashDoc = async (run: Promise<number>) => { const doc = await run; void drawerAfter(app, host, { doc }).catch(() => undefined); return doc }
  /** Eine Arbeit, die nebenher in eine Datei schreibt. Bleibt sie liegen, verschwindet sie hier. */
  let count = 0
  const aside = async <T>(run: (tmp: string) => Promise<T>): Promise<T> => { const dir = join(app.opt.dataDir, 'backups'), tmp = join(dir, `paket-${Date.now()}-${++count}.tmp`); mkdirSync(dir, { recursive: true }); try { return await run(tmp) } finally { rmSync(tmp, { force: true }) } }
  const rescue = async () => { const [p] = await host.pickOpen('rescue'); return p ? readFileSync(p, 'utf8') : null }
  const api = {
    state: () => ({ ...app.state(), companies: hub?.list() ?? [] }),
    companyAdd: () => hub?.add(), companySelect: (id: string) => hub?.select(id), companyDiscard: () => hub?.discard(),
    meta: () => ({ rules: RULES_LABEL, presets: MAIL_PRESETS, accounts: ACCOUNTS, today: localToday(), system: systemName() }),
    legal: (which: LegalFile) => legalText(app, which),
    update: () => host.updates?.state() ?? NO_UPDATES, updateCheck: async () => host.updates?.check() ?? NO_UPDATES, updateLoad: async () => host.updates?.load() ?? NO_UPDATES,
    updateAuto: (on: boolean) => host.updates?.setAuto(on === true) ?? NO_UPDATES,
    // Während das Kartengerät arbeitet, darf das Programm nicht neu starten.
    updateInstall: () => { const op = cardPending(app); if (op && ['run', 'check', 'book'].includes(op.state)) throw new AppError('card_open'); host.updates?.install() },
    companySave: (c: Parameters<App['saveCompany']>[0]) => inTurn(app, () => app.saveCompany(c)),
    prefsSave: (p: Parameters<App['savePrefs']>[0]) => app.savePrefs(p),
    numberPeek: (series: keyof Prefs['numberFormats']) => { const p = app.peekNumber(series, localToday()); return { number: p.number, seq: p.seq } },
    numberSet: (series: keyof Prefs['numberFormats'], next: number) => app.setNextNumber(series, next),

    contacts: () => app.listContacts(), contactSave: (c: Parameters<App['saveContact']>[0]) => app.saveContact(c), contactArchive: (id: number) => app.archiveContact(id), contactUse: (id: number) => contactUse(app, id), contactDelete: (id: number) => deleteContact(app, id),
    products: (): ProductRow[] => { const list = app.listProducts(); if (!app.prefs().modules.includes('stock')) return list; const h = onHand(app); return list.map((p) => (p.stock ? { ...p, onHand: h.get(p.id) ?? '0' } : p)) }, productSave: (p: Parameters<App['saveProduct']>[0]) => app.saveProduct(p), productArchive: (id: number) => app.archiveProduct(id),
    csvRead: (kind: ImportKind, bytes: Uint8Array, mapping?: Mapping) => previewCsv(app, kind, bytes, mapping), csvImport: (kind: ImportKind, bytes: Uint8Array, mapping: Mapping, update: boolean) => importCsv(app, kind, bytes, mapping, update),

    templates: () => app.listTemplates(), templateSave: (t: Partial<Template>) => app.saveTemplate(t), templateDelete: (id: string) => app.deleteTemplate(id),
    templateExport: (id: string) => { const { builtin: _b, defaultFor: _d, ...t } = app.template(id); return host.saveFile(`${t.name}.nrvorlage.json`, new TextEncoder().encode(JSON.stringify(t, null, 2))) },
    templateImport: async () => { const [p] = await host.pickOpen('template'); return p ? app.importTemplate(readFileSync(p, 'utf8')) : null },

    docs: (f?: Parameters<App['listDocs']>[0]) => app.listDocs(f), doc: (id: number) => app.getDoc(id), docNew: (kind: DocKind) => app.newDraft(kind),
    docSave: (d: DocData, id?: number, rev?: number | null) => app.saveDraft(d, id, undefined, rev), docReady: (id: number, on: boolean) => app.readyDoc(id, on), docDelete: (id: number) => app.deleteDraft(id), docCheck: (d: DocData) => app.check(d),
    docPreview: (d: DocData, tpl?: Partial<Template>, as?: Company) => app.preview(d, tpl, as),
    docFinalize: (id: number, rev?: number | null) => { app.sameDraft(id, rev); return app.finalize(id) }, docFollowUp: (id: number, kind: DocKind | 'copy', more?: number[], pick?: string[]) => app.createFollowUp(id, kind, more ?? [], pick ?? []),
    docVoid: (id: number, on: boolean) => app.voidDoc(id, on), docDeliveries: (id: number) => app.openDeliveries(id),
    extras: (id: number) => getExtras(app, id), noteSave: (id: number, text: string) => saveNote(app, id, text), fileAdd: (id: number, files: { name: string; bytes: Uint8Array }[]) => addFiles(app, id, files),
    fileSend: (id: number, on: boolean) => setFileSend(app, id, on), fileDelete: (id: number) => deleteFile(app, id), extraSave: (id: number) => file(extraFile(app, id)),
    docPartials: (contactId: number | undefined, partner: string) => app.partialsFor(contactId, partner),
    docNumberPreview: (kind: DocKind, date: string) => app.peekNumber(DOC_TYPES[kind].series, date).number,
    artifactBytes: (id: number) => app.artifact(id), artifactSave: (id: number) => file(app.artifact(id)),
    paymentAdd: (p: Parameters<App['addPayment']>[0]) => app.addPayment(p), paymentVoid: (id: number) => app.voidPayment(id), docAccount: (id: number) => { const a = docAccount(app, id); return a && !a.off ? a.id : null },

    dunnings: () => listDunnings(app), dunningPreview: (i: DunningInput) => previewDunning(app, i), dunningCreate: (i: DunningInput) => createDunning(app, i),
    dunningBytes: (id: number) => dunningFile(app, id).bytes, dunningSave: (id: number) => file(dunningFile(app, id)),

    recurring: () => listRecurring(app), recurringSave: (r: Parameters<typeof saveRecurring>[1]) => saveRecurring(app, r), recurringDelete: (id: number) => deleteRecurring(app, id), recurringRun: () => runRecurring(app),

    incoming: () => listIncoming(app), incomingGet: (id: number) => getIncoming(app, id), incomingStatus: (id: number, s: 'new' | 'checked' | 'rejected' | 'ignored', note?: string) => setIncomingStatus(app, id, s, note),
    incomingBytes: (id: number) => incomingFile(app, id), incomingSave: (id: number) => file(incomingFile(app, id)),
    incomingImport: (files: { name: string; bytes: Uint8Array }[], onlyEInvoices?: boolean | null) => importFiles(app, files, !!onlyEInvoices),
    incomingPick: async () => importFiles(app, (await host.pickOpen('invoice')).map((p) => ({ name: basename(p), bytes: new Uint8Array(readFileSync(p)) }))),
    validate: async (name: string, bytes: Uint8Array) => {
      const r = await app.opt.validate(bytes, name)
      return { report: r.report, parsed: r.parsed ?? null }
    },

    accountSave: (x: AccountInput, main?: boolean) => accountSave(app, x, main === true), accountMain: (id: string) => accountMain(app, id), accountDrop: (id: string) => accountDrop(app, id), accountBack: (id: string) => accountBack(app, id),
    cash: (month?: string | null) => cashState(app, month), cashStart: (amount: string, date?: string) => cashStart(app, amount, date ?? undefined), cashPay: (x: Parameters<typeof cashPay>[1]) => cashPay(app, x), cashMove: (x: CashInput) => cashMove(app, x), cashUndo: (id: number) => cashUndo(app, id), cashCount: (counted: string) => cashCount(app, counted), cashSave: async (month: string) => file(await cashSheet(app, month)),
    bank: () => bankState(app), bankChoices: (id: number) => bankChoices(app, id), bankImport: (files: { name: string; bytes: Uint8Array }[], into?: string | null) => importBank(app, files, into),
    bankAssign: (id: number, items: BankItem[], create?: BankCreate | null, also?: number[] | null) => assignBank(app, id, items, create, also ?? []), bankAccept: (ids?: number[] | null) => acceptBank(app, ids),
    bankRelease: (id: number) => releaseBank(app, id), bankUndo: (id: number) => undoImport(app, id),
    fints: () => fintsState(app), fintsOn: (on: boolean) => fintsOn(app, on), fintsNumber: (raw: string) => fintsNumber(app, raw), fintsConnect: (x: FintsInput) => fintsConnect(app, x), fintsFetch: (id: string, x?: { pin: string; keep?: boolean } | null) => fintsFetch(app, id, x), fintsAnswer: (run: string, x?: BankAnswer | null) => fintsAnswer(app, run, x ?? {}), fintsStop: (run: string) => fintsStop(app, run),
    fintsAccount: (id: string, iban: string, on: boolean) => fintsAccount(app, id, iban, on), fintsForget: (id: string) => fintsForget(app, id), fintsOff: (id: string) => fintsOff(app, id), fintsDaily: () => fintsDaily(app),

    entries: (f?: { q?: string; year?: number }) => listEntries(app, f), entry: (id: number) => getEntry(app, id), entrySave: (x: EntryInput) => saveEntry(app, x), entryVoid: (id: number) => voidEntry(app, id),
    entryFile: (id: number) => entryFile(app, id), entryFileSave: (id: number) => file(entryFile(app, id)), entryFileVoid: (id: number) => dropFile(app, id), entryKnown: (bytes: Uint8Array) => knownFile(app, bytes),
    suppliers: () => suppliers(app), entryGaps: (x: Parameters<typeof gaps>[1]) => gaps(app, x), entryFrom: (incomingId: number) => draftFromIncoming(app, incomingId), entryWaiting: () => waiting(app).length, entryBook: () => bookWaiting(app),
    profit: (year: number) => profit(app, year), profitExport: async (year: number, as: 'pdf' | 'csv') => file(await profitExport(app, year, as)),
    vat: (period?: string | null) => { const d = vatPage(app, period), to = d.report?.state === 'filed' ? d.report.to.slice(0, 7) : null; return { ...d, close: to && to > (closedUntil(app) ?? '') ? to : null, elster: elsterView(app, d.report) } }, vatExport: async (period: string, as: 'xml' | 'pdf' | 'csv') => file(await vatExport(app, period, as)), vatRule: (x: Parameters<typeof saveVatRule>[1]) => saveVatRule(app, x), vatSpecial: (year: number, amount: string) => saveVatSpecial(app, year, amount),
    vatOwn: (x: Parameters<typeof saveVatOwn>[1]) => saveVatOwn(app, x), vatOwnDrop: (id: number, period: string) => dropVatOwn(app, id, period), vatFile: (period: string) => fileVat(app, period), vatUnfile: (id: number) => unfileVat(app, id),
    elster: () => elsterState(app), elsterOn: (on: boolean) => elsterOn(app, on), elsterMaker: (raw: string) => elsterMaker(app, raw), elsterTest: (on: boolean) => elsterTest(app, on),
    // Auf dem Server steht der Ordner fest, dort wählt ihn niemand aus.
    elsterFolder: async () => { const dir = app.opt.server ? '' : await host.pickDir(); return dir === null ? null : elsterFolder(app, dir) },
    elsterCert: async () => { const [p] = await host.pickOpen('cert'); return p ? elsterCert(app, basename(p), new Uint8Array(readFileSync(p))) : null },
    elsterAgree: () => elsterAgree(app), elsterCheck: (t: ElsterTask) => elsterCheck(app, t), elsterSend: (t: ElsterTask, pin: string, key: string) => elsterSend(app, t, pin, key), elsterAnswer: (id: number, arrived: boolean) => elsterAnswer(app, id, arrived), elsterPdf: async (id: number) => file(elsterPdf(app, id)),

    mail: () => mailSettings(app), mailSave: async (s: MailSettings, pw?: { smtp?: string; imap?: string }) => { const x = await saveMailSettings(app, s, pw); /* Was auf ein richtiges Passwort gewartet hat, geht jetzt hinaus. */ if (shopState(app).links.some((l) => byMail(l.shop) && l.hold)) void deliver(app); return x },
    mailTestSmtp: (s: MailSettings, pw?: string) => checkSmtp(app, s, pw), mailTestImap: (s: MailSettings, pw?: string) => checkImap(app, s, pw),
    mailDraft: (ref: { docId?: number; dunningId?: number }) => mailDraft(app, ref), mailSend: (m: Parameters<typeof sendDocument>[1]) => sendDocument(app, m), mailFetch: () => fetchMail(app),

    datevExport: async (from: string, to: string, withDocs: boolean) => {
      const h = app.opt.heavy; if (h && host.giveFile) return aside(async (tmp) => { const r = await h.datev(from, to, withDocs, tmp); app.db.audit('export', 'datev', null, r.log); return { path: r.count || r.cash ? host.giveFile!(r.name, tmp) : null, count: r.count + r.cash, files: r.files, skipped: r.skipped } })
      const r = datevExport(app, from, to, withDocs); return { path: r.count || r.cash ? await host.saveFile(r.name, r.zip) : null, count: r.count + r.cash, files: r.files.length, skipped: r.skipped }
    },
    archiveExport: async (from: string, to: string) => {
      const h = app.opt.heavy; if (h && host.giveFile) return aside(async (tmp) => { const r = await h.archive(from, to, tmp); app.db.audit('export', 'archive', null, r.log); return { path: host.giveFile!(r.name, tmp), count: r.count } })
      const r = archiveExport(app, from, to); return { path: await host.saveFile(r.name, r.zip), count: r.count }
    },

    printers: () => host.printers(), docPrint: (artifactId: number, use: PrintUse, printer?: string | null) => print(app.artifact(artifactId).bytes, use, printer),
    labelDesigns: () => listDesigns(app), labelDesignSave: (d: Partial<LabelDesign>) => saveDesign(app, d), labelDesignDelete: (id: string) => deleteDesign(app, id),
    labelPreview: (q: LabelRequest) => labels(app, q), labelSave: async (q: LabelRequest) => { const r = await labels(app, { ...q, guides: false }), path = await host.saveFile(`Etiketten-${localToday()}.pdf`, r.bytes); if (path) keepLabelPrefs(app, q, r.labels); return path },
    labelPrint: async (q: LabelRequest, printer?: string | null) => { const r = await labels(app, { ...q, guides: false }), ok = await print(r.bytes, 'labels', printer, r.size); if (ok) keepLabelPrefs(app, q, r.labels); return ok },

    stock: (until?: string | null) => stockState(app, until), stockMoves: (productId?: number | null) => stockMoves(app, productId), stockBook: (b: Booking) => bookStock(app, b), stockCount: (items: { productId: number; counted: string }[], date?: string | null) => countStock(app, items, date), stockUndo: (id: number) => undoMove(app, id), stockTrack: (ids: number[]) => trackStock(app, ids),
    stockArrivals: (incomingId: number) => ({ lines: arrivals(app, incomingId), booked: arrivedOn(app, incomingId) }), stockArrive: (incomingId: number, items: Parameters<typeof bookArrival>[2]) => bookArrival(app, incomingId, items),
    stockExport: async (until: string | null, as: 'pdf' | 'csv' | 'count') => file(await stockExport(app, until, as)),

    saleTotals: (x: SaleInput) => { const d = saleDoc(app, x), t = computeTotals(d); return { gross: t.gross, lines: d.lines.map((l, i) => ({ name: l.name, gross: t.lines[i].gross ?? '0.00' })), groups: t.groups, needsCustomer: d.kind !== 'small' && !d.partner.name } },
    sell: async (x: SaleInput) => { const s = await sell(app, x); return { ...s, drawer: await drawerAfter(app, host, { doc: s.id }) } }, salePaid: (id: number) => salePaid(app, id), saleCancel: (id: number) => cashDoc(saleCancel(app, id)), saleReturn: async (id: number, items: { line: string; qty: string }[], o: Parameters<typeof saleReturn>[3]) => { const s = await saleReturn(app, id, items, o); return { ...s, drawer: await drawerAfter(app, host, { doc: s.id }) } }, saleLines: (id: number) => ({ ...saleLines(app, id), card: cardCan(app, id) }), saleDay: (date: string) => saleDay(app, date), saleQr: (id: number) => saleQr(app, id), saleTop: () => bestSellers(app),

    times: (f?: Parameters<typeof timesState>[1]) => timesState(app, f), timeSave: (x: TimeInput) => saveTime(app, x), timeDelete: (id: number) => deleteTime(app, id), timeOpen: (contactId: number | null, name: string) => openTimesFor(app, contactId, name),
    timerStart: (x: Partial<Timer>) => startTimer(app, x), timerStop: () => stopTimer(app), timerEdit: (x: Partial<Timer>) => editTimer(app, x),
    timePreview: (x: TimeBill) => previewTimes(app, x), timeBill: (x: TimeBill) => billTimes(app, x),
    timeSheetSave: async (f: Parameters<typeof timeSheet>[1]) => file(await timeSheet(app, f)), timeSheetPrint: async (f: Parameters<typeof timeSheet>[1], printer?: string | null) => print((await timeSheet(app, f)).bytes, 'documents', printer),
    timesExport: async (from: string, to: string) => { const s = timesCsv(app, from, to); return s === null ? null : host.saveFile(`Arbeitszeiten_${from}_${to}.csv`, new TextEncoder().encode(s)) },
    docSheets: (id: number) => app.sheets(id),

    measures: () => listMeasures(app), measureNew: (docId?: number | null) => newMeasure(app, docId), measure: (id: number) => getMeasure(app, id), measureSave: (id: number, d: MeasureData, at?: string | null) => saveMeasure(app, id, d, at), measureDelete: (id: number) => deleteMeasure(app, id),
    measurePreview: async (id: number, d: MeasureData) => (await measureSheet(app, id, false, d)).bytes, measureSheetSave: async (id: number, blank: boolean) => file(await measureSheet(app, id, blank)), measureSheetPrint: async (id: number, blank: boolean, printer?: string | null) => print((await measureSheet(app, id, blank)).bytes, 'documents', printer),
    measureBillInfo: (id: number) => measureBill(app, id), measureBill: (id: number, x: MeasureInvoice) => billMeasure(app, id, x),

    tillState: () => tillState(app), tillRows: (closing?: number | null) => tillRows(app, closing), tillClosings: () => tillClosings(app), tillNotice: () => tillNotice(app),
    tillSetup: (key: string, secret: string) => tillSetup(app, key, secret), tillFind: () => tillFind(app), tillEpson: (x: Parameters<typeof tillEpson>[1]) => tillEpson(app, x), tillPins: () => tillPins(app), tillPinsDone: () => tillPinsDone(app), tillUnblock: (puk: string) => tillUnblock(app, puk),
    tillPinsPrint: async (printer?: string | null) => print((await pinPdf(app)).bytes, 'documents', printer), tillPinsSave: async () => { const p = await pinPdf(app); return host.saveFile(p.name, p.bytes) }, tillRetry: () => tillRetry(app), tillRetire: () => tillRetire(app),
    tillStart: () => tillStart(app), tillClear: (x: SaleInput | null) => tillClear(app, x?.lines.length ? saleDoc(app, x) : null),
    tillMove: (x: TillMove) => cashNr(tillMove(app, x)), tillUndo: (nr: number) => cashNr(tillUndo(app, nr)), tillSettle: (docId: number, amount: string) => cashNr(tillSettle(app, docId, amount)), drawerOpen: () => drawerOpen(app, host), tillClose: (x: Parameters<typeof tillClose>[1]) => tillClose(app, x),
    tillClosingSave: async (nr: number) => file(await closingPdf(app, nr)), tillClosingPrint: async (nr: number, printer?: string | null) => print((await closingPdf(app, nr)).bytes, 'documents', printer),
    tillSlipSave: async (nr: number) => file(await slipPdf(app, nr)), tillSlipPrint: async (nr: number, printer?: string | null) => print((await slipPdf(app, nr)).bytes, 'receipts', printer),
    tillExport: async (from: string, to: string, tse: boolean, pin?: string) => { const r = await tillExport(app, from, to, tse, pin); return { path: await host.saveFile(r.name, r.zip), count: r.count, tse: r.tse } },

    cardDevice: () => cardDevice(app), cardFind: () => cardFind(app), cardConnect: (x: { host: string; port: number; password?: string }) => cardConnect(app, x), cardConnectSumUp: (key: string, code: string) => cardConnectSumUp(app, key, code), cardSet: (x: { slips?: boolean; close?: boolean }) => cardSet(app, x), cardOff: () => cardOff(app), cardTest: () => cardTest(app), cardClose: (auto?: boolean) => cardClose(app, auto),
    cardStart: (x: CardInput) => cardStart(app, x), cardOp: (id: number) => cardOp(app, id), cardPending: () => cardPending(app), cardStop: (id: number) => cardStop(app, id), cardCheck: (id: number) => cardCheck(app, id), cardAnswer: (id: number, ok: boolean) => cardAnswer(app, id, ok), cardSlipPrint: async (id: number, merchant: boolean, printer?: string | null) => print((await cardSlip(app, id, merchant)).bytes, 'receipts', printer),

    shops: () => shopState(app), shopConnect: (x: ShopInput) => shopConnect(app, x), shopSet: (shop: ShopId, x: ShopChange) => shopSet(app, shop, x), shopOff: (shop: ShopId) => shopOff(app, shop), shopLinkFile: async (shop: ShopId) => { const f = await shopLinkFile(app, shop); return { name: f.name, path: await host.saveFile(f.name, f.bytes) } }, shopSync: () => shopSync(app), shopDeliver: () => deliver(app),
    shopRows: (view: 'todo' | 'done', q?: string | null) => shopRows(app, view, q), shopBill: (id: number, early?: boolean) => shopBill(app, id, !!early), shopDraft: (id: number) => shopDraft(app, id), shopView: (id: number) => shopView(app, id), shopSkip: (ids: number[], on: boolean) => shopSkip(app, ids, on), shopSend: (id: number) => shopSend(app, id), shopSent: (id: number, day: string) => shopSent(app, id, day), shopSettled: (id: number) => shopSettled(app, id),
    shopRefund: (id: number, ref: string, gross?: string | null) => shopRefund(app, id, ref, gross), shopRefundDraft: (id: number, ref: string, gross?: string | null) => shopRefundDraft(app, id, ref, gross), shopRefundSkip: (id: number, ref: string) => shopRefundSkip(app, id, ref),
    shopFile: (bytes: Uint8Array) => shopFile(app, bytes), shopProducts: () => shopProducts(app), oss: (year: number, quarter: number) => ossReport(app, year, quarter), ossSave: (year: number, quarter: number) => file(ossExport(app, year, quarter)),

    dashboard: () => app.dashboard(), verify: () => checkNow(app),
    records: () => recordsState(app), guardOk: (kind: 'older' | 'clock') => guardOk(app, kind), monthInfo: (month: string) => closingInfo(app, month), monthClose: (month: string) => closeMonth(app, month),
    procedurePreview: (a: ProcedureAnswers) => procedurePreview(app, a), procedureSave: (a: ProcedureAnswers) => procedureSave(app, a), procedureBytes: (id: number) => procedureFile(app, id).bytes, procedureFile: async (id: number) => file(procedureFile(app, id)),
    backup: async () => { const p = await host.pickSave(`neu-rechnung-${localToday()}.nrbackup`); if (p) await app.backupSoon(p); return p },
    backupDir: async () => { const d = await host.pickDir(); if (d) app.savePrefs({ backupDir: d }); return d },
    restore: async () => { const [p] = await host.pickOpen('backup'); if (!p) return null; await app.opt.heavy?.idle(); return app.restore(p) },
    moveOut: async () => { const p = await host.pickSave(`neu-rechnung-umzug-${localToday()}.nrbackup`); if (p) await moveOut(app, p); return p }, moveBack: () => moveBack(app),
    cloud: () => cloudState(app), cloudConnect: (i: CloudInput) => cloudConnect(app, i), cloudRun: () => cloudRun(app), cloudOff: () => cloudOff(app),
    cloudRescue: async () => { const p = await file(await rescueFile(app)); if (p) rescueSaved(app); return p },
    cloudRelink: async () => { const s = await rescue(); return s === null ? null : cloudRelink(app, s) },
    cloudOpen: async () => { const s = await rescue(); return s === null ? null : cloudFind(app, { rescue: s }) },
    cloudFind: (i: (CloudInput & { key: string }) | null) => cloudFind(app, i), cloudRestore: (key: string) => cloudRestore(app, key),
    openExternal: async (url: string) => { if (!linkOk(url)) throw new AppError('link_blocked'); await host.openExternal(url) },
    showData: () => host.showFolder(app.opt.dataDir),
  }
  for (const [k, run] of Object.entries(api) as [string, (...a: unknown[]) => unknown][]) if (!still(k)) (api as Record<string, unknown>)[k] = (...a: unknown[]) => { if (moved(app)) throw new AppError('moved'); return run(...a) }
  return api
}
export type Api = ReturnType<typeof createApi>
export type ApiError = { code: string; detail?: unknown }
export const toApiError = (e: unknown): ApiError => (e instanceof AppError ? { code: e.code, detail: e.detail } : { code: (e as { code?: string }).code === 'NR_UNSURE' ? 'maybe_saved' : String((e as Error).message).includes('LOCKED') ? 'locked' : 'unexpected', detail: (e as Error).message })
