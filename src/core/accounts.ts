import { cleanIban, formatIban } from './ids.ts'
import type { Company } from './types.ts'

/** Konto, auf dem Geld eingeht oder von dem bezahlt wird. `wallet` hat keine IBAN, etwa PayPal oder eine Kreditkarte. */
export interface Account { id: string; kind: 'bank' | 'wallet'; /** Eigener Name, erscheint nur im Programm */ name?: string; iban?: string; bic?: string; /** Steht auf der Rechnung */ bankName?: string; holder?: string; /** Wird nicht mehr verwendet, bleibt aber für alte Zahlungen lesbar */ off?: boolean }
/** Bezahlt mit eigenem Geld, also weder vom Geschäftskonto noch aus der Kasse */
export const PRIVATE = 'private'
/** Bezahlt aus dem Kassenbuch */
export const CASH = 'cash'

// Häufige Banken nach Bankleitzahl
const BLZ: Record<string, string> = {
  '50010517': 'ING', '12030000': 'DKB', '10011001': 'N26', '10010010': 'Postbank', '43060967': 'GLS Bank', '30020900': 'TARGOBANK', '20041133': 'comdirect', '20041144': 'comdirect', '20041155': 'comdirect', '76030080': 'Consorsbank', '70120400': 'Consorsbank',
  '50050201': 'Frankfurter Sparkasse', '10010123': 'Qonto', '31010833': 'Santander', '10010178': 'Revolut', '10077777': 'norisbank', '60050101': 'BW-Bank',
}
// Die vierte Stelle der Bankleitzahl nennt die Bankengruppe. Das reicht für einen Namen im Programm, aber nicht für die Rechnung.
const GROUP: Record<string, string> = { 2: 'HypoVereinsbank', 4: 'Commerzbank', 5: 'Sparkasse', 6: 'Volksbank Raiffeisenbank', 7: 'Deutsche Bank', 8: 'Commerzbank', 9: 'Volksbank Raiffeisenbank' }
const blzOf = (iban?: string): string => { const s = cleanIban(iban ?? ''); return /^DE\d{20}$/.test(s) ? s.slice(4, 12) : '' }
/** Name der Bank, wenn er sicher feststeht. Er darf auf die Rechnung. */
export const bankNameOf = (iban?: string): string | undefined => BLZ[blzOf(iban)]
/** Setzt den Banknamen zur IBAN ein, solange niemand selbst einen eingetragen hat. */
export const withBankName = <T extends { iban?: string; bankName?: string }>(old: T, iban: string): T => ({ ...old, iban, bankName: !old.bankName || old.bankName === bankNameOf(old.iban) ? bankNameOf(iban) ?? (old.bankName ? '' : old.bankName) : old.bankName })
export function bankOf(iban?: string): string {
  const blz = blzOf(iban)
  return BLZ[blz] ?? (blz[3] === '2' && !/^\d{3}20\d70$/.test(blz) ? '' : GROUP[blz[3]] ?? '')
}
/** Name eines Kontos in Listen */
export const accountTitle = (a: Pick<Account, 'name' | 'bankName' | 'iban'>, other = 'Konto'): string => a.name || a.bankName || bankOf(a.iban) || other
/** Die letzten vier Stellen, damit sich zwei Konten derselben Bank unterscheiden */
export const accountTail = (a: Pick<Account, 'iban'>): string => (a.iban ? `…${cleanIban(a.iban).slice(-4)}` : '')
export const accountLabel = (a: Pick<Account, 'name' | 'bankName' | 'iban'>, other?: string): string => [accountTitle(a, other), accountTail(a)].filter(Boolean).join(' ')
/** So heißt das Konto in eingelesenen Umsätzen. */
export const accountKey = (a: Pick<Account, 'id' | 'iban'>): string => cleanIban(a.iban ?? '') || a.id

const FIELDS = ['iban', 'bic', 'bankName', 'accountHolder'] as const
export type BankFields = Pick<Company, (typeof FIELDS)[number]>
export const bankFields = (c: BankFields): BankFields => ({ iban: c.iban, bic: c.bic, bankName: c.bankName, accountHolder: c.accountHolder })
export const sameBank = (a: BankFields, b: BankFields): boolean => FIELDS.every((k) => (a[k] ?? '').replace(/\s/g, '') === (b[k] ?? '').replace(/\s/g, ''))
/** Firmendaten mit der Bankverbindung eines bestimmten Kontos. GiroCode, E-Rechnung, Bankfeld und Fußzeile lesen alle von hier. */
export const withAccount = (c: Company, a?: Account): Company => (a?.iban ? { ...c, iban: a.iban, bic: a.bic, bankName: a.bankName, accountHolder: a.holder } : c)
export { formatIban }
