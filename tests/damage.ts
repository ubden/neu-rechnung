import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/** Beschädigt die gültigen Rechnungen der KoSIT-Testsuite, jedes Mal auf dieselbe Weise: Felder fehlen, stehen doppelt da oder haben falsche Werte. */
const root = 'tests/fixtures/xrechnung-testsuite', ROUNDS = 3
const VALUES = ['', '0', '0.00', '-1', '1.005', '99999999999.99', '0.1', 'abc', 'DE', 'XX', '20301301', '2024-02-30', 'S', 'E', 'AE', '19', '7.00', ' ', 'EUR', 'urn:x', 'DE02120300000000202051', 'DE021203000000002020519', 'Ä€', 'C62']
const damage = (xml: string, start: number): string => {
  let seed = start, x = xml
  const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n }
  for (let k = 1 + rnd(3); k > 0; k--) {
    const kind = rnd(6), leaf = [...x.matchAll(/<([\w-]+:[\w-]+)([^<>]*)>([^<]*)<\/\1>/g)], m = leaf[rnd(leaf.length)]
    const put = (l: RegExpMatchArray, s: string) => { x = x.slice(0, l.index) + s + x.slice(l.index! + l[0].length) }, tag = (l: RegExpMatchArray, s: string) => `<${l[1]}${l[2]}>${s}</${l[1]}>`
    if (kind === 0) put(m, '')
    else if (kind === 1) put(m, m[0] + m[0])
    else if (kind === 2) put(m, tag(m, VALUES[rnd(VALUES.length)]))
    else if (kind === 3) { const a = leaf.filter((l) => /^-?\d+(\.\d+)?$/.test(l[3])), l = a[rnd(a.length)]; put(l, tag(l, (Number(l[3]) + (rnd(2) ? 0.01 : -0.01) * (1 + rnd(5))).toFixed(2 + rnd(3)))) }
    else if (kind === 4) { const a = [...x.matchAll(/ (\w+ID|currencyID|unitCode|schemeID|format|name|listID)="([^"]*)"/g)], l = a[rnd(a.length)]; put(l, rnd(2) ? '' : ` ${l[1]}="${VALUES[1 + rnd(VALUES.length - 1)]}"`) }
    else put(m, tag(m, leaf[rnd(leaf.length)][3]))
  }
  return x
}
export const damaged = (): { name: string; syntax: 'CII' | 'UBL'; xml: string }[] => readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.xml')).map((f) => f.replaceAll('\\', '/')).sort().flatMap((f, i) => {
  const xml = readFileSync(join(root, f), 'utf8').replace(/^\uFEFF/, '').replaceAll('\r\n', '\n')
  return Array.from({ length: ROUNDS }, (_, n) => ({ name: `${f}#${n}`, syntax: /CrossIndustryInvoice/.test(xml.slice(0, 3000)) ? 'CII' as const : 'UBL' as const, xml: damage(xml, 1 + i * ROUNDS + n) }))
})
