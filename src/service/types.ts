import type { Company, DocData, DocKind, FieldIssue, Lang3, ParsedInvoice, Party, TaxCase, Totals, ValidationReport } from '../core/types.ts'
import type { Obligation } from '../core/legal-rules.ts'
import type { ModuleId } from '../core/modules.ts'
import type { CategoryId } from '../core/categories.ts'
import type { Goods } from '../core/goods.ts'
import type { CloudNotice } from './cloud.ts'
import type { Me } from './rights.ts'
import type { SaleInput } from './sale.ts'
import type { CardStep } from '../devices/card.ts'
import type { BankAsk } from '../bank/fints.ts'
import type { ElsterKind, ElsterNote } from '../core/elster.ts'
import type { ShopPay, ShopStatus, StatusRole } from '../shops/classic.ts'
import type { ShopId, ShopIssue } from '../shops/order.ts'
import type { LabelPrefs } from '../core/labels.ts'
import type { TimeEntry, TimeGroup } from '../core/worktime.ts'
import type { MeasureData, OpeningRule } from '../core/measure.ts'
import type { BonKind, MoveKind } from '../core/till.ts'
import type { Land } from '../core/taxno.ts'
import type { VatKind, VatRule } from '../core/vat.ts'
import type { Account } from '../core/accounts.ts'

export interface Prefs {
  uiLanguage: 'de' | 'en' | 'tr'
  theme: 'system' | 'light' | 'dark'
  paymentDays: number
  defaultTemplate: string
  defaultEFormat: 'zugferd' | 'xrechnung-cii' | 'xrechnung-ubl'
  docLanguage: 'de' | 'de-tr'
  numberFormats: { invoice: string; self_billing: string; quote: string; order: string; delivery: string; proforma: string; dunning: string }
  /** Eingeschaltete Module, siehe core/modules.ts */
  modules: ModuleId[]
  /** Verkäufe an Privatkunden in anderen EU-Ländern mit deren Steuersatz, gemeldet über das One-Stop-Shop-Verfahren */
  oss: boolean
  /** Muster für Dateinamen von PDF und XML, siehe core/filename.ts */
  fileName: string
  /** Basiszinssatz in Prozent, vom Nutzer gepflegt (ändert sich zum 1.1. und 1.7.) */
  baseRate: string
  datev: { consultant: string; client: string; chart: 'SKR03' | 'SKR04'; accountLength: number; fiscalYearStart: string; debtor: string; accounts: Record<string, string> }
  backupDir?: string
  lastBackup?: string
  /** Papier für Belege aus dem Schnellverkauf: Blatt oder Rolle in Millimetern */
  receiptPaper: 'a4' | 80 | 58
  /** Beleg nach dem Verkauf gleich drucken */
  receiptPrint: boolean
  /** Zuletzt gewählte Drucker dieses Rechners */
  printers: { labels?: string; receipts?: string; documents?: string }
  /** Kassenlade: öffnet bei Bargeld über den genannten oder den Bondrucker */
  drawer: { on: boolean; printer?: string }
  /** Zuletzt gewähltes Etikett: Format, Entwurf und Feinabgleich in Millimetern */
  label: LabelPrefs
  /** Zuletzt gewählte Abrechnung von Arbeitszeiten und Abzugsregel im Aufmaß */
  work: { group: TimeGroup; step: number; sheet: boolean; openings: OpeningRule }
}
/** Antworten für die Verfahrensdokumentation. Alles andere steht in den Einstellungen. */
export interface ProcedureAnswers {
  responsible: string; advisor: string; /** Wer außerdem mit dem Programm arbeitet */ access: string; guard: ('password' | 'disk')[]; /** Kopie der Sicherung an einem anderen Ort */ copy: string
  /** Wie oft Belege erfasst werden */ rhythm: 'day' | 'week'; /** Papier: aufheben, nach dem Scannen vernichten, gibt es nicht */ paper: 'keep' | 'scan' | 'none'; more: string
}
/** Eine Person mit Zugang. Eigene Rollen stehen mit Namen und Rechten da. */
export interface Person { name: string; role: string; rights?: string[] }
export type ProcedureArea = 'company' | 'place' | 'people' | 'modules' | 'numbers' | 'accounts' | 'mail' | 'backup' | 'vat' | 'datev' | 'till' | 'shops' | 'oss' | 'fetch' | 'elster'
export interface ProcedureState { /** Neueste zuerst */ versions: { id: number; at: string; by: string }[]; answers: ProcedureAnswers; /** Was sich seit der letzten Fassung geändert hat */ changed: ProcedureArea[]; cloud: boolean; server: boolean }
export interface MailSettings {
  fromName: string; fromAddress: string
  smtp: { host: string; port: number; secure: boolean; user: string; hasPassword: boolean }
  imap: { enabled: boolean; host: string; port: number; secure: boolean; user: string; folder: string; hasPassword: boolean; sinceDays: number; intervalMinutes: number; plainPdf: boolean }
  subject: string; body: string; bcc?: string
}
export type PayStatus = 'draft' | 'open' | 'overdue' | 'partial' | 'paid' | 'cancelled' | 'corrected' | 'settled' | 'none' | 'pending' | 'in_progress' | 'delivered' | 'unbilled' | 'declined'
export interface DocSummary { id: number; status: 'draft' | 'final'; kind: DocKind; number: string | null; date: string; dueDate: string | null; partner: string; net: string; gross: string; open: string; /** Was dem Kunden zurückgezahlt werden muss, etwa nach einem Storno */ refund: string; payStatus: PayStatus; sentAt: string | null; dunningLevel: number; /** Entwurf, der auf die Freigabe wartet */ ready: { by: string; at: string } | null }
export interface DocDetail extends DocSummary {
  /** Zählt jedes Sichern des Entwurfs */ rev: number
  /** An der Kasse entstanden. Storno und Rückgabe laufen dann über sie. */ till: boolean
  data: DocData; totals: Totals; report: ValidationReport | null
  artifacts: { id: number; role: string; name: string; mime: string; sha256: string; size: number }[]
  payments: { id: number; date: string; amount: string; type: string; note: string | null; voided: number; bank: number; cash: number; /** Nummer des Kassenbelegs */ till: number | null; /** Konto, auf dem das Geld einging */ account: string | null; /** Zeile im Kassenbuch */ cashNo: number | null }[]
  links: { id: number; number: string; kind: DocKind; direction: 'from' | 'to' }[]
  mails: { to_addr: string; cc: string | null; subject: string; files: string | null; sent_at: string }[]
}
export interface DocFile { id: number; name: string; mime: string; size: number; send: number; sent_at: string | null }
/** Internes zum Beleg. Beides bleibt auch nach dem Festschreiben änderbar und steht nie auf dem Beleg. */
export interface DocExtras { note: string; files: DocFile[] }
export interface Contact extends Party { id: number; eformat?: DocData['eformat']; note?: string; /** Weitere Empfänger jeder E-Mail an diesen Kunden */ cc?: string }
export interface Product extends Goods {
  id: number; description?: string
  /** Warengruppe für die Kacheln im Schnellverkauf */ group?: string
  /** Bestand führen, melden ab diesem Bestand, Einkaufspreis netto */ stock?: boolean; minStock?: string; cost?: string
  /** So heißt der Artikel beim Lieferanten `s`. `f` rechnet dessen Einheit in die eigene um. */ alias?: { s: string; k: string; f?: string }[]
}
/** Artikel mit aktuellem Bestand, wie ihn die Oberfläche bekommt */
export interface ProductRow extends Product { onHand?: string }
export interface StockRow { product: Product; qty: string; /** Durchschnittlicher Einkaufspreis */ cost: string | null; value: string | null; low: boolean; /** Tag der letzten Zählung */ counted: string | null }
export interface StockState { rows: StockRow[]; value: string; low: number; /** Artikel mit Bestand, aber ohne Einkaufspreis */ noCost: number; untracked: number }
export interface StockMove { id: number; productId: number; name: string; unit: string; kind: 'in' | 'out' | 'sale' | 'return' | 'count'; qty: string; counted: string | null; date: string; cost: string | null; note: string; docId: number | null; number: string | null; incomingId: number | null; undoOf: number | null; undone: boolean; at: string }
/** Zeile einer Eingangsrechnung mit dem Vorschlag, welcher Artikel das ist */
export interface StockArrival { name: string; articleNo?: string; gtin?: string; billed: string; unit: string; qty: string; net: string; productId: number | null }
export interface CheckResult { issues: FieldIssue[]; totals: Totals; obligation: Obligation; /** Nachweise, die der Rechnung beiliegen können */ sheets: ('time' | 'measure')[] }
export interface IncomingSummary { id: number; name: string; source: string; sender: string | null; supplier: string | null; number: string | null; date: string | null; due_date: string | null; gross: string | null; currency: string | null; status: string; verdict: ValidationReport['verdict']; duplicate_of: number | null; received_at: string }
export interface IncomingDetail extends IncomingSummary { parsed: ParsedInvoice | null; report: ValidationReport; note: string | null; isPdf: boolean; entryId: number | null }
export interface Recurring { id: number; name: string; interval: 'monthly' | 'quarterly' | 'halfyearly' | 'yearly'; anchor_day: number; next_date: string; end_date: string | null; active: number; data: DocData }
/** Eine Firma im Programm. Jede hat ihre eigene Datenbank, eigene Einstellungen und eigene Sicherungen. */
export interface CompanyInfo { id: string; name: string; active: boolean }
/** Stand der Suche nach neuen Versionen, siehe main/update.ts */
export interface UpdateState {
  mode: 'auto' | 'notify' | 'store' | 'none'; auto: boolean; /** Startet das Programm nach der Installation von selbst? */ restart: boolean; checked: string | null; /** Gerade aktualisiert, nur einmal gemeldet */ updated: boolean
  state: 'idle' | 'checking' | 'current' | 'available' | 'loading' | 'ready' | 'error'; version?: string; percent?: number; error?: 'update_offline' | 'update_damaged' | 'update_failed'
}
/** Ergebnis der letzten Prüfung von Protokoll und Dateien */
export interface CheckState { at: string; ok: boolean; entries: number; documents: number; problems: string[] }
/** Etwas stimmt mit den Aufzeichnungen nicht: Prüfsummen, eine ältere Datenbank oder die Uhr */
export type GuardNotice = { kind: 'broken' | 'older' | 'clock'; at: string } | null
export interface RecordsState {
  guard: GuardNotice; check: CheckState | null; backup: { last: string | null; dir: string | null; cloud: { last: string | null } | null }; procedure: ProcedureState
  /** Vergangene Monate, die noch offen sind */ open: string[]; /** Letzter abgeschlossener Monat */ closed: string | null
}
/** Dieser Stand ist auf einen Server oder einen anderen Rechner umgezogen. */
export interface Moved { at: string; name: string }
export interface AppState { moved: Moved | null; /** Wer angemeldet ist. Nur auf dem Server. */ me?: Me; /** Entwürfe, die auf die Freigabe warten */ ready: number; cloud: CloudNotice; guard: GuardNotice; /** Letzter abgeschlossener Monat */ closed: string | null; setup: boolean; company: Company | null; /** Eigene Konten, das Standardkonto zuerst */ accounts: Account[]; /** Kassenbuch eingeschaltet und zuständig */ cashbook: boolean; prefs: Prefs; version: string; dataDir: string; overdueCount: number; incomingNew: number; bankOpen: number; /** Artikel, die nachbestellt werden sollten */ stockLow: number; /** Bestellungen aus Onlineshops, bei denen etwas zu tun ist */ shopOpen: number; /** Shop, dessen Zugang erneuert werden muss */ shopFault: ShopId | null; /** Shop, dessen Rechnungen nicht hinausgehen */ shopHold: ShopId | null; /** Bank, bei der es ohne Zutun nicht weitergeht */ bankFault: string | null; /** Umsatzsteuer-Voranmeldung: im Menü zu sehen und der nächste offene Zeitraum */ vat: { shown: boolean; due: VatDue | null }; timer: Timer | null; /** Kasse eingeschaltet: `setup` ohne TSE, `ready` betriebsbereit */ till: 'setup' | 'ready' | null; /** Angeschlossenes Kartengerät */ card: CardDevice['provider'] | null; companies: CompanyInfo[] }

/** Verbindung zu einem Onlineshop */
export interface ShopLink {
  shop: ShopId; name: string; /** Adresse des Shops und Client ID, damit beim Erneuern nur das Geheimnis fehlt */ address?: string; client?: string; /** Bestellungen ab diesem Tag */ from: string; lastOk: string | null; error: { code: string; detail?: string } | null; /** Warum geschriebene Rechnungen gerade nicht hinausgehen */ hold: { code: string; detail?: string } | null; /** Fehlende Berechtigungen */ missing: string[]; /** Der Anbieter gibt Namen und Anschriften nicht frei */ blind: boolean
  /** Rechnungen von selbst schreiben */ auto: boolean; /** Gleich an den Kunden schicken: bei Amazon in das Kundenkonto, sonst per E-Mail */ send: boolean
  /** Bedeutung der Bestellstatus und Zahlungsarten, bei Shops, die nur darüber Auskunft geben */ statuses?: ShopStatus[]; pays?: ShopPay[]
}
/** Was sich an einer Verbindung einstellen lässt. `roles` nach Status, `later` nach Zahlungsart: Der Kunde zahlt erst nach der Lieferung. */
export interface ShopChange { auto?: boolean; send?: boolean; roles?: Record<string, StatusRole>; later?: Record<string, boolean> }
export interface ShopState { links: ShopLink[]; /** Gibt es schon Bestellungen? */ any: boolean; /** E-Mail-Versand ist eingerichtet */ mail: boolean }
export type ShopStart = 'today' | 'month' | 'days60'
export interface ShopInput { shop: ShopId; address?: string; id: string; secret: string; refresh?: string; start: ShopStart }
export interface ShopRefundRow { ref: string; at: string; gross: string; guess: boolean; /** Ohne Geld zurück: Die unbezahlte Bestellung ist kleiner geworden */ less: boolean; draft: number | null }
export interface ShopRow {
  id: number; shop: ShopId; number: string; date: string; buyer: string; land: string; gross: string; currency: string; items: number; paid: boolean; sent: string | null; /** Der Versandtag ist nur geschätzt (`true`) oder von Hand eingetragen (`false`) */ guessed: boolean | null
  /** `draft`: ein Entwurf liegt im Editor, `late`: nach der Rechnung storniert oder gewachsen (`more`) */ state: 'ready' | 'check' | 'wait' | 'draft' | 'late' | 'billed' | 'skipped' | 'cancelled'; more: string | null; why: ShopIssue | null; detail: string | null; error: { code: string; detail?: string } | null
  /** Warum keine Rechnung nötig ist. `gone`: storniert, während ein Entwurf offen ist */ off: 'test' | 'theirs' | 'gone' | null; docId: number | null; docNumber: string | null; /** Die Rechnung ist storniert */ voided: boolean; delivery: 'queued' | 'sent' | 'done' | 'failed' | null; deliveryError: { code: string; detail?: string } | null; refunds: ShopRefundRow[]
}
export interface ShopSync { added: number; billed: number; errors: { shop: ShopId; code: string; detail?: string }[] }
/** Umsätze für die Meldung im One-Stop-Shop */
export interface OssRow { country: string; rate: string; net: string; tax: string; /** Früheres Quartal, das eine Erstattung berichtigt */ fixes: string | null }

/** Laufende Zeitmessung. Sie steht in der Datenbank und übersteht einen Neustart. */
/** Anzahl der Einträge, die noch auf einen Kunden verweisen */
export interface ContactUse { final: number; drafts: number; recurring: number; times: number; measures: number }
export interface Timer { contactId: number | null; customer: string; project: string; activity: string; productId: number | null; note: string; person: string; rate: string; billable: boolean; at: string }
export interface TimeRow extends TimeEntry { state: 'open' | 'draft' | 'billed'; docId: number | null; number: string | null }
export type TimeInput = Partial<Omit<TimeEntry, 'id'>> & { id?: number | null; minutes: number; /** Kennzeichen vom Telefon gegen doppelte Einträge */ once?: string }
export interface TimeCustomer { key: string; contactId: number | null; customer: string; minutes: number; net: string; count: number }
export interface TimesState {
  rows: TimeRow[]; more: boolean; today: number; week: number; openMinutes: number; openNet: string; /** Kunden mit offenen Zeiten */ customers: TimeCustomer[]
  /** Schon verwendete Tätigkeiten je Kunde mit dem letzten Satz, neueste zuerst */ activities: { key: string; activity: string; productId: number | null; rate: string }[]
  projects: { key: string; project: string }[]; persons: string[]; last: TimeEntry | null; empty: boolean
}
export interface MeasureSummary { id: number; title: string; customer: string; date: string; source: string | null; positions: number; net: string; state: 'open' | 'draft' | 'partial' | 'billed'; docId: number | null; number: string | null }
export interface MeasureDetail { id: number; data: MeasureData; /** Zeitpunkt des letzten Sicherns */ at: string; docs: { id: number; number: string | null; kind: DocKind; status: 'draft' | 'final'; gross: string }[] }
export interface MeasureBill { positions: { id: string; name: string; qty: string; unit: string; net: string; how: 'measured' | 'planned' | 'none'; /** Rechnung, in der die Position schon voll berechnet ist */ billed?: string }[]; /** Abschläge, die abgezogen werden können. `own`: gehören zu diesem Aufmaß oder Auftrag */ partials: (DocSummary & { own: boolean })[]; kind: 'invoice' | 'partial' | 'final' }

/** Zeile im Warenkorb. Ohne Artikel braucht sie einen Namen, einen Endpreis und einen Steuersatz. */
export interface SaleLine { productId?: number; name?: string; qty: string; gross?: string; discountPct?: string; taxCase?: TaxCase }
export interface SaleResult { id: number; number: string; gross: string; paid: boolean; artifactId: number; /** GiroCode als Pfad in Modulen */ qr: { size: number; path: string } | null; kind: DocKind; paper: 'a4' | 80 | 58; email: string; /** Rückgeld, wenn bar bezahlt */ change?: string; /** Ohne Signatur der TSE entstanden */ outage?: boolean; /** `false`: Die Kassenlade ließ sich nicht öffnen */ drawer?: boolean }
/** Verkauf aus Sicht der Rückgabe: `qty` ist die Menge, die noch zurückkommen kann. */
export interface SaleLines { id: number; number: string; date: string; paid: boolean; pay: 'card' | 'transfer' | 'cash'; /** Rücknahme läuft über die Kasse */ till: boolean; /** Das Kartengerät kann den Betrag zurückgeben */ card?: boolean; lines: { id: string; name: string; unit: string; qty: string; sold: string; gross: string }[] }
export interface SaleDay { date: string; sales: { id: number; number: string; kind: DocKind; partner: string; gross: string; payment: 'card' | 'transfer' | 'cash'; payStatus: PayStatus }[]; total: string; /** Barzahlungen abzüglich Erstattungen */ cash: string; /** Kartenzahlungen abzüglich Erstattungen */ card: string; open: string }

/** Angeschlossenes Kartengerät */
export interface CardDevice { provider: 'zvt' | 'sumup'; name: string; host?: string; port?: number; /** Terminal-ID */ tid?: string; /** Das Gerät druckt nicht, der Kundenbeleg steht auf dem Beleg */ slips: boolean; /** Kassenschnitt mit dem Tagesabschluss */ close: boolean }
export interface CardFound { host: string; port: number; tid?: string }
export type CardInput = { kind: 'sale'; sale: SaleInput } | { kind: 'settle'; docId: number; amount: string } | { kind: 'cancel'; docId: number } | { kind: 'return'; docId: number; items: { line: string; qty: string }[]; restock: boolean }
/** Vorgang am Kartengerät. `ask`: Ausgang unklar, der Verkäufer entscheidet. `stuck`: bezahlt, aber der Beleg ließ sich nicht schreiben. */
export interface CardOp {
  id: number; kind: 'sale' | 'settle' | 'cancel' | 'return'; /** Erstattungen negativ */ amount: string; state: 'run' | 'check' | 'ask' | 'book' | 'stuck' | 'done' | 'failed'; step: CardStep; /** Lässt sich gerade abbrechen */ stop: boolean; reason: string | null
  /** Karte in Kurzform */ card: string; /** Der Kunde muss auf dem Händlerbeleg unterschreiben */ sign: boolean; slip: boolean; docId: number | null; /** Kassenbeleg einer bezahlten Rechnung */ nr: number | null; sale: SaleResult | null
}

/** Zustand der Kasse */
export interface TillState {
  /** Eingeschaltet und mit einer TSE verbunden */ ready: boolean; register: string | null; /** Einrichten hat begonnen, ist aber nicht fertig */ started: boolean
  tse: { serial: string; certId: string; test: boolean; since: string; /** Gerät statt Cloud */ device: boolean; until: string | null; /** Das Zertifikat läuft in den nächsten 90 Tagen ab */ expires: boolean } | null
  /** PUK und PINs warten darauf, dass der Nutzer sie aufbewahrt */ pins: boolean
  cash: string; /** Belege seit dem letzten Abschluss */ count: number; /** Der letzte Tag ist noch nicht abgeschlossen */ stale: boolean
  outage: { since: string; reason: string } | null; closings: number; hasData: boolean
  /** Privatentnahmen gibt es nur bei Einzelunternehmen und Personengesellschaften */ personal: boolean; expenses: boolean; vatFree: boolean
}
/** Gefundene TSE. `new`: noch nicht eingerichtet, `ready`: schon in Gebrauch, `missing`: Anschluss da, aber keine TSE darin */
export interface EpsonFound { host: string; port: number; state: 'new' | 'ready' | 'dead' | 'missing'; serial: string; certId: string; until: string }
export interface TillPins { puk?: string; admin: string; pin: string; serial: string; certId: string; register: string }
export interface TillRow { nr: number; kind: BonKind; at: string; text: string; gross: string; cash: string; docId: number | null; number: string | null; storno: boolean; signed: boolean; /** Lässt sich hier zurücknehmen */ undo: boolean; /** Bereits zurückgenommen */ undone: boolean }
export interface TillClosing { nr: number; day: string; at: string; first: number; last: number; cash: string; turnover: string; auto: boolean; difference: string }
/** Angaben für die Mitteilung ans Finanzamt, je Kasse */
export interface TillNotice { register: string; test: boolean; since: string; until: string | null; rows: ['tn_tax' | 'tn_place' | 'tn_kind' | 'tn_register' | 'tn_start' | 'tn_end' | 'tn_tse' | 'tn_cert' | 'tn_tsekind', string][] }
export interface TillMove { kind: MoveKind; amount: string; text?: string; category?: CategoryId; rate?: '19' | '7' | '0'; files?: { name: string; bytes: Uint8Array }[] }

/** Eine Zahlung in der Einnahmen-Überschuss-Übersicht */
export interface ProfitItem { date: string; party: string; number: string; amount: string; docId?: number; entryId?: number }
export interface ProfitRow { /** Zeile im Vordruck des Jahres */ row: number | null; label: Lang3; amount: string; items: ProfitItem[] }
// ---- Umsatzsteuer-Voranmeldung ----
export interface VatDue { period: string; due: string; /** Tage bis zur Frist, negativ nach Ablauf */ days: number }
export interface VatItem { date: string; party: string; number: string; amount: string; docId?: number; entryId?: number; /** Eigener Betrag, siehe VatOwn */ own?: number }
/** Zeile des Vordrucks. `value` ist die Bemessungsgrundlage in vollen Euro oder die Steuer in Cent, `tax` die Steuer zu einer Bemessungsgrundlage. */
export interface VatLine { kz: string; line: number | null; label: Lang3; unit: 'net' | 'tax'; sign: 1 | -1 | 0; value: string; taxKz: string | null; tax: string | null; items: VatItem[] }
/** Betrag, den kein Beleg hergibt. `each` wiederholt ihn in jedem Zeitraum bis `to`. */
export interface VatOwn { id: number; kz: string; amount: string; note: string; from: string; each: boolean; to?: string }
/** `changed`: Nach dem Senden hat sich noch etwas geändert. */
export interface VatPeriod { period: string; due: string; state: 'filed' | 'changed' | 'late' | 'open' | 'running' }
export interface VatChange { kz: string; party: string; number: string; was: string | null; now: string | null; docId?: number; entryId?: number }
export interface VatSetup { ready: boolean; since: string; land: Land | null; special: Record<string, string>; own: VatOwn[]; /** Kleinunternehmer */ small: boolean }
export interface VatReport {
  period: string; from: string; to: string; due: string; year: number; state: VatPeriod['state']; lines: VatLine[]; /** Werte je Kennzahl für Mein ELSTER */ kz: Record<string, string>; /** Positiv ist zu zahlen, negativ kommt zurück */ result: string
  filed: { id: number; at: string; corrected: boolean; result: string }[]; changes: VatChange[]; /** Steuernummer im ELSTER-Format */ taxNo: string | null; land: Land | null; /** Datei für Mein ELSTER möglich */ xml: boolean; /** Dateiformat dieses Jahres noch nicht bestätigt */ fresh: boolean
  hints: { noTaxNo: boolean; badTaxNo: boolean; waiting: number; bankOpen: number; drafts: number; noFile: { count: number; tax: string }; margin: string; untaxed: { count: number; sum: string }; /** Zusammenfassende Meldung nötig */ recap: boolean; mixed: boolean; /** Vorschlag für die Sondervorauszahlung */ special: string | null }
}
export interface VatPage { setup: VatSetup; rule: VatRule; periods: VatPeriod[]; report: VatReport | null; years: number[] }

export interface Profit {
  year: number; /** Jahr des Vordrucks, dessen Zeilen gezeigt werden */ form: number; exactForm: boolean; income: ProfitRow[]; expense: ProfitRow[]; incomeTotal: string; expenseTotal: string; profit: string; notDeductible: ProfitRow[]
  months: { in: string; out: string }[]; years: number[]
  hints: { noFile: ProfitItem[]; unpaid: number; margin: boolean; waiting: number; bankOpen: number; corporate: boolean; homeoffice: boolean }
}

/** `rate` ist der Satz oder `import` für Einfuhrumsatzsteuer, die der Zoll oder das Versandunternehmen berechnet. */
export interface EntryTax { rate: string; tax: string }
export interface EntryInput {
  id?: number | null; incomingId?: number | null; supplier: string; number?: string; date: string; dueDate?: string | null; category: CategoryId
  /** Brutto. Erstattungen und Gutschriften sind negativ. */
  gross: string; taxes?: EntryTax[]; /** Nutzungsdauer in Jahren für die Abschreibung */ years?: number | null; /** abweichendes Jahr nach der Zehn-Tage-Regel */ taxYear?: number | null
  note?: string; iban?: string; files?: { name: string; bytes: Uint8Array }[]
  /** Einkauf ohne ausgewiesene Steuer, für den wir sie schulden. Ohne Angabe bleibt alles wie es ist. */ vat?: VatKind | ''
  /** Datum der Zahlung, leer für noch offen, ohne Angabe bleibt alles wie es ist */ paidDate?: string | null
  /** Womit bezahlt: Kennung des Kontos, `cash` aus dem Kassenbuch oder `private` */ paidWith?: string
}
/** Weg einer Zahlung. Der Name fehlt bei `cash` und `private`, die heißen in jeder Sprache anders. */
export interface PayWay { id: string; label: string }
export interface EntryRow { id: number; supplier: string; number: string; date: string; dueDate: string | null; category: CategoryId; gross: string; tax: string; taxes: EntryTax[]; open: string; status: 'open' | 'overdue' | 'partial' | 'paid'; hasFile: boolean; incomingId: number | null; bank: boolean; /** Kassenbeleg, wenn bar aus der Kasse bezahlt */ till: number | null; paidDate: string | null; years: number | null; taxYear: number | null; note: string; iban: string; vat: VatKind | ''; /** Womit zuletzt bezahlt */ way: PayWay | null; /** Zeile im Kassenbuch */ cashNo: number | null; /** Der Monat ist abgeschlossen */ closed: boolean; /** Erst nach dem Abschluss erfasst */ late: boolean }
/** Eintrag, dem der Beleg fehlt. `sure`: Betrag und Name passen zum neuen Beleg. */
export interface EntryGap extends EntryRow { sure: boolean }
export interface EntryDetail extends EntryRow { files: { id: number; name: string; mime: string; size: number }[]; payments: { id: number; date: string; amount: string; type: string; bank: boolean; way: PayWay | null; cashNo: number | null }[] }
/** Was der letzte Beleg eines Lieferanten über den nächsten verrät */
export interface Supplier { name: string; category: CategoryId; taxRate: '19' | '7' | '0' | 'mix'; vat: VatKind | ''; years: number | null; iban: string; count: number }

/** Was vor einem Monatsabschluss noch fehlt */
export interface ClosingInfo { month: string; drafts: number; bankOpen: number; noFile: number; /** Zeitraum ohne vermerkte Voranmeldung */ vat: string | null }

/** Offener Posten, zu dem ein Kontoumsatz passen kann. `amount` hat das Vorzeichen des Kontos. */
export interface BankTarget { docId?: number; entryId?: number; paymentId?: number; kind: 'invoice' | 'refund' | 'entry' | 'payment'; number: string; party: string; date: string; dueDate: string | null; amount: string; /** Betrag nach Skonto */ skonto?: string; iban?: string }
export interface BankItem { docId?: number; entryId?: number; paymentId?: number; amount: string; /** Was mit dem Fehlbetrag geschieht. Ohne Angabe bleibt er offen. */ rest?: 'skonto' | 'writeoff'; number?: string; party?: string; kind?: BankTarget['kind']; /** Was danach noch offen ist, nur zur Anzeige */ stays?: string }
export interface BankCreate { category: CategoryId; taxRate: '19' | '7' | '0'; vat?: VatKind | ''; supplier?: string; years?: number; note?: string; files?: { name: string; bytes: Uint8Array }[] }
export interface BankSuggestion { level: 'sure' | 'likely'; why: 'number' | 'name' | 'amount' | 'skonto' | 'sum' | 'linked' | 'learned' | 'word' | 'own' | 'cards' | 'cash'; items: BankItem[]; create?: BankCreate }
export interface BankRow { id: number; account: string; date: string; amount: string; name: string; iban: string; purpose: string; rest: string; suggestion: BankSuggestion | null; items: { docId?: number; entryId?: number; number: string; party: string; category?: CategoryId; amount: string; type: string; paid: string; noFile: boolean }[] }
/** Konto auf der Seite „Bank und Kasse“ */
export interface AccountCard extends Account { /** So heißt es bei den Umsätzen */ key: string; main: boolean; /** Stand laut letztem Auszug */ balance: { date: string; amount: string } | null; /** Umsätze ohne Zuordnung */ open: number; count: number; /** Letzter eingelesener Tag */ last: string | null }
export interface BankState { rows: BankRow[]; open: number; sure: number; accounts: AccountCard[]; imports: { id: number; name: string; at: string; count: number; from: string; to: string }[] }
export interface BankChoices { targets: BankTarget[]; /** weitere offene Umsätze desselben Partners */ alike: number[]; create: BankCreate }
/** Verbindung zu einer Bank über FinTS. Die PIN steht nie darin. */
export interface FintsLink { id: string; bank: string; login: string; accounts: { iban: string; name: string; /** Umsätze dieses Kontos holen */ on: boolean }[]; /** Verfahren für die Freigabe */ methodName: string; lastOk: string | null; error: { code: string; detail?: string } | null; /** PIN ist gespeichert, der Abruf läuft täglich von selbst */ saved: boolean }
export interface FintsState { on: boolean; /** Eingeschaltet und mit Registrierungsnummer */ ready: boolean; /** Ende der Registrierungsnummer */ number: string | null; links: FintsLink[] }
export interface FintsInput { iban: string; /** Leer: die Adresse, die zur IBAN bekannt ist */ url?: string; login: string; pin: string; /** PIN merken und täglich abrufen */ keep: boolean }
export interface FintsDone { link: string; bank: string; added: number; known: number; pending: number; foreign: number; /** Kein Konto ausgewählt */ none: boolean; /** Weiter zurück liefert die Bank nichts, davor fehlt etwas */ gap?: string }
/** Nächster Schritt: eine Frage der Bank oder das Ergebnis */
export type FintsStep = (BankAsk & { run: string }) | ({ ask: 'done' } & FintsDone)
export interface BankImportResult { name: string; added: number; known: number; pending: number; foreign: number; error?: string; /** Konten, in die eingelesen wurde */ into?: string[]; /** Darunter eines, das bisher fehlte */ created?: boolean }

export type CashKind = 'opening' | 'settle' | 'expense' | 'income' | 'bank_out' | 'bank_in' | 'private_out' | 'private_in' | 'count'
export interface CashInput { kind: MoveKind; date: string; amount: string; text?: string; receipt?: string; category?: CategoryId; rate?: '19' | '7' | '0'; files?: { name: string; bytes: Uint8Array }[] }
export interface CashRow { id: number; date: string; kind: CashKind; amount: string; text: string; /** Text ist nur die feste Bezeichnung der Art */ plain: boolean; receipt: string; /** Bestand danach */ balance: string; docId: number | null; number: string | null; entryId: number | null; storno: boolean; undone: boolean; bank: boolean; /** Tag der Eingabe, wenn er später liegt */ late: string | null }
export interface CashState {
  on: boolean; started: boolean; since: string | null; balance: string; month: string; months: string[]; /** Bestand zu Monatsbeginn */ carried: string; rows: CashRow[]; closing: string
  personal: boolean; vatFree: boolean; expenses: boolean; /** Vorschlag für die nächste Quittungsnummer */ receipt: string; /** Zuletzt gezählt */ counted: string | null
}
/** Direkt an ELSTER senden. Alles davon richtet der Nutzer selbst ein. */
export interface ElsterState { /** Auf diesem Rechner möglich */ here: boolean; server: boolean; on: boolean; /** Vollständig eingerichtet */ ready: boolean; /** Ende der Hersteller-ID */ maker: string | null; eric: { version: string; years: number[]; signer: string | null } | null; cert: { name: string; until: string | null } | null; /** ELSTER verwirft die Daten nach der Prüfung */ test: boolean }
export type ElsterTask = { kind: 'return'; period: string } | { kind: 'special'; year: number; amount: string } | { kind: 'extension'; year: number }
export interface ElsterCheck { /** Steht für genau diese Zahlen */ key: string; errors: ElsterNote[]; hints: ElsterNote[]; pdf?: Uint8Array; corrected: boolean; test: boolean; amount: string | null; /** Hinweis der Steuerverwaltung schon gelesen */ read: boolean; cert: { name: string; until: string | null } }
/** Eine Sendung. `unknown`: Ob sie ankam, muss ein Mensch klären. */
export interface ElsterOp { id: number; kind: ElsterKind; period: string; test: boolean; state: 'run' | 'unknown' | 'sent' | 'failed'; at: string; ticket: string | null; reason: string | null; detail: string | null; pdf: boolean; amount: string | null; corrected: boolean; returnId: number | null }
export interface ElsterView { ready: boolean; /** ERiC kennt das Jahr dieses Zeitraums */ year: boolean; test: boolean; ops: ElsterOp[]; /** Sondervorauszahlung, die noch zu melden ist */ special: { year: number; amount: string | null; due: string } | null; /** Jahr, für das sich die Dauerfristverlängerung beantragen lässt */ ask: number | null }
