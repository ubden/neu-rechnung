import type { Company, DocData } from '../core/types.ts'
import { dec } from '../core/calc.ts'
import { DOC_TYPES } from '../core/doctypes.ts'
import { cleanIban, isIban } from '../core/ids.ts'

/** EPC-QR-Code (GiroCode) nach EPC069-12, Version 002, UTF-8, SEPA-Überweisung */
export function giroPayload(o: { name: string; iban: string; bic?: string; amount: string; text: string }): string | null {
  const amount = dec(o.amount)
  if (!isIban(o.iban) || !o.name.trim() || amount.lt('0.01') || amount.gt('999999999.99')) return null
  const lines = ['BCD', '002', '1', 'SCT', (o.bic ?? '').replace(/\s/g, '').toUpperCase(), o.name.trim().slice(0, 70), cleanIban(o.iban), `EUR${amount.toFixed(2)}`, '', '', o.text.trim().slice(0, 140)]
  let payload = lines.join('\n')
  while (new TextEncoder().encode(payload).length > 331) { lines[10] = lines[10].slice(0, -1); payload = lines.join('\n') }
  return payload
}

/** GiroCode nur, wenn der Empfänger tatsächlich überweisen soll */
export function giroForDocument(d: DocData, company: Company, number: string, payable: string): string | null {
  if (d.payment !== 'transfer' || !DOC_TYPES[d.kind].isInvoice || ['cancellation', 'credit_note', 'self_billing'].includes(d.kind)) return null
  if (dec(payable).lte(0) || !company.iban) return null
  return giroPayload({ name: company.accountHolder || company.name, iban: company.iban, bic: company.bic, amount: payable, text: number })
}
