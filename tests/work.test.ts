import { describe, expect, it } from 'vitest'
import { laborCost, laborNote, laborShare, showsLabor } from '../src/core/labor.ts'
import { billQty, deviation, evaluate, measure, pretty, type MeasurePos, type Room, guessTake } from '../src/core/measure.ts'
import { billLines, hm, hours, parseTime, roundUp, timeText, type TimeEntry } from '../src/core/worktime.ts'
import { doc, line, partner } from './helpers.ts'

const entry = (o: Partial<TimeEntry> = {}): TimeEntry => ({ id: 1, contactId: 1, customer: 'Käufer', project: '', activity: 'Montage', productId: null, note: '', person: '', date: '2027-02-01', start: null, end: null, pause: 0, minutes: 60, rate: '60', taxCase: 'S19', billable: true, ...o })
describe('Vorschlag aus dem Namen', () => {
  it.each([['Wände und Decken streichen', 'MTK', 'walls,ceiling'], ['Deckenanstrich', 'MTK', 'ceiling'], ['Boden abdecken', 'MTK', 'floor'], ['Abdeckung aus Folie', 'MTK', ''], ['Parkett verlegen, Wände schützen', 'MTK', 'floor'], ['Sockelleisten', 'MTR', 'perimeter'], ['Wände streichen', 'MTR', ''], ['Wände', 'LS', '']])('%s in %s', (name, unit, want) => { expect(guessTake(name, unit).join()).toBe(want) })
})
describe('Zeiteingabe', () => {
  it.each([
    ['2,5', 150], ['2.5', 150], ['2', 120], ['24', 1440], ['25', 25], ['90', 90], ['90 min', 90], ['90dk', 90], ['2:30', 150], ['2h30', 150], ['2h 30m', 150], ['2 Std. 30 Min.', 150], ['2 sa 30 dk', 150], ['1h', 60], ['1,5 Std', 90], ['0,25', 15], [',5', 30], ['12 h', 720], ['45m', 45],
  ])('versteht die Dauer "%s"', (s, m) => { expect(parseTime(s)).toEqual({ minutes: m }) })
  it.each([
    ['8-12', 240, '08:00', '12:00', 0], ['8:00-16:30', 510, '08:00', '16:30', 0], ['8.15 – 9.45', 90, '08:15', '09:45', 0], ['0830-1200', 210, '08:30', '12:00', 0], ['8-12, 13-17', 480, '08:00', '17:00', 60], ['8-12 und 12:30-16', 450, '08:00', '16:00', 30],
    ['8-17 Pause 45', 495, '08:00', '17:00', 45], ['8-17, 45 min pause', 495, '08:00', '17:00', 45], ['8-17 mola 30', 510, '08:00', '17:00', 30], ['8 bis 12 Uhr', 240, '08:00', '12:00', 0], ['22-6', 480, '22:00', '06:00', 0], ['20-24', 240, '20:00', '00:00', 0], ['20-24, 1-3', 360, '20:00', '03:00', 60],
  ])('versteht die Uhrzeiten "%s"', (s, minutes, start, end, pause) => { expect(parseTime(s)).toEqual({ minutes, start, end, pause }) })
  it.each(['', 'abc', '0', '8-', '8-25', '8:75-9', '2:75', '-3', '25:00', '1500', '8-12, 11-14, 9-10', '8-9 Pause 60', '8-12, 30'])('lehnt "%s" ab', (s) => { expect(parseTime(s)).toBeNull() })
  it('schreibt Einträge so, dass sie sich wieder lesen lassen', () => {
    for (const s of ['8-12, 13-17', '22-6', '2:30', '95 min']) { const t = parseTime(s)!; expect(parseTime(timeText({ start: null, end: null, pause: 0, ...t }))).toEqual(t) }
    expect([hm(5), hm(150), hours(20), hours(100), roundUp(61, 15), roundUp(60, 15), roundUp(61, 0)]).toEqual(['0:05', '2:30', '0.33', '1.67', 75, 60, 61])
  })
})
describe('Stunden zu Rechnungszeilen', () => {
  const list = [entry({ id: 3, date: '2027-02-02', minutes: 50, note: 'Fenster' }), entry({ id: 1, minutes: 50, start: '08:00', end: '08:50' }), entry({ id: 2, minutes: 20, activity: 'Fahrt', rate: '40' }), entry({ id: 4, minutes: 10, rate: '60.00' })]
  it('fasst nach Tätigkeit zusammen und addiert vor dem Runden', () => {
    const r = billLines(list, 'activity', 0)
    expect(r.map((x) => [x.line.name, x.line.qty, x.line.unit, x.line.unitPrice, x.line.periodStart, x.line.periodEnd, x.items.map((i) => i.id)])).toEqual([['Montage', '1.83', 'HUR', '60', '2027-02-01', '2027-02-02', [1, 4, 3]], ['Fahrt', '0.33', 'HUR', '40', '2027-02-01', '2027-02-01', [2]]])
    expect(billLines(list, 'activity', 15).map((x) => x.line.qty)).toEqual(['2.25', '0.5'])
  })
  it('trennt nach Tag, Eintrag und Projekt', () => {
    expect(billLines(list, 'day', 0).map((x) => [x.line.name, x.line.qty, x.line.description])).toEqual([['Montage', '1', undefined], ['Fahrt', '0.33', undefined], ['Montage', '0.83', 'Fenster']])
    expect(billLines(list, 'entry', 0)).toHaveLength(4)
    expect(billLines(list, 'entry', 0).find((x) => x.items[0].id === 1)!.line.description).toBe('01.02.2027, 08:00 bis 08:50 Uhr')
    expect(billLines([entry(), entry({ id: 2, project: 'Dach' })], 'activity', 0).map((x) => x.line.description)).toEqual([undefined, 'Dach'])
  })
})
describe('Formeln', () => {
  it.each([
    ['4,5*2,5', '11.25'], ['4.5 x 2.5', '11.25'], ['2 × (4,50 + 3,20) × 2,50', '38.5'], ['2(3+4)', '14'], ['10:4', '2.5'], ['3²', '9'], ['2^3', '8'], ['-2*3', '-6'], ['-(2+3)', '-5'], ['1/2*4*3', '6'], ['250 cm * 3 m', '7.5'], ['120mm x 2', '0.24'], ['12 m²', '12'], ['1.250,50 + 1', '1251.5'], ['=3*4', '12'], ['3*4=12', '12'], ['0,1+0,2', '0.3'], ['7', '7'], ['2-3+4', '3'], ['5 - -2', '7'],
  ])('rechnet "%s"', (s, v) => { expect(evaluate(s)?.toFixed()).toBe(v) })
  it('rechnet Kreise mit Pi', () => { expect(evaluate('pi*2²')?.toFixed(4)).toBe('12.5664') })
  it.each(['', '3+', '(3', '3)', '3/0', '3 4', 'abc', '2**3', '3^x', '1,2,3', 'constructor', '2^99'])('lehnt "%s" ab', (s) => { expect(evaluate(s)).toBeNull() })
  it('schreibt Formeln einheitlich und mit gleichem Ergebnis', () => {
    expect(pretty('2x(4.5+3.2)*2,5-1:2')).toBe('2 × (4,5 + 3,2) × 2,5 − 1 : 2'); expect(pretty('-1*2')).toBe('−1 × 2'); expect(pretty('250cm*3')).toBe('250 cm × 3')
    for (const s of ['2x(4.5+3.2)*2,5-1:2', '-(3+2)²', '250cm*3', '1.250,50+1']) expect(evaluate(pretty(s))?.toFixed()).toBe(evaluate(s)!.toFixed())
  })
})
describe('Aufmaß', () => {
  const rooms: Room[] = [
    { id: 'a', name: 'Wohnzimmer', l: '5,2', b: '3,8', h: '2,5', openings: [{ id: 'f', kind: 'window', n: '2', w: '1,2', h: '1,4' }, { id: 't', kind: 'door', n: '1', w: '1,01', h: '2,6' }] },
    { id: 'b', name: 'Flur', l: '4+1,5', b: '1,2', h: '2,5', openings: [] }, { id: 'c', name: 'Giebelwand', l: '6', b: '', h: '3', openings: [] },
  ]
  const pos = (o: Partial<MeasurePos> = {}): MeasurePos => ({ id: 'p', name: 'Wände', unit: 'MTK', unitPrice: '9', taxCase: 'S19', take: ['walls'], skip: [], rule: 'all', rows: [], ...o })
  it('nimmt Wände aus den Räumen und zieht Öffnungen ab', () => {
    const m = measure(pos(), rooms)
    expect(m.rows.map((r) => [r.text, r.part, r.formula, r.value])).toEqual([
      ['Wohnzimmer', 'walls', '2 × (5,20 + 3,80) × 2,50', '45'], ['Wohnzimmer', 'window', '−2 × 1,20 × 1,40', '-3.36'], ['Wohnzimmer', 'door', '−1,01 × 2,60', '-2.63'], ['Flur', 'walls', '2 × ((4 + 1,5) + 1,20) × 2,50', '33.5'], ['Giebelwand', 'walls', '6,00 × 3,00', '18'],
    ])
    expect(m.total).toBe('90.51')
  })
  it('übermisst nach VOB erst bis zur Einzelgröße', () => {
    expect(measure(pos({ rule: '2.5' }), rooms)).toMatchObject({ total: '93.87', over: 1 })
    expect(measure(pos({ rule: '0.1' }), rooms)).toMatchObject({ total: '90.51', over: 0 })
    expect(measure(pos({ rule: 'none' }), rooms)).toMatchObject({ total: '96.5', over: 2 })
    expect(measure(pos({ unit: 'MTR', take: ['perimeter'], skip: ['c'] }), rooms).total).toBe('30.39')
    expect(measure(pos({ unit: 'MTR', take: ['perimeter'], skip: ['b', 'c'], rule: '2.5' }), [{ ...rooms[0], openings: [{ id: 'x', kind: 'door', n: '1', w: '1', h: '2' }] }])).toMatchObject({ total: '18', over: 1 })
  })
  it('meldet fehlende Maße und nimmt neue Räume von selbst mit', () => {
    const m = measure(pos({ take: ['ceiling', 'floor'] }), rooms)
    expect(m).toMatchObject({ total: '52.72', missing: ['Giebelwand'] })
    expect(measure(pos({ take: ['walls'], skip: ['a'] }), [...rooms, { id: 'd', name: 'Neu', l: '1', b: '1', h: '1', openings: [] }]).total).toBe('55.5')
    expect(measure(pos({ take: [], rows: [{ id: '1', text: 'Nische', formula: '2*0,5' }, { id: '2', text: '', formula: '3*(' }] }), rooms)).toMatchObject({ total: '1', bad: 1 })
    expect(measure(pos({ unit: 'MTQ', take: [], rows: [{ id: '1', text: 'Beton', formula: '0,25*0,25*2,5' }] }), rooms).total).toBe('0.156')
  })
  it('rechnet Pauschalen wie beauftragt ab, nicht gemessene Flächen gar nicht', () => {
    const none = measure(pos({ take: [] }), rooms)
    expect(billQty(pos({ take: [], unit: 'LS', planned: '1' }), none)).toEqual({ qty: '1', how: 'planned' })
    expect(billQty(pos({ take: [], planned: '80' }), none)).toEqual({ qty: '0', how: 'none' })
    expect([deviation('80', '90.51'), deviation('80', '72'), deviation(undefined, '3')]).toEqual(['13.1', '-10', null])
  })
})
describe('Arbeitskosten nach § 35a EStG', () => {
  const home = { ...partner, isPrivate: true, vatId: undefined }
  it('nennt sie auf Rechnungen an Privatpersonen von selbst', () => {
    const d = doc({ partner: home, lines: [line({ qty: '10', unitPrice: '50' }), line({ name: 'Farbe', unit: 'LTR', qty: '5', unitPrice: '20' }), line({ name: 'Wände', unit: 'MTK', qty: '10', unitPrice: '30', labor: '80' })], docDiscountPct: '10' })
    expect(laborCost(d)).toEqual({ net: '666.00', tax: '126.54', gross: '792.54' })
    expect(laborNote(d)).toBe('Darin enthaltene Arbeitskosten: 792,54 € (netto 666,00 €, USt. 126,54 €). Diese Angabe brauchen Sie für die Steuerermäßigung nach § 35a EStG.')
    expect([showsLabor({ ...d, laborNote: false }), showsLabor(doc()), showsLabor(doc({ laborNote: true })), showsLabor({ ...d, kind: 'cancellation' }), showsLabor({ ...d, kind: 'quote' })]).toEqual([false, false, true, false, false])
    expect(laborNote(doc({ partner: home, lines: [line({ unit: 'C62' })] }))).toBeUndefined()
  })
  it('kommt mit Endpreisen und mit Kleinunternehmern zurecht', () => {
    expect(laborCost(doc({ prices: 'gross', partner: home, lines: [line({ qty: '1', gross: '119' })] }))).toEqual({ net: '100.00', tax: '19.00', gross: '119.00' })
    expect(laborNote(doc({ partner: home, lines: [line({ qty: '2', unitPrice: '50', taxCase: 'KU' })] }))).toMatch(/^Darin enthaltene Arbeitskosten: 100,00 €\. /)
  })
  it('gibt den Anteil eines Abschlags an die Schlussrechnung weiter', () => {
    const p = doc({ kind: 'partial', partner: home, lines: [line({ unit: 'LS', qty: '1', unitPrice: '1000', labor: '60' })] })
    expect(laborShare(p, '19', '1000.00')).toBe('60')
    const f = doc({ kind: 'final', partner: home, lines: [line({ qty: '30', unitPrice: '50' }), line({ unit: 'C62', qty: '-1', unitPrice: '1000', deductionOf: 'RE-1', labor: laborShare(p, '19', '1000.00') })] })
    expect(laborCost(f)!.net).toBe('900.00')
  })
})
