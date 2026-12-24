import { Validator } from '../src/validation/validator.ts'
import type { Company, DocData, DocLine, Party, TaxCase } from '../src/core/types.ts'

export const newValidator = () => new Validator('resources/rules', 'build/sef')
export const company: Company = {
  name: 'Yıldız & Söhne GmbH', legalForm: 'GmbH', contactName: 'Ayşe Yıldız', street: 'Musterstraße 12', zip: '10115', city: 'Berlin', country: 'DE',
  vatId: 'DE123456788', taxNumber: '37/123/45678', email: 'rechnung@yildiz-beispiel.de', phone: '+49 30 1234567', registerId: 'HRB 12345 B', registerCourt: 'Amtsgericht Charlottenburg',
  managers: 'Ayşe Yıldız', iban: 'DE02120300000000202051', bic: 'BYLADEM1001', bankName: 'Beispielbank', creditorId: 'DE98ZZZ09999999999', smallBusiness: false, turnoverAbove800k: false,
}
export const partner: Party = { name: 'Käufer <Test> AG', contactName: 'Max Muster', street: 'Hauptstr. 1', zip: '80331', city: 'München', country: 'DE', vatId: 'DE136695976', email: 'einkauf@kaeufer-beispiel.de', customerNo: 'K-1001' }
export const line = (o: Partial<DocLine> = {}): DocLine => ({ id: Math.random().toString(36).slice(2), name: 'Beratung', description: 'Softwareberatung vor Ort', qty: '3', unit: 'HUR', unitPrice: '95.50', taxCase: 'S19', ...o })
export const doc = (o: Partial<DocData> = {}): DocData => ({
  kind: 'invoice', date: '2027-01-15', serviceDate: '2027-01-10', dueDate: '2027-01-29', partner, lines: [line()], payment: 'transfer', eformat: 'xrechnung-cii', templateId: 'classic', language: 'de', ...o,
})
export const forCase = (t: TaxCase): DocData => {
  const l = [line({ taxCase: t }), line({ name: 'Material', qty: '2.5', unit: 'KGM', unitPrice: '12.345', taxCase: t, discountPct: '10' })]
  const at: Party = { ...partner, name: 'Wiener Handels GmbH', street: 'Ring 1', zip: '1010', city: 'Wien', country: 'AT', vatId: 'ATU12345678' }
  if (['IC', 'RC_EU', 'TRIANGLE'].includes(t)) return doc({ lines: l, partner: at })
  if (['EX', 'O'].includes(t)) return doc({ lines: l, partner: { ...partner, country: 'CH', zip: '8001', city: 'Zürich', vatId: undefined } })
  return doc({ lines: l })
}
const ref = [{ number: 'RE-2026-0042', date: '2026-12-01' }]
export const kindSamples: Record<string, DocData> = {
  invoice: doc({ lines: [line(), line({ name: 'Buch', unitPrice: '19.99', unit: 'C62', taxCase: 'S7' })], docDiscountPct: '3', shipping: '6.90', skonto: { days: 10, percent: '2' }, orderRef: 'B-77', contractRef: 'V-1', projectRef: 'P-9' }),
  recurring_invoice: doc({ kind: 'recurring_invoice', serviceDate: undefined, periodStart: '2027-01-01', periodEnd: '2027-12-31', lines: [line({ name: 'Miete Büro', unit: 'MON', qty: '1', unitPrice: '1200' })] }),
  collective: doc({ kind: 'collective', serviceDate: undefined, periodStart: '2027-01-01', periodEnd: '2027-01-31', lines: [line({ deliveryNote: 'LS-1' }), line({ deliveryNote: 'LS-2', periodStart: '2027-01-05', periodEnd: '2027-01-06' })] }),
  small: doc({ kind: 'small', lines: [line({ qty: '1' })], payment: 'card' }),
  cancellation: doc({ kind: 'cancellation', preceding: ref, reason: 'Storno zu RE-2026-0042', lines: [line({ qty: '-3' }), line({ qty: '-2', discountPct: '5' })], docDiscountPct: '3', shipping: '-5' }),
  correction: doc({ kind: 'correction', preceding: ref, reason: 'Falscher Leistungszeitraum' }),
  credit_note: doc({ kind: 'credit_note', reason: 'Mängelrüge', projectRef: 'P-9' }),
  self_billing: doc({ kind: 'self_billing', partner: { ...partner, phone: '+49 89 1', iban: 'DE02120300000000202051' } }),
  partial: doc({ kind: 'partial' }), partial_construction: doc({ kind: 'partial', construction: true, lines: [line({ taxCase: 'RC13B' })] }),
  prepayment: doc({ kind: 'prepayment' }), part_invoice: doc({ kind: 'part_invoice' }), partial_final: doc({ kind: 'partial_final', construction: true }),
  final: doc({ kind: 'final', preceding: [...ref, { number: 'RE-2026-0050', date: '2026-12-10' }], lines: [line({ qty: '100' }), line({ name: 'Abzug Abschlagsrechnung RE-2026-0042', qty: '-1', unitPrice: '3000', unit: 'C62' }), line({ name: 'Abzug RE-2026-0050', qty: '-1', unitPrice: '2000', unit: 'C62' })] }),
  final_construction: doc({ kind: 'final', construction: true, preceding: ref }),
  direct_debit: doc({ payment: 'direct_debit', mandateRef: 'M-1', partner: { ...partner, iban: 'DE02120300000000202051' } }),
  card: doc({ payment: 'card' }), deliver_to: doc({ deliverTo: { name: 'Lager Nord', street: 'Kai 3', zip: '20457', city: 'Hamburg', country: 'DE' } }), negative_price: doc({ lines: [line(), line({ name: 'Altteile', unitPrice: '-10' })] }),
  leitweg: doc({ partner: { ...partner, leitwegId: '04011000-1234512345-06' } }), many_decimals: doc({ lines: [line({ qty: '1.333', unitPrice: '0.123456' }), line({ qty: '7', unitPrice: '33.335' })] }),
}
