import { mkdirSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { TaxCase } from '../src/core/types.ts'
import { TAX } from '../src/core/tax.ts'
import { toSemantic } from '../src/einvoice/model.ts'
import { writeCii } from '../src/einvoice/cii.ts'
import { company, forCase, kindSamples, newValidator } from './helpers.ts'

const small = { ...company, smallBusiness: true, vatId: undefined, registerId: undefined }
const cases = [
  ...Object.entries(kindSamples).map(([n, d]) => [n, d, company] as const),
  ...(Object.keys(TAX) as TaxCase[]).map((t) => [`tax_${t}`, forCase(t), t === 'KU' ? small : company] as const),
]
const out = process.env.SAMPLES_DIR
if (out) mkdirSync(out, { recursive: true })
describe('zugferd: alle Belegarten und Steuerfälle', () => {
  const v = newValidator()
  it.each(cases)('%s', async (name, d, c) => {
    const xml = writeCii(toSemantic(d, c, 'RE-2027-0001', 'zugferd'))
    if (out) writeFileSync(`${out}/zugferd-${name}.xml`, xml)
    const { report, parsed } = await v.validate(new TextEncoder().encode(xml))
    expect(report.messages.filter((m) => m.severity !== 'information').map((m) => `${m.rule} ${m.text} ${m.location ?? ''}`)).toEqual([])
    expect(parsed!.lines.length).toBe(d.lines.length)
  })
})
