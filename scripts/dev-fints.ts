/** Nachgebaute Bank zum Ausprobieren des Kontoabrufs, nur auf diesem Rechner. Alle Personen und Umsätze sind erfunden.
 *  Aufruf: node scripts/dev-fints.ts <Datei für die Zugangsdaten> <IBAN> [weitere IBAN]. Der Entwicklungsserver leitet jede Bankadresse hierher.
 *  Verhalten umstellen: POST http://127.0.0.1:5200/?verfahren=app,photo,chip,sms&nachfragen=2&anmeldung=true&umsaetze=true&zustand=maintenance&neu=1&vergessen=1 */
import { createServer } from 'node:http'
import { writeFileSync } from 'node:fs'
import { addDays, localToday } from '../src/core/calc.ts'
import { CUST, LANDLORD } from '../tests/bank-samples.ts'
import { APP, CHIP, fakeBank, PHOTO, SMS, type FakeBank } from '../tests/fake-fints.ts'

const [file, ...ibans] = process.argv.slice(2), day = (n: number) => addDays(localToday(), -n), ways = { app: APP, photo: PHOTO, chip: CHIP, sms: SMS }
const tx = (n: number) => [
  { date: day(12 + n), amount: '1190.00', name: 'Muster & Söhne GmbH', iban: CUST, text: `Rechnung ${1001 + n}`, ref: `RE-${1001 + n}` },
  { date: day(9 + n), amount: '-850.00', name: 'Hausverwaltung Beispiel', iban: LANDLORD, text: 'Miete Werkstatt', ref: 'MIETE' },
  { date: day(4), amount: '-42.90', name: 'Beispiel Telefon AG', iban: LANDLORD, text: `Kundennummer ${77 + n}` },
]
const bank = await fakeBank({ blz: ibans[0]?.slice(4, 12), methods: [APP, PHOTO, CHIP, SMS], polls: 2, accounts: ibans.map((iban, n) => ({ iban, name: n ? 'Tagesgeld' : 'Geschäftskonto', holder: 'Beispielkonto', tx: tx(n) })) }, 5199)
if (file) writeFileSync(file, JSON.stringify({ url: bank.url, login: bank.login, pin: bank.pin, tan: bank.tan, product: bank.product }))
let fresh = 0
createServer((q, a) => {
  const g = new URL(q.url!, 'http://127.0.0.1').searchParams, on = (k: string) => g.get(k) === 'true'
  if (q.method === 'POST') {
    if (g.has('verfahren')) bank.methods = g.get('verfahren')!.split(',').map((k) => ways[k as keyof typeof ways]).filter(Boolean)
    if (g.has('nachfragen')) bank.polls = g.get('nachfragen') === 'nie' ? Infinity : Number(g.get('nachfragen'))
    if (g.has('anmeldung')) bank.sca.login = on('anmeldung')
    if (g.has('umsaetze')) bank.sca.statements = on('umsaetze')
    if (g.has('zustand')) bank.mode = g.get('zustand') as FakeBank['mode']
    if (g.has('vergessen')) bank.forgetSystem = true
    if (g.has('neu')) bank.accounts[0].tx.push({ date: day(0), amount: `${100 + ++fresh}.00`, name: 'Neukunde Beispiel', iban: CUST, text: `Anzahlung ${fresh}`, ref: `AZ-${fresh}` })
  }
  a.setHeader('content-type', 'application/json').end(JSON.stringify({ mode: bank.mode, methods: bank.methods.map((m) => m.name), polls: bank.polls, sca: bank.sca, wrong: bank.wrong, locked: bank.locked, requests: bank.requests, open: bank.open }))
}).listen(5200, '127.0.0.1', () => console.log(`Bank bereit: ${bank.url}`))
