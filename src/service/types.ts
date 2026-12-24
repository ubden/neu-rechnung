import type { Company, DocData, DocKind, FieldIssue, ParsedInvoice, Party, Totals, ValidationReport } from '../core/types.ts'
import type { Obligation } from '../core/legal-rules.ts'
import type { ModuleId } from '../core/modules.ts'
import type { CloudNotice } from './cloud.ts'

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
  /** Muster für Dateinamen von PDF und XML, siehe core/filename.ts */
  fileName: string
  /** Basiszinssatz in Prozent, vom Nutzer gepflegt (ändert sich zum 1.1. und 1.7.) */
  baseRate: string
  datev: { consultant: string; client: string; chart: 'SKR03' | 'SKR04'; accountLength: number; fiscalYearStart: string; debtor: string; accounts: Record<string, string> }
  backupDir?: string
  lastBackup?: string
}
export interface MailSettings {
  fromName: string; fromAddress: string
  smtp: { host: string; port: number; secure: boolean; user: string; hasPassword: boolean }
  imap: { enabled: boolean; host: string; port: number; secure: boolean; user: string; folder: string; hasPassword: boolean; sinceDays: number; intervalMinutes: number; plainPdf: boolean }
  subject: string; body: string; bcc?: string
}
export type PayStatus = 'draft' | 'open' | 'overdue' | 'partial' | 'paid' | 'cancelled' | 'corrected' | 'settled' | 'none' | 'pending' | 'in_progress' | 'delivered' | 'unbilled' | 'declined'
export interface DocSummary { id: number; status: 'draft' | 'final'; kind: DocKind; number: string | null; date: string; dueDate: string | null; partner: string; net: string; gross: string; open: string; payStatus: PayStatus; sentAt: string | null; dunningLevel: number }
export interface DocDetail extends DocSummary {
  data: DocData; totals: Totals; report: ValidationReport | null
  artifacts: { id: number; role: string; name: string; mime: string; sha256: string; size: number }[]
  payments: { id: number; date: string; amount: string; type: string; note: string | null; voided: number }[]
  links: { id: number; number: string; kind: DocKind; direction: 'from' | 'to' }[]
  mails: { to_addr: string; cc: string | null; subject: string; files: string | null; sent_at: string }[]
}
export interface DocFile { id: number; name: string; mime: string; size: number; send: number; sent_at: string | null }
/** Internes zum Beleg. Beides bleibt auch nach dem Festschreiben änderbar und steht nie auf dem Beleg. */
export interface DocExtras { note: string; files: DocFile[] }
export interface Contact extends Party { id: number; eformat?: DocData['eformat']; note?: string; /** Weitere Empfänger jeder E-Mail an diesen Kunden */ cc?: string }
export interface Product { id: number; name: string; description?: string; articleNo?: string; unit: string; price: string; taxCase: DocData['lines'][number]['taxCase'] }
export interface CheckResult { issues: FieldIssue[]; totals: Totals; obligation: Obligation }
export interface IncomingSummary { id: number; name: string; source: string; sender: string | null; supplier: string | null; number: string | null; date: string | null; due_date: string | null; gross: string | null; currency: string | null; status: string; verdict: ValidationReport['verdict']; duplicate_of: number | null; received_at: string }
export interface IncomingDetail extends IncomingSummary { parsed: ParsedInvoice | null; report: ValidationReport; note: string | null; isPdf: boolean }
export interface Recurring { id: number; name: string; interval: 'monthly' | 'quarterly' | 'halfyearly' | 'yearly'; anchor_day: number; next_date: string; end_date: string | null; active: number; data: DocData }
export interface AppState { cloud: CloudNotice; setup: boolean; company: Company | null; prefs: Prefs; version: string; dataDir: string; overdueCount: number; incomingNew: number }
