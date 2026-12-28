/** Beispielfirma der Demo. Läuft beim Bauen in Node: node seed.mjs <Ordner> <Projektordner> */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fill } from '../../scripts/demo-data.ts'
import { addDays, dec, localToday, m2 } from '../core/calc.ts'
import type { CategoryId } from '../core/categories.ts'
import type { DocLine } from '../core/types.ts'
import { MODULES } from '../core/modules.ts'
import { periodOf } from '../core/vat.ts'
import { App } from '../service/app.ts'
import { acceptBank, assignBank, bankState, importBank } from '../service/bank.ts'
import { cashMove, cashPay, cashStart } from '../service/cashbook.ts'
import { saveEntry } from '../service/entries.ts'
import { mailSettings, saveMailSettings } from '../service/mailer.ts'
import { getMeasure, newMeasure, saveMeasure } from '../service/measures.ts'
import { bookStock } from '../service/stock.ts'
import { saveTime } from '../service/times.ts'
import { fileVat, saveVatRule, vatPage } from '../service/vat.ts'
import { checkNow } from '../service/watch.ts'
import { Validator } from '../validation/validator.ts'

const [, , dir, root] = process.argv
mkdirSync(join(dir, 'Beispiele'), { recursive: true })
const v = new Validator(join(root, 'resources/rules')), b64 = (s: string) => Buffer.from(s).toString('base64')
const app = new App({ dataDir: dir, fontsDir: join(root, 'resources/fonts'), validate: (b, n) => v.validate(b, n), secrets: { encrypt: async (s) => `demo:${b64(s)}`, decrypt: async (s) => Buffer.from(s.slice(5), 'base64').toString() } })
const today = localToday(), ago = (n: number) => addDays(today, -n), save = (name: string, bytes: Uint8Array) => { writeFileSync(join(dir, 'Beispiele', name), bytes) }

// Ein Einzelunternehmer, damit auch die Einnahmen-Überschuss-Rechnung passt.
const sample = await fill(app, { name: 'Elektrotechnik Yıldız', legalForm: 'Einzelunternehmen', registerCourt: undefined, managers: undefined, registerId: undefined, taxNumber: '314/5100/0001' })
save('E-Rechnung.xml', sample.bytes)
const contacts = app.listContacts(), of = (n: string) => contacts.find((c) => c.name.startsWith(n))!

// ---- Artikel mit Bestand, Warengruppe und Barcode ----
const goods: Record<string, { gtin: string; group: string; minStock: string; qty: string; cost: string }> = {
  'M-210': { gtin: '4006381333931', group: 'Verteiler', minStock: '4', qty: '3', cost: '184.00' }, 'M-305': { gtin: '4012345678901', group: 'Leuchten', minStock: '20', qty: '64', cost: '41.20' },
  'M-410': { gtin: '4005900000019', group: 'Wallbox', minStock: '2', qty: '5', cost: '512.00' }, 'M-500': { gtin: '4000417025005', group: 'Photovoltaik', minStock: '10', qty: '36', cost: '74.50' },
}
for (const p of app.listProducts()) {
  const g = goods[p.articleNo ?? '']
  if (g) { app.saveProduct({ ...p, gtin: g.gtin, group: g.group, minStock: g.minStock, stock: true, cost: g.cost }); bookStock(app, { kind: 'in', date: ago(1), note: 'Anfangsbestand', items: [{ productId: p.id, qty: g.qty, cost: g.cost }] }) }
  else app.saveProduct({ ...p, group: 'Leistung' })
}
for (const [name, price, articleNo, gtin, group] of [['Rauchmelder, 10-Jahres-Batterie', '22.90', 'M-120', '4260155260016', 'Sicherheit'], ['Steckdose, reinweiß', '6.40', 'M-101', '4010337011019', 'Schalter'], ['Lichtschalter, reinweiß', '7.20', 'M-102', '4010337022022', 'Schalter']] as const) {
  const id = app.saveProduct({ name, unit: 'C62', price, articleNo, gtin, group, taxCase: 'S19', stock: true, minStock: '10' } as Parameters<App['saveProduct']>[0])
  bookStock(app, { kind: 'in', date: ago(1), note: 'Anfangsbestand', items: [{ productId: typeof id === 'number' ? id : (id as { id: number }).id, qty: '40', cost: m2(dec(price).times('0.55')) }] })
}

// ---- Ausgaben eines Jahres ----
const tax = (gross: string, rate: '19' | '7') => [{ rate, tax: m2(dec(gross).minus(dec(gross).div(rate === '19' ? '1.19' : '1.07'))) }]
const spend = (supplier: string, category: CategoryId, gross: string, day: number, rate?: '19' | '7', o: object = {}) => saveEntry(app, { supplier, category, gross, date: ago(day), taxes: rate ? tax(gross, rate) : [], paidDate: ago(Math.max(0, day - 1)), ...o })
for (let m = 1; m <= 11; m++) {
  const d = m * 30
  spend('Immobilien Brandt', 'rent', '890.00', d); spend('Telekom Deutschland GmbH', 'telecom', '59.95', d - 3, '19'); spend('Tankstelle Ostwall', 'car', (84 + ((m * 17) % 41)).toFixed(2), d - 11, '19')
  if (m % 3 === 1) spend('Elektrogroßhandel Nord GmbH', 'goods', (740 + m * 61.3).toFixed(2), d - 7, '19', { number: `EGN-87${m}40` })
}
spend('Werkzeug Kramer KG', 'gwg', '379.00', 142, '19', { number: 'WK-20418' }); spend('Autohaus Rhein-Ruhr GmbH', 'asset', '24990.00', 205, '19', { number: 'A-3391', years: 6 })
spend('Steuerberatung Vogt', 'advice', '535.50', 96, '19', { number: '2026/184' }); spend('IHK Dortmund', 'fees', '180.00', 118)

// ---- Kontoauszug: Das meiste ist zugeordnet, ein paar Umsätze warten auf einen Klick ----
type Tx = { day: number; amount: string; name: string; iban?: string; text: string }
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const camt = (list: Tx[], balance: string): Uint8Array => new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><GrpHdr><MsgId>DEMO</MsgId></GrpHdr><Stmt><Id>1</Id><Acct><Id><IBAN>${app.company().iban}</IBAN></Id></Acct><Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">${balance}</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>${today}</Dt></Dt></Bal>
${list.map((t) => { const out = t.amount.startsWith('-'), far = out ? 'Cdtr' : 'Dbtr'; return `<Ntry><Amt Ccy="EUR">${t.amount.replace('-', '')}</Amt><CdtDbtInd>${out ? 'DBIT' : 'CRDT'}</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>${ago(t.day)}</Dt></BookgDt><ValDt><Dt>${ago(t.day)}</Dt></ValDt><NtryDtls><TxDtls><Refs><EndToEndId>NOTPROVIDED</EndToEndId></Refs><RltdPties><${far}><Nm>${esc(t.name)}</Nm></${far}>${t.iban ? `<${far}Acct><Id><IBAN>${t.iban}</IBAN></Id></${far}Acct>` : ''}</RltdPties><RmtInf><Ustrd>${esc(t.text)}</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>` }).join('\n')}
</Stmt></BkToCstmrStmt></Document>`)
const docs = app.listDocs(), open = (kind: string, partner: string) => docs.find((d) => d.kind === kind && d.partner.startsWith(partner) && Number(d.open) > 0)!
const final = open('final', 'Hansen'), town = open('invoice', 'Stadt'), late = docs.filter((d) => d.partner.startsWith('Café') && d.payStatus === 'overdue').at(-1)!
await importBank(app, [{ name: 'Kontoauszug.xml', bytes: camt([
  { day: 12, amount: '-890.00', name: 'Immobilien Brandt', iban: 'DE12500105170648489890', text: 'Miete Werkstatt' },
  { day: 10, amount: '-59.95', name: 'Telekom Deutschland GmbH', text: 'Festnetz Vertragskonto 4711' },
  { day: 7, amount: '-68.30', name: 'Tankstelle Ostwall', text: 'Kartenzahlung' },
  { day: 6, amount: '-412.00', name: 'Finanzamt Dortmund-Ost', text: 'Umsatzsteuer' },
  { day: 2, amount: final.open, name: 'Hansen Wohnbau GmbH', iban: 'DE75512108001245126199', text: `Rechnung ${final.number}` },
  { day: 1, amount: late.open, name: 'Cafe Morgenrot', text: `RE ${late.number} danke` },
  { day: 1, amount: town.open, name: 'Stadt Musterhausen Stadtkasse', text: `${town.number} Bestellung B-2026-0815` },
  { day: 1, amount: '-23.80', name: 'Schreibwaren Lang', text: 'Druckerpapier' },
], '18442.17') }])
const rows = bankState(app).rows, row = (n: string) => rows.find((r) => r.name.startsWith(n))!
assignBank(app, row('Immobilien').id, [], { category: 'rent', taxRate: '0' }); assignBank(app, row('Telekom').id, [], { category: 'telecom', taxRate: '19' }); assignBank(app, row('Tankstelle').id, [], { category: 'car', taxRate: '19' }); assignBank(app, row('Finanzamt').id, [], { category: 'vat_paid', taxRate: '0' })
acceptBank(app, [row('Hansen').id])
save('Kontoauszug.xml', camt([{ day: 0, amount: '-118.90', name: 'Elektrogroßhandel Nord GmbH', text: 'EGN-88300' }, { day: 0, amount: '-59.95', name: 'Telekom Deutschland GmbH', text: 'Festnetz Vertragskonto 4711' }, { day: 0, amount: open('invoice', 'Hansen').open, name: 'Hansen Wohnbau GmbH', iban: 'DE75512108001245126199', text: `Rechnung ${open('invoice', 'Hansen').number}` }], '23464.33'))

// ---- Zeiten ----
const cafe = of('Café'), family = of('Familie'), time = (o: Partial<Parameters<typeof saveTime>[1]>) => saveTime(app, { contactId: cafe.id, activity: 'Montage', rate: '68', minutes: 60, ...o })
time({ date: ago(6), minutes: 130, project: 'Neue Theke', note: 'Bestandsaufnahme und Planung' }); time({ date: ago(3), minutes: 375, project: 'Neue Theke', note: 'Leitungen gezogen', person: 'M. Kaya' })
time({ date: ago(2), minutes: 450, start: '07:30', end: '15:30', pause: 30, project: 'Neue Theke', note: 'Verteiler gesetzt' }); time({ date: ago(2), minutes: 40, activity: 'Anfahrt', rate: '45', project: 'Neue Theke' })
time({ contactId: family.id, date: ago(1), minutes: 95, activity: 'Fehlersuche', rate: '72', start: '14:00', end: '15:35' }); time({ contactId: null, customer: '', date: ago(1), minutes: 60, activity: 'Büro', billable: false })

// ---- Aufmaß zu einem Auftrag ----
const { id: _i, note: _n, eformat: _e, ...partner } = family, line = (o: Partial<DocLine>): DocLine => ({ id: String(Math.random()).slice(2, 10), name: '', qty: '1', unit: 'LS', unitPrice: '0', taxCase: 'S19', ...o })
const order = await app.finalize(app.saveDraft({ ...app.newDraft('order'), contactId: family.id, partner, projectRef: 'Wohnung 2. OG links', lines: [
  line({ name: 'Wände und Decken streichen', description: 'Dispersionsfarbe, zwei Anstriche', qty: '105', unit: 'MTK', unitPrice: '8.90', labor: '75' }), line({ name: 'Kabelkanal montieren', qty: '18', unit: 'MTR', unitPrice: '12.50' }), line({ name: 'An- und Abfahrt', unitPrice: '45.00' })] }))
const measure = newMeasure(app, order)
saveMeasure(app, measure, { ...getMeasure(app, measure).data, date: ago(2), rooms: [
  { id: 'r1', name: 'Wohnzimmer', l: '5,20', b: '4,10', h: '2,50', openings: [{ id: 'o1', kind: 'window', n: '2', w: '1,20', h: '1,35' }, { id: 'o2', kind: 'door', n: '1', w: '0,885', h: '2,01' }] },
  { id: 'r2', name: 'Flur', l: '3,1+1,2', b: '1,30', h: '2,50', openings: [] }] })

// ---- Kassenbuch und Umsatzsteuer ----
app.savePrefs({ modules: MODULES.filter((m) => m !== 'till') })
const cafeBill = docs.filter((d) => d.partner.startsWith('Hansen') && d.payStatus === 'overdue').at(-1)!
cashStart(app, '150.00', ago(20)); cashMove(app, { kind: 'expense', date: ago(16), amount: '18.90', text: 'Baumarkt Süd, Dübel und Schrauben', receipt: 'B-3391', category: 'goods', rate: '19' }); cashPay(app, { docId: cafeBill.id, amount: '200.00', date: ago(8), receipt: 'Q-0014' })
cashMove(app, { kind: 'expense', date: ago(5), amount: '9.50', text: 'Deutsche Post, Porto', receipt: '4471', category: 'office', rate: '0' }); cashMove(app, { kind: 'bank_out', date: ago(2), amount: '150.00' })
saveVatRule(app, { year: Number(ago(330).slice(0, 4)), rule: { period: 'quarter', basis: 'soll', extended: false }, since: periodOf(ago(330), 'quarter'), land: 'NW' })
// Gemeldet ist alles bis auf den letzten abgelaufenen Zeitraum.
for (const p of vatPage(app).periods.filter((x) => x.state === 'late' || x.state === 'open').slice(0, -1)) fileVat(app, p.period)

// ---- Einstellungen, damit E-Mail und DATEV ohne Eintippen gehen. Gesendet wird in der Demo nichts. ----
const mail = mailSettings(app)
await saveMailSettings(app, { ...mail, fromName: 'Elektrotechnik Yıldız', fromAddress: 'rechnung@example.com', smtp: { ...mail.smtp, host: 'mail.example.com', user: 'rechnung@example.com' } })
app.savePrefs({ theme: 'system', datev: { ...app.prefs().datev, consultant: '1234567', client: '10001' } })
const check = await checkNow(app)
if (!check.ok) throw new Error(`Beispieldaten: ${check.problems.join(', ')}`)
app.db.raw.prepare('VACUUM INTO ?').run(join(dir, 'paket.db'))
console.log(`Beispieldaten: ${app.listDocs().length} Belege, ${check.entries} Protokollzeilen, geprüft`)
process.exit(0)
