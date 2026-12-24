import { describe, expect, it } from 'vitest'
import { addDays, computeTotals } from '../src/core/calc.ts'
import { isIban, isLeitwegId, isVatId } from '../src/core/ids.ts'
import { obligation } from '../src/core/legal-rules.ts'
import { giroForDocument, giroPayload } from '../src/einvoice/girocode.ts'
import { checkDraft } from '../src/core/check.ts'
import { company, doc, line, partner } from './helpers.ts'

describe('Berechnung', () => {
  it('rundet Zeilen kaufmännisch und summiert ohne Fließkommafehler', () => {
    const t = computeTotals(doc({ lines: [line({ qty: '3', unitPrice: '0.335' }), line({ qty: '1', unitPrice: '0.1' }), line({ qty: '1', unitPrice: '0.2' })] }))
    expect(t.lines[0].net).toBe('1.01'); expect(t.lineNet).toBe('1.31'); expect(t.tax).toBe('0.25'); expect(t.gross).toBe('1.56')
  })
  it('verteilt Belegrabatt auf die Steuersätze', () => {
    const t = computeTotals(doc({ lines: [line({ qty: '1', unitPrice: '100' }), line({ qty: '1', unitPrice: '50', taxCase: 'S7' })], docDiscountPct: '10', shipping: '5' }))
    expect(t.groups).toEqual([{ taxCase: 'S19', category: 'S', rate: '19', basis: '95.00', tax: '18.05' }, { taxCase: 'S7', category: 'S', rate: '7', basis: '45.00', tax: '3.15' }])
    expect(t.gross).toBe('161.20')
  })
  it('Datum über Monats- und Schaltjahrgrenzen', () => { expect(addDays('2028-02-28', 2)).toBe('2028-03-01'); expect(addDays('2026-12-24', 14)).toBe('2027-01-07') })
})
describe('Kennungen', () => {
  it('IBAN', () => { expect(isIban('DE02 1203 0000 0000 2020 51')).toBe(true); expect(isIban('DE03 1203 0000 0000 2020 51')).toBe(false); expect(isIban('TR330006100519786457841326')).toBe(true) })
  it('USt-IdNr. mit Prüfziffer', () => { expect(isVatId('DE136695976')).toBe(true); expect(isVatId('DE136695975')).toBe(false); expect(isVatId('ATU12345678')).toBe(true) })
  it('Leitweg-ID', () => { expect(isLeitwegId('04011000-1234512345-06')).toBe(true); expect(isLeitwegId('04011000-1234512345-07')).toBe(false) })
})
describe('E-Rechnungspflicht', () => {
  const b = { gross: 1000, sellerCountry: 'DE', buyerCountry: 'DE', buyerIsBusiness: true, smallBusiness: false, turnoverAbove800k: false }
  it('Übergangsfristen', () => {
    expect(obligation({ ...b, supplyDate: '2026-12-20', issueDate: '2026-12-28' })).toBe('other_allowed_statute')
    expect(obligation({ ...b, supplyDate: '2026-12-20', issueDate: '2027-02-01' })).toBe('other_tolerated_bmf')
    expect(obligation({ ...b, supplyDate: '2026-12-20', issueDate: '2027-07-01' })).toBe('mandatory')
    expect(obligation({ ...b, supplyDate: '2027-01-05', issueDate: '2027-01-06' })).toBe('other_allowed_statute')
    expect(obligation({ ...b, supplyDate: '2027-01-05', issueDate: '2027-01-06', turnoverAbove800k: true })).toBe('mandatory')
    expect(obligation({ ...b, supplyDate: '2028-01-05', issueDate: '2028-01-06' })).toBe('mandatory')
    expect(obligation({ ...b, supplyDate: '2028-01-05', issueDate: '2028-01-06', gross: 250 })).toBe('exempt_small_amount')
  })
})
describe('GiroCode', () => {
  it('Aufbau nach EPC069-12', () => {
    expect(giroPayload({ name: 'Yıldız GmbH', iban: 'DE02 1203 0000 0000 2020 51', bic: 'BYLADEM1001', amount: '12.3', text: 'RE-1' })!.split('\n')).toEqual(['BCD', '002', '1', 'SCT', 'BYLADEM1001', 'Yıldız GmbH', 'DE02120300000000202051', 'EUR12.30', '', '', 'RE-1'])
  })
  it('nur bei Überweisung mit positivem Betrag', () => {
    expect(giroForDocument(doc(), company, 'RE-1', '10')).toContain('EUR10.00')
    expect(giroForDocument(doc(), company, 'RE-1', '-10')).toBeNull(); expect(giroForDocument(doc({ kind: 'cancellation' }), company, 'RE-1', '10')).toBeNull()
    expect(giroForDocument(doc({ payment: 'direct_debit' }), company, 'RE-1', '10')).toBeNull()
  })
})
describe('Pflichtangaben', () => {
  const codes = (d: ReturnType<typeof doc>, c = company) => checkDraft(d, c).filter((x) => x.severity === 'error').map((x) => `${x.field}:${x.code}`)
  it('vollständige Rechnung ist fehlerfrei', () => expect(codes(doc())).toEqual([]))
  it('findet fehlende Angaben', () => {
    expect(codes(doc({ partner: { ...partner, city: '' }, serviceDate: undefined, lines: [] }))).toEqual(expect.arrayContaining(['partner.city:required', 'serviceDate:service_date', 'lines:lines_required']))
    expect(codes(doc({ kind: 'cancellation', lines: [line({ qty: '-1' })] }))).toContain('preceding:preceding_required')
    expect(codes(doc(), { ...company, smallBusiness: true })).toContain('lines:small_business_tax')
    expect(codes(doc({ kind: 'small', lines: [line({ unitPrice: '999' })] }))).toContain('lines:small_limit')
  })
})
