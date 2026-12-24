/** Legt einen Datenordner mit erfundenen Beispieldaten an: node scripts/demo.ts <Ordner>. Nur für Entwicklung und Bildschirmfotos. */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { addDays, localToday } from '../src/core/calc.ts'
import type { Company, DocData, DocKind, DocLine, TaxCase } from '../src/core/types.ts'
import { writeCii } from '../src/einvoice/cii.ts'
import { toSemantic } from '../src/einvoice/model.ts'
import { writeUbl } from '../src/einvoice/ubl.ts'
import { App } from '../src/service/app.ts'
import { createDunning } from '../src/service/dunning.ts'
import { importFiles } from '../src/service/incoming.ts'
import { saveRecurring } from '../src/service/recurring.ts'
import { Validator } from '../src/validation/validator.ts'

const root = resolve(import.meta.dirname, '..'), dir = resolve(process.argv[2] ?? join(root, '.dev-data'))
if (existsSync(join(dir, 'neu-rechnung.db'))) { console.error(`${dir} enthält schon Daten.`); process.exit(1) }
mkdirSync(join(dir, 'pick'), { recursive: true })
const v = new Validator(join(root, 'resources/rules'), join(root, 'build/sef'))
const app = new App({ dataDir: dir, fontsDir: join(root, 'resources/fonts'), validate: (b, n) => v.validate(b, n), secrets: { encrypt: async (s) => `dev:${Buffer.from(s).toString('base64')}`, decrypt: async (s) => Buffer.from(s.slice(4), 'base64').toString() } })
const today = localToday(), ago = (n: number) => addDays(today, -n)

const company: Company = { name: 'Yıldız Elektrotechnik GmbH', legalForm: 'GmbH', street: 'Werkstraße 12', zip: '44135', city: 'Dortmund', country: 'DE', vatId: 'DE123456788', taxNumber: '314/5812/0375', contactName: 'Deniz Yıldız', phone: '+49 231 555010', email: 'rechnung@example.com', registerCourt: 'Amtsgericht Dortmund', registerId: 'HRB 00000', managers: 'Deniz Yıldız', bankName: 'Musterbank', iban: 'DE89370400440532013000', smallBusiness: false, turnoverAbove800k: true }
app.saveCompany(company)
app.savePrefs({ uiLanguage: 'de', defaultTemplate: 'modern' })

const contact = (name: string, street: string, zip: string, city: string, email: string, more = {}) => (app.saveContact({ name, street, zip, city, country: 'DE', email, ...more }))
const bau = contact('Hansen Wohnbau GmbH', 'Hafenallee 3', '20457', 'Hamburg', 'buchhaltung@hansen.example', { contactName: 'Mara Hansen', vatId: 'DE136695976' })
const praxis = contact('Praxis Dr. Lindner', 'Lindenweg 8', '44137', 'Dortmund', 'praxis@lindner.example')
const stadt = contact('Stadt Musterhausen, Hochbauamt', 'Rathausplatz 1', '59423', 'Unna', 'erechnung@musterhausen.example', { leitwegId: '04011000-1234512345-06', eformat: 'xrechnung-ubl' })
const cafe = contact('Café Morgenrot', 'Ostwall 21', '44135', 'Dortmund', 'hallo@morgenrot.example')
const privat = contact('Familie Aydın', 'Gartenstraße 40', '44227', 'Dortmund', 'aydin@example.net', { isPrivate: true })
const sub = contact('Trockenbau Keller', 'Industrieweg 5', '45141', 'Essen', 'keller@example.org', { vatId: 'DE129273398', taxNumber: '111/5555/0001', iban: 'DE02120300000000202051' })
const products: [string, string, string, string, TaxCase, string?][] = [['Elektriker, Arbeitsstunde', 'HUR', '68.00', 'E-100', 'S19', 'Montage und Anschluss vor Ort'], ['Anfahrt Stadtgebiet', 'LS', '35.00', 'E-110', 'S19'], ['Unterverteilung, 3-reihig', 'C62', '289.00', 'M-210', 'S19', 'inklusive Montagematerial'], ['LED-Panel 60 × 60 cm', 'C62', '74.90', 'M-305', 'S19'], ['Wallbox 11 kW', 'C62', '749.00', 'M-410', 'S19', 'mit Zuleitung bis 10 m'], ['Photovoltaik-Modul 430 W', 'C62', '119.00', 'M-500', 'Z0']]
const pid = products.map(([name, unit, price, articleNo, taxCase, description]) => app.saveProduct({ name, unit, price, articleNo, taxCase, description }))
let n = 0
const line = (i: number, qty: string, o: Partial<DocLine> = {}): DocLine => { const p = pid[i]; return { id: String(++n), name: p.name, description: p.description, articleNo: p.articleNo, qty, unit: p.unit, unitPrice: p.price, taxCase: p.taxCase, ...o } }

const make = async (kind: DocKind, c: { id: number }, date: string, lines: DocLine[], o: Partial<DocData> = {}): Promise<number> => {
  const d = app.newDraft(kind), { id: _i, note: _n, eformat, ...partner } = app.listContacts().find((x) => x.id === c.id)!
  const data: DocData = { ...d, date, serviceDate: date, dueDate: kind === 'quote' ? undefined : addDays(date, 14), contactId: c.id, partner, buyerReference: partner.leitwegId, lines, eformat: eformat ?? d.eformat, ...o }
  return finish(app.saveDraft(data))
}
const finish = async (id: number, change: Partial<DocData> = {}): Promise<number> => {
  app.saveDraft({ ...app.getDoc(id).data, ...change }, id)
  try { await app.finalize(id) } catch (e) { console.error(app.getDoc(id).kind, JSON.stringify((e as { detail?: unknown }).detail)?.slice(0, 600)); throw e }
  return id
}
const pay = (docId: number, date: string, amount = app.getDoc(docId).gross) => app.addPayment({ docId, date, amount, type: 'payment' })

// Ein Jahr Umsatz, die meisten Rechnungen bezahlt
const who = [bau, praxis, cafe, bau, stadt, cafe, praxis, bau, stadt, privat, bau]
for (const [i, c] of who.entries()) {
  const date = ago(340 - i * 27)
  pay(await make('invoice', c, date, [line(0, String(6 + ((i * 7) % 19))), line(1, '1'), line([2, 3, 4][i % 3], String(1 + (i % 4)))], c === privat ? { eformat: 'pdf', retentionNotice: true } : {}), addDays(date, 9 + (i % 5)))
}
const late1 = await make('invoice', cafe, ago(62), [line(3, '12'), line(0, '6.5'), line(1, '1')])
const late2 = await make('invoice', bau, ago(33), [line(4, '3'), line(0, '14')])
pay(late2, ago(12), '1000.00')
await createDunning(app, { docIds: [late1], level: 1, date: ago(30), newDue: ago(20), withInterest: false, fee: '0' })

// Bauprojekt: Angebot, zwei Abschläge, Schlussrechnung
const quote = await make('quote', bau, ago(50), [line(2, '4'), line(0, '80'), line(3, '60')], { validUntil: ago(20), projectRef: 'Neubau Hafenallee 7' })
const project = { construction: true, projectRef: 'Neubau Hafenallee 7' }
const lump = (name: string, price: string): DocLine => ({ id: String(++n), name, qty: '1', unit: 'LS', unitPrice: price, taxCase: 'S19' })
const p1 = await finish(app.createFollowUp(quote, 'partial'), { ...project, date: ago(40), serviceDate: ago(40), dueDate: ago(26), lines: [lump('1. Abschlag, Rohinstallation', '4000.00')] })
pay(p1, ago(28))
const p2 = await finish(app.createFollowUp(quote, 'partial'), { ...project, date: ago(22), serviceDate: ago(22), dueDate: ago(8), lines: [lump('2. Abschlag, Verteilungen', '3500.00')] })
pay(p2, ago(9))
await finish(app.createFollowUp(quote, 'final', [p1, p2]), { ...project, date: ago(5), serviceDate: ago(6), dueDate: addDays(today, 9) })

// Storno, Korrektur, Erstattung, Gutschrift nach § 14 Abs. 2 UStG
const wrong = await make('invoice', praxis, ago(18), [line(4, '1'), line(0, '5')])
await finish(app.createFollowUp(wrong, 'cancellation'))
const fix = await make('invoice', cafe, ago(16), [line(3, '8'), line(0, '4')])
await finish(app.createFollowUp(fix, 'correction'), { lines: [line(3, '6'), line(0, '4')], reason: 'Es wurden nur 6 statt 8 Panels geliefert.' })
const back = await make('invoice', bau, ago(15), [line(2, '3')])
await finish(app.createFollowUp(back, 'credit_note'), { lines: [line(2, '1')], reason: 'Rückgabe einer Unterverteilung' })
await make('self_billing', sub, ago(11), [lump('Trockenbauarbeiten, Baustelle Hafenallee', '2350.00')])
await make('invoice', bau, ago(3), [lump('Elektroarbeiten am Rohbau', '5200.00')].map((l) => ({ ...l, taxCase: 'RC13B' as const })), { construction: true })
await make('invoice', stadt, ago(2), [line(3, '40'), line(0, '22')], { orderRef: 'B-2026-0815' })
await make('quote', privat, ago(4), [line(4, '1'), line(5, '18'), line(0, '16')], { validUntil: addDays(today, 26) })
app.saveDraft({ ...app.newDraft('invoice'), contactId: cafe.id, partner: app.getDoc(late1).data.partner, lines: [line(0, '3'), line(1, '1')] })

const base = app.getDoc(late1).data
saveRecurring(app, { name: 'Wartungsvertrag Praxis Dr. Lindner', interval: 'monthly', next_date: addDays(today, 8), end_date: null, active: 1, data: { ...base, kind: 'recurring_invoice', partner: app.getDoc(wrong).data.partner, contactId: praxis.id, lines: [lump('Wartung Elektroanlage {MONAT} {JAHR}', '89.00')] } })
saveRecurring(app, { name: 'E-Check Café Morgenrot', interval: 'yearly', next_date: addDays(today, 71), end_date: null, active: 1, data: { ...base, lines: [lump('Jährliche Prüfung nach DGUV V3', '240.00')] } })

// Eingang: eine gute Rechnung, eine in UBL, eine mit falscher Summe
const supplier: Company = { ...company, name: 'Elektrogroßhandel Nord GmbH', street: 'Speicherweg 9', zip: '28195', city: 'Bremen', vatId: 'DE129273398', email: 'faktura@egn.example', phone: '+49 421 555020', contactName: 'Tom Behrens' }
const incoming = (number: string, qty: string, days: number): DocData => ({ ...base, kind: 'invoice', date: ago(days), serviceDate: ago(days), dueDate: addDays(today, 14 - days), partner: { ...company }, buyerReference: 'Einkauf', lines: [line(3, qty, { unitPrice: '41.20' })], orderRef: number })
const enc = (s: string) => new TextEncoder().encode(s), xml = (no: string, qty: string, days: number, ubl = false) => (ubl ? writeUbl : writeCii)(toSemantic(incoming(no, qty, days), supplier, no, 'xrechnung'))
const files = [{ name: 'EGN-88121.xml', bytes: enc(xml('EGN-88121', '60', 9)) }, { name: 'EGN-88190.xml', bytes: enc(xml('EGN-88190', '25', 3, true)) }, { name: 'EGN-88204.xml', bytes: enc(xml('EGN-88204', '10', 1).replace(/<ram:GrandTotalAmount>[^<]+/, '<ram:GrandTotalAmount>999.00')) }]
await importFiles(app, files)
writeFileSync(join(dir, 'pick', 'EGN-88300.xml'), xml('EGN-88300', '15', 0))
console.log(`${dir}: ${app.listDocs().length} Belege, ${app.listContacts().length} Kontakte`)
process.exit(0)
