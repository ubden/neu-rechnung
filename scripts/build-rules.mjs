// Übersetzt die offiziellen KoSIT-/CEN-Stylesheets in SaxonJS-Dateien (ohne Java) und liest die Fehlerstufen aus scenarios.xml.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
const V = 'xrechnung-3.0.2'
const SRC = `resources/rules/${V}`, OUT = `build/sef/${V}`
mkdirSync(OUT, { recursive: true })
const jobs = readdirSync(`${SRC}/xsl`).filter((f) => f.endsWith('.xsl')).map((f) => {
  const out = `${OUT}/${f.replace('.xsl', '.sef.json')}`
  if (existsSync(out) && statSync(out).mtimeMs > statSync(`${SRC}/xsl/${f}`).mtimeMs) return Promise.resolve(`${f}: aktuell`)
  return new Promise((ok, bad) => {
    const p = spawn(process.execPath, ['node_modules/xslt3/xslt3.js', `-xsl:${SRC}/xsl/${f}`, `-export:${out}`, '-nogo'], { stdio: ['ignore', 'inherit', 'inherit'] })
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
