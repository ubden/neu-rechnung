import { describe, expect, it } from 'vitest'
import { computeTotals } from '../src/core/calc.ts'
import { checkDraft } from '../src/core/check.ts'
import { EU_RATES } from '../src/core/eu-rates.ts'
import { ossCase, ossOf, taxOf } from '../src/core/tax.ts'
import type { DocData } from '../src/core/types.ts'
import { writeCii } from '../src/einvoice/cii.ts'
import { termsText, toSemantic } from '../src/einvoice/model.ts'
import { bookingBatch, COLUMNS } from '../src/export/datev.ts'
import { ACCOUNTS } from '../src/service/defaults.ts'
import { bookingsFor } from '../src/service/exports.ts'
import { profit } from '../src/service/profit.ts'
import { checkBatch } from './datev-rules.ts'
import { company, doc, line, newValidator, partner } from './helpers.ts'
import { newApp } from './service-helpers.ts'

const wien = { name: 'Josef Beispiel', street: 'Ring 1', zip: '1010', city: 'Wien', country: 'AT', isPrivate: true }
const far = (o: Partial<DocData> = {}): DocData => doc({ partner: wien, eformat: 'pdf', prices: 'gross', lines: [line({ qty: '2', unit: 'C62', gross: '60', unitPrice: '50', taxCase: 'OSS:AT:20' })], ...o })
const codes = (d: DocData) => checkDraft(d, company).map((i) => i.code)

describe('Fernverkauf über One-Stop-Shop', () => {
  it('kennt Land und Satz', () => {
    expect(ossOf('OSS:FR:5.5')).toEqual({ land: 'FR', rate: '5.5' }); expect(ossOf('S19')).toBeUndefined(); expect(ossOf('OSS:FR:')).toBeUndefined()
    expect(taxOf('OSS:FR:5.5')).toMatchObject({ category: 'S', rate: '5.5', labelDe: '5,5 % USt. Frankreich (OSS)', labelTr: '%5,5 KDV, Fransa (OSS)' })
    expect(Object.keys(EU_RATES)).toHaveLength(27); for (const [l, rates] of Object.entries(EU_RATES)) for (const r of rates) expect(ossOf(ossCase(l, r))).toEqual({ land: l, rate: r })
  })
  it('rechnet mit dem Satz des Bestimmungslandes', () => { expect(computeTotals(far())).toMatchObject({ net: '100.00', tax: '20.00', gross: '120.00' }) })
  it('lässt weder gemischte Länder noch einen falschen Empfänger noch Kleinbeträge zu', () => {
    expect(codes(far())).toEqual([])
    expect(codes(far({ lines: [...far().lines, line({ taxCase: 'S19' })] }))).toContain('oss_mixed'); expect(codes(far({ lines: [...far().lines, line({ taxCase: 'OSS:FR:20' })] }))).toContain('oss_mixed')
    expect(codes(far({ partner: { ...wien, country: 'FR' } }))).toContain('oss_country'); expect(codes(far({ partner: { ...partner, isPrivate: true }, deliverTo: { name: 'x', street: 'y', zip: '1010', city: 'Wien', country: 'AT' } }))).toEqual([])
    expect(codes(far({ kind: 'small', lines: [line({ qty: '1', gross: '60', taxCase: 'OSS:AT:20' })] }))).toContain('small_excluded')
  })
  it('besteht als E-Rechnung die amtliche Prüfung', async () => {
    const v = newValidator()
    for (const [land, rates] of Object.entries(EU_RATES)) { if (land === 'DE') continue
      const { report } = await v.validate(new TextEncoder().encode(writeCii(toSemantic(far({ partner: { ...wien, country: land, vatId: undefined, email: 'a@b.example' }, lines: rates.map((r) => line({ taxCase: ossCase(land, r) })) }), company, 'RE-1', 'zugferd'))))
      expect(report.messages.filter((m) => m.severity !== 'information').map((m) => `${land} ${m.rule} ${m.text}`)).toEqual([])
    }
  }, 60_000)
  it('bucht nach DATEV mit Schlüssel 240, Land und Satz', () => {
    const list = [...bookingsFor({ number: 'RE-1', date: '2027-01-15', data: far() }, (k) => ACCOUNTS.SKR03[k], '10001'), ...bookingsFor({ number: 'RE-2', date: '2027-01-15', data: far({ partner: { ...wien, country: 'GR' }, lines: [line({ taxCase: 'OSS:GR:6' })] }) }, (k) => ACCOUNTS.SKR04[k], '10001')]
    expect(list[0]).toMatchObject({ amount: '120.00', contra: '8320', key: '240', euVatId: 'AT', euRate: '20' }); expect(list[1]).toMatchObject({ contra: '4320', euVatId: 'EL', euRate: '6' })
    const r = checkBatch(bookingBatch({ consultant: '29098', client: '55003', chart: 'SKR03', accountLength: 4, fiscalYearStart: '2027-01-01', from: '2027-01-01', to: '2027-01-31', label: 'Test', createdAt: new Date() }, list)), at = (n: string) => r.rows[0][COLUMNS.indexOf(n)]
    expect(r.problems).toEqual([]); expect([at('BU-Schlüssel'), at('EU-Land u. UStID (Bestimmung)'), at('EU-Steuersatz (Bestimmung)')]).toEqual(['"0240"', '"AT"', '20,00'])
    expect(r.rows[1][COLUMNS.indexOf('EU-Steuersatz (Bestimmung)')]).toBe('06,00')
  })
  it('steht in der EÜR als Auslandsumsatz, die Steuer als vereinnahmt', async () => {
    const app = newApp(), id = await app.finalize(app.saveDraft(far({ date: '2026-03-01', serviceDate: '2026-03-01', dueDate: '2026-03-15' })))
    app.addPayment({ docId: id, date: '2026-03-02', amount: '120.00', type: 'payment' })
    expect(profit(app, 2026).income.map((r) => [r.row, r.amount])).toEqual([[16, '100.00'], [17, '20.00']])
  })
  it('nennt den Zahlungsweg des Shops', () => { expect(termsText(far({ payment: 'card', paidOn: '2027-01-10', paidBy: 'PayPal' }), '0.00')).toContain('Bezahlt über PayPal am 10.01.2027') })
})
