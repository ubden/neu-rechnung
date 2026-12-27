import { createHash } from 'node:crypto'
import { describe, expect, test } from 'vitest'
// @ts-expect-error Das Skript läuft ohne Übersetzung und bringt keine Typen mit.
import { refresh } from '../scripts/signed.mjs'

const name = 'Neu-Rechnung-Setup-1.2.3.exe', yml = `version: 1.2.3
files:
  - url: ${name}
    sha512: AAAA==
    size: 100
path: ${name}
sha512: AAAA==
releaseDate: '2026-12-27T10:00:00.000Z'
`
describe('Update-Datei nach dem Signieren', () => {
  test('Prüfsumme und Größe passen danach zur signierten Datei, alles andere bleibt', () => {
    const bytes = Buffer.from('signiertes Setup'), sum = createHash('sha512').update(bytes).digest('base64')
    expect(refresh(yml, name, bytes)).toBe(yml.replaceAll('AAAA==', sum).replace('size: 100', `size: ${bytes.length}`))
  })
  test('eine Update-Datei für eine andere Version wird nicht überschrieben', () => {
    expect(() => refresh(yml, 'Neu-Rechnung-Setup-1.2.4.exe', Buffer.from('x'))).toThrow('passt nicht')
  })
})
