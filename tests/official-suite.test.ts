import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { newValidator } from './helpers.ts'

// Offizielle KoSIT-Testsuite: alle Dateien sind gültig, unser Prüfer darf keine Fehler melden.
const root = 'tests/fixtures/xrechnung-testsuite'
const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.xml'))
describe('KoSIT-Testsuite', () => {
  const v = newValidator()
  it('ist vollständig vorhanden', () => expect(files.length).toBe(86))
  it.each(files)('%s', async (f) => {
    const { report, parsed } = await v.validate(readFileSync(join(root, f)), f)
    expect(report.messages.filter((m) => m.layer !== 'content' && (m.severity === 'fatal' || m.severity === 'error'))).toEqual([])
    expect(report.isEInvoice).toBe(true); expect(parsed!.number).toBeTruthy(); expect(parsed!.lines.length).toBeGreaterThan(0)
  })
})
