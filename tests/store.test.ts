import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
// @ts-expect-error reines JavaScript ohne Typen
import { identity, manifest, storeVersion, TEST, wanted } from '../scripts/store.mjs'

const template = readFileSync('packaging/store/AppxManifest.xml', 'utf8'), { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
test('Die Nummer im Store beginnt nie mit 0, endet mit 0 und steigt mit jeder Version', () => {
  const list = ['0.3.0', '0.3.1', '0.4.0', '0.10.0', '1.0.0', '1.0.1', '2.0.0'].map((v) => storeVersion(v) as string); expect(list.slice(0, 1)).toEqual(['1.3.0.0']); expect(storeVersion(version)).toMatch(/^[1-9]\d*\.\d+\.\d+\.0$/)
  expect([...list].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))).toEqual(list); expect(new Set(list).size).toBe(list.length); expect(() => storeVersion('0.4.0-beta.1')).toThrow()
})
test('Ohne alle drei Angaben aus dem Partner Center entsteht nur ein Testpaket', () => {
  expect(identity({ name: 'a', publisher: 'CN=b', publisherName: null })).toEqual({ ...TEST, test: true }); expect(identity({ name: 'a', publisher: 'CN=b', publisherName: 'c' })).toEqual({ name: 'a', publisher: 'CN=b', publisherName: 'c', test: false })
  const x = JSON.parse(readFileSync('packaging/store/identity.json', 'utf8')) as Record<string, string | null>; expect(Object.keys(x)).toEqual(['name', 'publisher', 'publisherName']); if (x.publisher) expect(x.publisher).toMatch(/^CN=/)
})
test('Das Paket verlangt nur das eine Recht, das jedes klassische Programm braucht', () => {
  const xml = manifest(template, { ...TEST, publisherName: 'A & "B" <C>' }, version) as string
  expect(xml).not.toContain('{{'); expect(xml).toContain('<PublisherDisplayName>A &amp; &quot;B&quot; &lt;C&gt;</PublisherDisplayName>'); expect(xml).toContain(`Version="${storeVersion(version)}"`)
  expect(xml.match(/<\w*:?(Device)?Capability [^>]+>/g)).toEqual(['<rescap:Capability Name="runFullTrust" />']); expect(xml).not.toMatch(/Virtualization/)
  expect([...xml.matchAll(/Resource Language="([^"]+)"/g)].map((m) => m[1])).toEqual(['de-DE', 'en-US', 'tr-TR'])
})
test('Jedes Bild aus dem Manifest liegt in allen Auflösungen bereit und hat die richtige Größe', () => {
  const files = readdirSync('packaging/store/assets'), names = [...template.matchAll(/assets\\(\w+)\.png/g)].map((m) => m[1]); expect(new Set(names).size).toBe(6)
  const size = (f: string) => { const b = readFileSync(`packaging/store/assets/${f}`); return [b.readUInt32BE(16), b.readUInt32BE(20)] }
  for (const n of new Set(names)) for (const s of [100, 125, 150, 200, 400]) { const [w, h] = n === 'StoreLogo' ? [50, 50] : /(\d+)x(\d+)/.exec(n)!.slice(1).map(Number); expect(size(`${n}.scale-${s}.png`)).toEqual([w, h].map((x) => Math.round((x * s) / 100 + 1e-6))) }
  for (const f of files.filter((x) => x.includes('targetsize'))) { const n = Number(/targetsize-(\d+)/.exec(f)![1]); expect(size(f)).toEqual([n, n]) }
})
test('Die Angaben für das Update bei GitHub kommen nicht mit in das Paket', () => {
  for (const x of ['resources\\app-update.yml', 'resources/app-update.yml', 'resources\\default_app.asar', 'Uninstall Neu-Rechnung.exe']) expect(wanted(x)).toBe(false)
  for (const x of ['Neu-Rechnung.exe', 'resources\\app.asar', 'resources\\rules\\a.xsl', 'locales\\de.pak', 'resources.pak']) expect(wanted(x)).toBe(true)
  expect(existsSync('src/main/folder.ts')).toBe(true)
})
