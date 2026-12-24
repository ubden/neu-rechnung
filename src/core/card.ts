/** Angaben zu einer Kartenzahlung, wie sie auf Belegen und in der Kasse stehen. */
import type { BonPay } from './till.ts'
import type { CardNote } from './types.ts'

const NAMES: [RegExp, string][] = [[/giro|^ec$/i, 'girocard'], [/maestro/i, 'Maestro'], [/v.?pay/i, 'V PAY'], [/visa/i, 'Visa'], [/master/i, 'Mastercard'], [/amex|american/i, 'American Express'], [/diners/i, 'Diners Club'], [/jcb/i, 'JCB'], [/union|^cup$/i, 'UnionPay'], [/discover/i, 'Discover']]
export const brandName = (b: string | undefined): string => (b ? NAMES.find(([r]) => r.test(b))?.[1] ?? b.trim().slice(0, 40) : 'Karte')
/** Letzte Stellen der Karte, mehr geht niemanden etwas an */
export const lastDigits = (pan: string | undefined): string => /(\d{3,4})\D*$/.exec(pan ?? '')?.[1] ?? ''
/** Zahlungsart an der Kasse. Die Finanzverwaltung unterscheidet girocard und Kreditkarte, die TSE nur bar und unbar. */
export const cardPay = (c?: CardNote): Omit<BonPay, 'amount'> => ({ type: 'Unbar', name: brandName(c?.brand), ...(c?.kind === 'giro' ? { card: 'ECKarte' } : c?.kind === 'credit' ? { card: 'Kreditkarte' } : {}) })
/** Kurzform für Listen und Notizen: „girocard 1234“ */
export const cardLabel = (c: CardNote): string => [brandName(c.brand), lastDigits(c.pan)].filter(Boolean).join(' ')
/** Zeilen für den Beleg, wenn das Gerät selbst druckt oder seinen Beleg per E-Mail schickt */
export function cardRows(c: CardNote): string[] {
  const d = lastDigits(c.pan), m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(c.at ?? '')
  return [`${brandName(c.brand)}${d ? `, Karte endet auf ${d}` : ''}${m ? `, ${m[3]}.${m[2]}.${m[1]} ${m[4]}` : ''}`, [c.tid && `Terminal ${c.tid}`, c.receipt && `Beleg ${c.receipt}`, c.trace && `Vorgang ${c.trace}`, c.auth && `Genehmigung ${c.auth}`].filter(Boolean).join(', ')].filter(Boolean)
}
/** Kartengeräte füllen Zeilen mit Leerzeichen auf. In einer Schrift mit wechselnder Breite muss man links und rechts trennen. */
export const slipPair = (s: string): [string, string] | undefined => { const m = /^(.*?\S)\s{2,}(\S.*)$/.exec(s); return m ? [m[1], m[2].replace(/\s{2,}/g, ' ')] : undefined }
