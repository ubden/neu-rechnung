import { bankOf } from '../core/accounts.ts'
import { cleanIban, isIban } from '../core/ids.ts'

/**
 * FinTS-Adressen, die diese Banken auf ihren eigenen Seiten nennen. Die amtliche Liste aller Banken bekommt nur, wer ein Produkt registriert hat,
 * und sie darf nicht weitergegeben werden. Für alle anderen Banken trägt man die Adresse deshalb selbst ein.
 */
const KNOWN: Record<string, string> = {
  '50010517': 'https://fints.ing.de/fints/', '12030000': 'https://fints.dkb.de/fints',
  '20041133': 'https://fints.comdirect.de/fints', '20041144': 'https://fints.comdirect.de/fints', '20041155': 'https://fints.comdirect.de/fints',
}
export const blzOfIban = (iban: string): string => { const s = cleanIban(iban); return isIban(s) && s.startsWith('DE') ? s.slice(4, 12) : '' }
/** Was sich aus der IBAN schon ergibt, damit es niemand tippen muss */
export function bankGuess(iban: string): { blz: string; name: string; url: string; /** Bei der ING ist der Anmeldename Teil der IBAN. */ login: string } {
  const blz = blzOfIban(iban), name = blz ? bankOf(iban) : ''
  return { blz, name, url: KNOWN[blz] ?? (name === 'Commerzbank' ? 'https://fints.commerzbank.de/fints' : ''), login: blz === '50010517' ? cleanIban(iban).slice(-10) : '' }
}
