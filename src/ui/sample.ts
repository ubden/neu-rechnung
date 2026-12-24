import type { Contact } from '../service/types.ts'
import type { DocData, Party } from '../core/types.ts'
import { addDays, localToday } from '../core/calc.ts'
/** Beispielbeleg für Vorschauen in Einrichtung und Vorlageneditor */
export function sampleDoc(small = false): DocData {
  const today = localToday(), taxCase = small ? 'KU' as const : 'S19' as const
  return {
    kind: 'invoice', date: today, serviceDate: today, dueDate: addDays(today, 14), partner: { name: 'Musterkunde GmbH', contactName: 'Kim Beispiel', street: 'Beispielallee 5', zip: '50667', city: 'Köln', country: 'DE', customerNo: '10001' },
    lines: [
      { id: '1', name: 'Beratung vor Ort', description: 'Bestandsaufnahme und Planung', qty: '4', unit: 'HUR', unitPrice: '85', taxCase, articleNo: 'B-100' },
      { id: '2', name: 'Montage', qty: '1', unit: 'LS', unitPrice: '320', taxCase, articleNo: 'M-20' },
      { id: '3', name: 'Material', description: 'laut Lieferschein', qty: '12.5', unit: 'MTR', unitPrice: '7.9', taxCase, articleNo: 'X-7' },
    ],
    payment: 'transfer', eformat: 'zugferd', templateId: 'classic', language: 'de',
  }
}
export const partyOf = (c: Contact | Party): Party => { const { id: _i, eformat: _e, note: _n, cc: _c, ...p } = c as Contact; return p }
export const partyText = (p: Party): string => [p.street, p.street2, [p.zip, p.city].filter(Boolean).join(' '), p.country !== 'DE' ? p.country : ''].filter(Boolean).join('\n')
