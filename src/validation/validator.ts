import { createHash } from 'node:crypto'
import { closeSync, openSync, readFileSync, readSync } from 'node:fs'
import { join } from 'node:path'
import { compileStylesheet, serialize } from '@tradik/xslt3'
import { XmlDocument, xmlRegisterInputProvider, XsdValidator } from 'libxml2-wasm'
import { parseXmlDocument } from 'slimdom'
import type { ParsedInvoice, RuleMessage, Severity, ValidationReport } from '../core/types.ts'
import { checkContent } from '../core/check.ts'
import { extractXml, isPdf } from '../einvoice/pdf-extract.ts'
import { readCii, readUbl } from '../einvoice/read.ts'
import { RULES_LABEL, RULES_VERSION } from './label.ts'

// Schemas binden weitere Dateien ein. Der Dateizugriff der Bibliothek lehnt Windows-Pfade ab, deshalb ein eigenes Schema "nrxsd://<Nr>/…".
// Es sieht nur den Regelordner: Eine Rechnung kann darüber keine andere Datei des Rechners lesen.
const roots: string[] = []
const schemaFile = (url: string): string | null => { const m = /^nrxsd:\/\/(\d+)\/((?:[\w-]+\/)*[\w.-]+\.xsd)$/.exec(url); return m && roots[Number(m[1])] ? join(roots[Number(m[1])], m[2]) : null }
xmlRegisterInputProvider({
  match: (url) => schemaFile(url) !== null,
  open: (url) => { try { return openSync(schemaFile(url)!, 'r') } catch { return undefined } },
  read: (fd: number, buf) => { try { return readSync(fd, buf, 0, buf.byteLength, null) } catch { return -1 } },
  close: (fd: number) => { try { closeSync(fd) } catch { /* schon geschlossen */ } return true },
})

const MAX_BYTES = 25 * 1024 * 1024
const CII_NS = 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100'

interface Scenario { name: string; profileId: string; syntax: string; xrechnung: boolean; levels: Record<string, Severity> }
export interface ValidationResult { report: ValidationReport; parsed?: ParsedInvoice; xml?: string; xmlName?: string }

const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&')

/** Profile und abweichende Fehlerstufen aus der amtlichen Konfiguration */
const scenarios = (xml: string): Scenario[] => [...xml.matchAll(/<scenario>([\s\S]*?)<\/scenario>/g)].map(([, s]) => ({
  name: s.match(/<name>([^<]+)/)![1],
  profileId: s.match(/'(urn:cen\.eu:en16931[^']*)'/)![1],
  syntax: /CrossIndustryInvoice/.test(s) ? 'CII' : /creditnote:CreditNote/.test(s) ? 'UBL-CreditNote' : 'UBL-Invoice',
  xrechnung: /XRechnung-(CII|UBL)-validation/.test(s),
  levels: Object.fromEntries([...s.matchAll(/<customLevel level="(\w+)">([^<]+)/g)].flatMap(([, l, ids]) => ids.trim().split(/\s+/).map((id) => [id, l as Severity]))),
}))

/** Prüft E-Rechnungen mit den unveränderten offiziellen Regeln von KoSIT und CEN. Läuft vollständig lokal. */
export class Validator {
  private xsl = new Map<string, ReturnType<typeof compileStylesheet>>()
  private xsd = new Map<string, XsdValidator>()
  private scenarios: Scenario[]

  private rulesDir: string
  private root: number
  constructor(rulesDir: string) {
    this.rulesDir = rulesDir
    this.root = roots.push(join(rulesDir, RULES_VERSION, 'xsd')) - 1
    this.scenarios = scenarios(readFileSync(join(rulesDir, RULES_VERSION, 'scenarios.xml'), 'utf8'))
  }

  warmUp(): void { for (const s of ['CII', 'UBL']) for (const k of ['EN16931', 'XRechnung']) this.stylesheet(`${k}-${s}-validation`) }

  private stylesheet(name: string): ReturnType<typeof compileStylesheet> {
    let s = this.xsl.get(name)
    if (!s) { s = compileStylesheet(readFileSync(join(this.rulesDir, RULES_VERSION, 'xsl', `${name}.xsl`), 'utf8'), { parseXml: parseXmlDocument }); this.xsl.set(name, s) }
    return s
  }

  private schema(rel: string): XsdValidator {
    let v = this.xsd.get(rel)
    if (!v) {
      using doc = XmlDocument.fromBuffer(readFileSync(join(this.rulesDir, RULES_VERSION, 'xsd', rel)), { url: `nrxsd://${this.root}/${rel}` })
      v = XsdValidator.fromDoc(doc)
      this.xsd.set(rel, v)
    }
    return v
  }

  /** Bericht der amtlichen Regeln im Format SVRL */
  svrl(name: string, xml: string): string { const r = this.stylesheet(name).transform({ source: parseXmlDocument(xml) }); return serialize([r.principal].flat(), r.output) }

  private schematron(name: string, xml: string, levels: Record<string, Severity>): RuleMessage[] {
    return [...this.svrl(name, xml).matchAll(/<svrl:failed-assert\b([^>]*)>([\s\S]*?)<\/svrl:failed-assert>/g)].map(([, attrs, body]) => {
      const a = (n: string) => unesc(attrs.match(new RegExp(`\\b${n}="([^"]*)"`))?.[1] ?? '')
      const rule = a('id')
      const text = unesc((body.match(/<svrl:text[^>]*>([\s\S]*?)<\/svrl:text>/)?.[1] ?? '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').replace(new RegExp(`^\\[${rule}\\][-\\s]*`), '').trim()
      const location = a('location').replace(/\*:(\w+)\[namespace-uri\(\)='[^']*'\]/g, '$1').replace(/Q\{[^}]*\}/g, '')
      return { rule, severity: levels[rule] ?? ((a('flag') || 'fatal') as Severity), text, location, layer: 'rule' as const }
    })
  }

  async validate(bytes: Uint8Array, fileName?: string): Promise<ValidationResult> {
    const start = performance.now()
    const messages: RuleMessage[] = []
    const report: ValidationReport = {
      fileName, sha256: createHash('sha256').update(bytes).digest('hex'), checkedAt: new Date().toISOString(), syntax: 'unknown', profile: '', profileId: '',
      rulesVersion: RULES_LABEL, isEInvoice: false, formatOk: false, rulesOk: false, contentOk: false, verdict: 'format', messages, durationMs: 0,
    }
    const done = (r: Omit<ValidationResult, 'report'> = {}): ValidationResult => { report.durationMs = Math.round(performance.now() - start); return { report, ...r } }
    const format = (rule: string, text: string) => { messages.push({ rule, severity: 'fatal', text, layer: 'format' }) }

    if (bytes.length > MAX_BYTES) { format('SIZE', 'Datei ist größer als 25 MB'); return done() }
    let data = bytes
    let xmlName = fileName
    if (isPdf(bytes)) {
      try {
        const x = await extractXml(bytes)
        if (!x) { report.verdict = 'not_einvoice'; format('PDF-NO-XML', 'Das PDF enthält kein eingebettetes Rechnungs-XML. Es ist eine sonstige Rechnung, keine E-Rechnung.'); return done() }
        data = x.data; xmlName = x.name
      } catch (e) { format('PDF-READ', `PDF kann nicht gelesen werden: ${(e as Error).message}`); return done() }
    }
    const head = new TextDecoder('latin1').decode(data.subarray(0, 4096)).replace(/\0/g, '')
    if (/<!DOCTYPE/i.test(head)) { format('XML-DOCTYPE', 'DOCTYPE-Deklarationen sind aus Sicherheitsgründen nicht zulässig'); return done() }

    let doc: XmlDocument
    try { doc = XmlDocument.fromBuffer(data) } catch (e) { format('XML-SYNTAX', `Kein wohlgeformtes XML: ${(e as Error).message.trim()}`); return done() }
    try {
      const ns = doc.root.namespaceUri, name = doc.root.name
      const isCii = name === 'CrossIndustryInvoice' && ns === CII_NS
      const isUbl = (name === 'Invoice' || name === 'CreditNote') && ns === `urn:oasis:names:specification:ubl:schema:xsd:${name}-2`
      if (!isCii && !isUbl) {
        report.verdict = 'not_einvoice'
        format('SYNTAX', name === 'CrossIndustryDocument' ? 'ZUGFeRD 1.0 entspricht nicht der EN 16931 und gilt nicht als E-Rechnung.' : `Unbekanntes XML-Format (${name}). Zulässig sind UN/CEFACT CII und UBL.`)
        return done()
      }
      report.syntax = isCii ? 'CII' : 'UBL'
      const parsed = isCii ? readCii(doc) : readUbl(doc)
      const xml = doc.toString({ format: false })
      const id = parsed.profileId
      report.profileId = id
      const prof = profile(id)
      report.profile = prof.label

      const rel = isCii ? 'cii/CrossIndustryInvoice_100pD16B.xsd' : `ubl/maindoc/UBL-${name}-2.1.xsd`
      // Fehlt eine Regeldatei, ist das eine Störung im Programm und kein Fehler der Rechnung. Sie wird deshalb nicht abgefangen.
      const xsd = this.schema(rel)
      try { xsd.validate(doc) } catch (e) {
        const { details } = e as { details?: { message: string; line?: number }[] }
        if (!details) throw e
        for (const x of details.slice(0, 50)) {
          const text = x.message.trim().replace(/\{urn:[^}]+\}/g, '')
          // EXTENDED nutzt Elemente neuerer CII-Fassungen, die das D16B-Schema der EN 16931 nicht kennt.
          if (prof.extended) messages.push({ rule: 'XSD', severity: 'information', text, layer: 'format', location: x.line ? `Zeile ${x.line}` : undefined })
          else messages.push({ rule: 'XSD', severity: 'fatal', text, layer: 'format', location: x.line ? `Zeile ${x.line}` : undefined })
        }
      }
      report.formatOk = !messages.some((m) => m.severity === 'fatal')

      const syntaxKey = isCii ? 'CII' : `UBL-${name}`
      const scenario = this.scenarios.find((x) => x.profileId === id && x.syntax === syntaxKey)
      if (report.formatOk) {
        const levels = scenario?.levels ?? {}
        const suffix = isCii ? 'CII' : 'UBL'
        const found = this.schematron(`EN16931-${suffix}-validation`, xml, levels)
        if (scenario?.xrechnung) found.push(...this.schematron(`XRechnung-${suffix}-validation`, xml, levels))
        if (prof.extended) { for (const m of found) if (m.severity !== 'information') m.severity = 'warning' }
        messages.push(...found)
      }
      if (prof.note) messages.push({ rule: 'PROFILE', severity: prof.isEInvoice ? 'information' : 'error', text: prof.note, layer: 'format' })
      messages.push(...checkContent(parsed))

      const bad = (layer: RuleMessage['layer']) => messages.some((m) => m.layer === layer && (m.severity === 'fatal' || m.severity === 'error'))
      report.rulesOk = report.formatOk && !bad('rule')
      report.contentOk = !bad('content')
      report.isEInvoice = report.formatOk && prof.isEInvoice
      report.verdict = !report.formatOk ? 'format' : !prof.isEInvoice ? 'not_einvoice' : !report.contentOk ? 'content' : !report.rulesOk ? 'rules'
        : messages.some((m) => m.severity === 'warning') ? 'warnings' : 'valid'
      return done({ parsed, xml, xmlName })
    } finally { doc.dispose() }
  }
}

function profile(id: string): { label: string; isEInvoice: boolean; extended?: boolean; note?: string } {
  if (/xrechnung_3\.0#conformant.*extension/.test(id)) return { label: 'XRechnung 3.0 Extension', isEInvoice: true }
  if (/xrechnung_3\.0/.test(id)) return { label: id.includes('cvd') ? 'XRechnung 3.0 CVD' : 'XRechnung 3.0', isEInvoice: true }
  const old = id.match(/xrechnung_([\d.]+)/)
  if (old) return { label: `XRechnung ${old[1]}`, isEInvoice: true, note: `XRechnung ${old[1]} ist nicht die geltende Fassung (3.0). Geprüft wurde gegen die Regeln der EN 16931.` }
  if (id === 'urn:cen.eu:en16931:2017') return { label: 'EN 16931 (ZUGFeRD COMFORT)', isEInvoice: true }
  if (/:minimum$/i.test(id)) return { label: 'ZUGFeRD MINIMUM', isEInvoice: false, note: 'Das Profil MINIMUM ist nur eine Buchungshilfe und gilt nicht als E-Rechnung im Sinne des § 14 UStG.' }
  if (/:basicwl$/i.test(id)) return { label: 'ZUGFeRD BASIC WL', isEInvoice: false, note: 'Das Profil BASIC WL enthält keine Rechnungszeilen und gilt nicht als E-Rechnung im Sinne des § 14 UStG.' }
  if (/:basic$/i.test(id)) return { label: 'ZUGFeRD BASIC', isEInvoice: true }
  if (/:extended$/i.test(id)) return { label: 'ZUGFeRD EXTENDED', isEInvoice: true, extended: true, note: 'EXTENDED erweitert die EN 16931. Abweichungen von der Norm werden deshalb nur als Warnung angezeigt.' }
  if (/peppol/.test(id)) return { label: 'Peppol BIS Billing', isEInvoice: true, note: 'Zusätzliche Peppol-Regeln werden nicht geprüft.' }
  return { label: id || 'unbekannt', isEInvoice: /en16931/.test(id), note: `Unbekanntes Profil: ${id || 'keine Angabe'}` }
}
