// Übersetzt die offiziellen KoSIT-/CEN-Stylesheets in SaxonJS-Dateien (ohne Java) und liest die Fehlerstufen aus scenarios.xml.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
const V = 'xrechnung-3.0.2'
const SRC = `resources/rules/${V}`, OUT = `build/sef/${V}`
const TMP = 'build/xsl'
for (const d of [OUT, TMP]) mkdirSync(d, { recursive: true })

/**
 * SaxonJS rechnet Ganzzahlen nur bis 2^53 genau. Die amtliche Funktion xr:checkIBAN bildet aus der IBAN aber eine Zahl mit
 * über 20 Stellen und meldete dadurch gültige IBANs als falsch. Hier steht dieselbe Rechnung (Rest bei Division durch 97)
 * Ziffer für Ziffer. Die amtlichen Dateien in resources/rules bleiben unverändert, der Austausch geschieht nur beim Übersetzen.
 */
const exactIban = (xsl, name) => {
  if (!name.startsWith('XRechnung-')) return xsl
  const re = /xs:integer\((string-join\(for \$cp in string-to-codepoints\(concat\([^"]+?,''\))\) mod 97 = 1"/g
  if ([...xsl.matchAll(re)].length !== 1) throw new Error(`${name}: xr:checkIBAN hat sich geändert, bitte prüfen`)
  return xsl.replace(re, (_, digits) => `fold-left(string-to-codepoints(${digits}), 0, function($rest, $d) { ($rest * 10 + $d - 48) mod 97 }) = 1"`)
}
const jobs = readdirSync(`${SRC}/xsl`).filter((f) => f.endsWith('.xsl')).map((f) => {
  const out = `${OUT}/${f.replace('.xsl', '.sef.json')}`
  if (existsSync(out) && statSync(out).mtimeMs > Math.max(statSync(`${SRC}/xsl/${f}`).mtimeMs, statSync('scripts/build-rules.mjs').mtimeMs)) return Promise.resolve(`${f}: aktuell`)
  writeFileSync(`${TMP}/${f}`, exactIban(readFileSync(`${SRC}/xsl/${f}`, 'utf8'), f))
  return new Promise((ok, bad) => {
    const p = spawn(process.execPath, ['node_modules/xslt3/xslt3.js', `-xsl:${TMP}/${f}`, `-export:${out}`, '-nogo'], { stdio: ['ignore', 'inherit', 'inherit'] })
    p.on('exit', (c) => (c === 0 ? ok(`${f}: übersetzt`) : bad(new Error(`${f}: Exit ${c}`))))
  })
})
for (const r of await Promise.all(jobs)) console.log(r)
const xml = readFileSync(`${SRC}/scenarios.xml`, 'utf8')
const scenarios = [...xml.matchAll(/<scenario>([\s\S]*?)<\/scenario>/g)].map(([, s]) => ({
  name: s.match(/<name>([^<]+)/)[1],
  profileId: s.match(/'(urn:cen\.eu:en16931[^']*)'/)[1],
  syntax: /CrossIndustryInvoice/.test(s) ? 'CII' : /creditnote:CreditNote/.test(s) ? 'UBL-CreditNote' : 'UBL-Invoice',
  xrechnung: /XRechnung-(CII|UBL)-validation/.test(s),
  levels: Object.fromEntries([...s.matchAll(/<customLevel level="(\w+)">([^<]+)/g)].flatMap(([, l, ids]) => ids.trim().split(/\s+/).map((id) => [id, l]))),
}))
writeFileSync(`${OUT}/scenarios.json`, JSON.stringify(scenarios, null, 1))
console.log(`${scenarios.length} Szenarien`)
