import { expect, test } from 'vitest'
import { isIban } from '../src/core/ids.ts'
import { toSemantic } from '../src/einvoice/model.ts'
import { writeUbl } from '../src/einvoice/ubl.ts'
import { company, doc, newValidator } from './helpers.ts'

// Unabhängige Vergleichsrechnung mit beliebig großen Ganzzahlen
const digits = (s: string) => [...s].map((c) => (/\d/.test(c) ? c : String(c.charCodeAt(0) - 55))).join('')
const good = (iban: string) => BigInt(digits(iban.slice(4) + iban.slice(0, 4))) % 97n === 1n
const make = (country: string, bban: string) => `${country}${String(98n - (BigInt(digits(`${bban}${country}00`)) % 97n)).padStart(2, '0')}${bban}`
let seed = 7
const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n }
const num = (n: number) => Array.from({ length: n }, () => rnd(10)).join('')

test('die amtliche IBAN-Regel stimmt mit der exakten Rechnung überein', async () => {
  const list = Array.from({ length: 400 }, (_, i) => {
    const iban = [() => make('DE', num(18)), () => make('GB', `NWBK${num(14)}`), () => make('MT', `MALT${num(5)}${num(18)}`), () => make('BE', num(12))][i % 4]()
    if (rnd(2)) return iban
    const at = 4 + rnd(iban.length - 4), c = iban[at]
    return iban.slice(0, at) + (/\d/.test(c) ? String((Number(c) + 1 + rnd(8)) % 10) : c === 'Z' ? 'A' : 'Z') + iban.slice(at + 1)
  })
  expect(list.filter(good).length).toBeGreaterThan(120)
  expect(list.filter((x) => !good(x)).length).toBeGreaterThan(120)
  const xml = writeUbl(toSemantic(doc(), company, 'RE-1', 'xrechnung')), block = /<cac:PaymentMeans>[\s\S]*?<\/cac:PaymentMeans>/.exec(xml)![0]
  const all = list.map((iban) => block.replace(/(<cac:PayeeFinancialAccount>\s*<cbc:ID>)[^<]+/, `$1${iban}`)).join('')
  const { report } = await newValidator().validate(new TextEncoder().encode(xml.replace(block, all)))
  expect(report.formatOk).toBe(true)
  const flagged = new Set(report.messages.filter((m) => m.rule === 'BR-DE-19').map((m) => Number(/PaymentMeans\[(\d+)\]/.exec(m.location ?? '')![1]) - 1))
  expect([...flagged].sort((a, b) => a - b)).toEqual(list.flatMap((x, i) => (good(x) ? [] : [i])))
})

test('die eigene IBAN-Prüfung rechnet ebenso exakt', () => {
  for (let i = 0; i < 500; i++) { const x = make('DE', num(18)); expect(isIban(x)).toBe(true); expect(isIban(x.slice(0, -1) + ((Number(x.at(-1)) + 1) % 10))).toBe(false) }
})
