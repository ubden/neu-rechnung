import type { HomeTaxCase, TaxCase } from '../core/types.ts'
import { ossOf } from '../core/tax.ts'
import { USUAL } from '../core/modules.ts'
import type { MailSettings, Prefs } from './types.ts'

export type AccountKey = HomeTaxCase | 'OSS' | 'ADV19' | 'ADV7' | 'ADV0' | TillAccount
/** Fernverkäufe in alle EU-Länder teilen sich ein Konto. Land und Satz stehen in der Buchung. */
export const accountKey = (t: TaxCase): AccountKey => (ossOf(t) ? 'OSS' : t as HomeTaxCase)
/** Konten für das Kassenbuch: Kasse, Geldtransit, Privatentnahme, Privateinlage, sonstige Barzahlungen, Kassendifferenz */
export const TILL_ACCOUNTS = ['CASH', 'TRANSIT', 'PRIV_OUT', 'PRIV_IN', 'CASH_OTHER', 'CASH_DIFF'] as const
export type TillAccount = (typeof TILL_ACCOUNTS)[number]
/** Vorschlagswerte. Der Nutzer stimmt sie mit seiner Steuerberatung ab und kann jedes Konto ändern. */
export const ACCOUNTS: Record<'SKR03' | 'SKR04', Record<AccountKey, string>> = {
  SKR03: { S19: '8400', S7: '8300', Z0: '8290', KU: '8195', RC13B: '8337', RC_EU: '8336', IC: '8125', EX: '8120', E4: '8100', MARGIN_USED: '8193', MARGIN_ART: '8193', MARGIN_ANTIQUE: '8193', TRAVEL: '8194', TRIANGLE: '8130', O: '8338', OSS: '8320', ADV19: '1718', ADV7: '1711', ADV0: '1710', CASH: '1000', TRANSIT: '1360', PRIV_OUT: '1800', PRIV_IN: '1890', CASH_OTHER: '1590', CASH_DIFF: '4900' },
  SKR04: { S19: '4400', S7: '4300', Z0: '4290', KU: '4185', RC13B: '4337', RC_EU: '4336', IC: '4125', EX: '4120', E4: '4100', MARGIN_USED: '4138', MARGIN_ART: '4138', MARGIN_ANTIQUE: '4138', TRAVEL: '4139', TRIANGLE: '4130', O: '4338', OSS: '4320', ADV19: '3272', ADV7: '3260', ADV0: '3250', CASH: '1600', TRANSIT: '1460', PRIV_OUT: '2100', PRIV_IN: '2180', CASH_OTHER: '1370', CASH_DIFF: '6300' },
}
export const DEFAULT_PREFS: Prefs = {
  uiLanguage: 'de', theme: 'system', paymentDays: 14, defaultTemplate: 'classic', defaultEFormat: 'zugferd', docLanguage: 'de',
  numberFormats: { invoice: 'RE-{YYYY}-{NNNN}', self_billing: 'GS-{YYYY}-{NNNN}', quote: 'AN-{YYYY}-{NNNN}', order: 'AB-{YYYY}-{NNNN}', delivery: 'LS-{YYYY}-{NNNN}', proforma: 'PF-{YYYY}-{NNNN}', dunning: 'MA-{YYYY}-{NNNN}' },
  modules: [...USUAL], oss: false, fileName: '{BELEGART}_{NUMMER}',
  baseRate: '', receiptPaper: 'a4', receiptPrint: false, printers: {}, drawer: { on: false }, label: { format: 'a4-65', design: 'price', dx: 0, dy: 0 }, work: { group: 'activity', step: 0, sheet: true, openings: 'all' },
  datev: { consultant: '', client: '', chart: 'SKR03', accountLength: 4, fiscalYearStart: '01-01', debtor: '10000', accounts: {} },
}
export const DEFAULT_MAIL: MailSettings = {
  fromName: '', fromAddress: '',
  smtp: { host: '', port: 587, secure: false, user: '', hasPassword: false },
  imap: { enabled: false, host: '', port: 993, secure: true, user: '', folder: 'INBOX', hasPassword: false, sinceDays: 30, intervalMinutes: 15, plainPdf: false },
  subject: '{BELEGART} {NUMMER}',
  body: 'Guten Tag,\n\nanbei erhalten Sie {BELEGART} {NUMMER} vom {DATUM} über {BETRAG}.\n\nMit freundlichen Grüßen\n{FIRMA}',
}
/** Einstellungen, die bestimmen, wie gerechnet und gebucht wird. Aussehen, Drucker und zuletzt Gewähltes gehören nicht ins Protokoll. */
export const rules = ({ uiLanguage: _u, theme: _t, lastBackup: _b, printers: _p, label: _l, work: _w, receiptPrint: _r, numberFormats: _n, ...x }: Prefs) => x
