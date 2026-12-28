/** Nachbau von ERiC für die Tests. Wie er sich verhält, steht in `eric.json` neben der Bibliothek. Mit ELSTER spricht er nie. */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Eric, EricRun } from '../src/elster/job.ts'

export interface Plan {
  version?: string
  /** Fehler der Prüfung und Hinweise */ errors?: [kz: string, text: string][]; hints?: [kz: string, text: string][]
  /** Rückgabe der einzelnen Schritte */ start?: number; open?: number; owner?: number; send?: number
  /** Antwort des Servers: Code und Text. Code 0 nimmt an. */ server?: [code: string, text: string] | null
  /** Wo der Prozess abstürzt oder stehen bleibt */ crash?: 'load' | 'check' | 'before' | 'after' | 'end'; hang?: 'check' | 'after'
  noPdf?: boolean; until?: string
}
export const GOOD_PIN = 'pin-123456', NAME = process.platform === 'win32' ? 'ericapi.dll' : process.platform === 'darwin' ? 'libericapi.dylib' : 'libericapi.so'
/** Legt einen Ordner an, wie ihn das Paket der Steuerverwaltung nach dem Entpacken hat. */
export function fakeFolder(dir: string, plan: Plan = {}, years = [2024, 2025, 2026, 2027]): string {
  const lib = join(dir, `ERiC-${plan.version ?? '45.2.6.0'}`, 'Windows-x86_64', 'lib'), ext = NAME.split('.').at(-1)!, pre = ext === 'dll' ? '' : 'lib'
  mkdirSync(join(lib, 'plugins2'), { recursive: true }); writeFileSync(join(lib, NAME), `Nachbau ${plan.version ?? '45.2.6.0'}`)
  for (const y of years) writeFileSync(join(lib, 'plugins2', `${pre}checkUStVA_${y}.${ext}`), '')
  behave(dir, plan); return dir
}
const place = (dir: string, version: string) => join(dir, `ERiC-${version}`, 'Windows-x86_64', 'lib', 'eric.json')
export const behave = (dir: string, plan: Plan, version = plan.version ?? '45.2.6.0'): void => writeFileSync(place(dir, version), JSON.stringify(plan))
/** Was der Nachbau gesendet hat */
export const seen = (dir: string, version = '45.2.6.0'): { xml: string; flags: number; pin?: string }[] => { const f = join(dirname(place(dir, version)), 'gesendet.jsonl'); return existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [] }
const PDF = (text: string) => { const s = `BT /F1 18 Tf 60 760 Td (${text}) Tj ET`; return `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>endobj\n4 0 obj<</Length ${s.length}>>stream\n${s}\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF` }
const die = () => { process.kill(process.pid, 'SIGKILL'); for (;;) { /* bis der Prozess endet */ } }
const hang = () => { for (;;) { /* für immer */ } }

export async function loadFake(lib: string): Promise<Eric> {
  const file = join(dirname(lib), 'eric.json'), p = (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}) as Plan, log = join(dirname(lib), 'gesendet.jsonl')
  if (p.crash === 'load') die()
  const note = (tag: string, list: [string, string][]) => list.map(([kz, t]) => `<${tag}><Nutzdatenticket>1</Nutzdatenticket><Feldidentifikator>/Elster[1]/DatenTeil[1]/Nutzdatenblock[1]/Kz${kz}[1]</Feldidentifikator><Text>${t}</Text></${tag}>`).join('')
  let sent = false
  return {
    start: () => p.start ?? 0,
    version: () => ({ code: 0, xml: `<EricVersion><Bibliothek><Name>x</Name><Datei>${NAME}</Datei><Produktversion>${(p.version ?? '45.2.6.0').replaceAll('.', ', ')}</Produktversion><Dateiversion>${(p.version ?? '45.2.6.0').split('.').join(', ')}</Dateiversion></Bibliothek></EricVersion>` }),
    text: (code) => `Fehlertext ${code}`,
    run: (x: EricRun) => {
      const real = !!(x.flags & 4)
      if (!real && p.crash === 'check') die(); if (!real && p.hang === 'check') hang()
      if (p.errors?.length) return { code: 610001002, result: `<EricBearbeiteVorgang>${note('FehlerRegelpruefung', p.errors)}</EricBearbeiteVorgang>`, answer: '' }
      if (x.flags & 128 && p.hints?.length) return { code: 610001003, result: `<EricBearbeiteVorgang>${note('Hinweis', p.hints)}</EricBearbeiteVorgang>`, answer: '' }
      if (real) {
        appendFileSync(log, JSON.stringify({ xml: x.xml, flags: x.flags, pin: x.key?.pin }) + '\n'); sent = true
        if (p.crash === 'after') die(); if (p.hang === 'after') hang()
      }
      if (x.pdf && !p.noPdf) writeFileSync(x.pdf.file, PDF(x.pdf.preview ? 'Vorschau, nicht gesendet' : 'Uebertragungsprotokoll (Nachbau)'))
      if (!real) return { code: 0, result: '<EricBearbeiteVorgang/>', answer: '' }
      if (p.server === null) return { code: p.send ?? 610101292, result: '', answer: '' }
      return { code: p.send ?? 0, result: '', answer: `<Elster><Code>${p.server?.[0] ?? '0'}</Code><Text>${p.server?.[1] ?? 'Daten wurden erfolgreich angenommen.'}</Text></Elster>` }
    },
    open: () => ({ code: p.open ?? 0, handle: 7 }),
    owner: (_h, pin) => (p.owner ? { code: p.owner, xml: '' } : pin === GOOD_PIN ? { code: 0, xml: `<EricHoleZertifikatEigenschaften><Signaturzertifikateigenschaften><AusgestelltAm>01.01.2025 00:00:00</AusgestelltAm><GueltigBis>${p.until ?? '31.12.2028 12:00:00'}</GueltigBis></Signaturzertifikateigenschaften></EricHoleZertifikatEigenschaften>` } : { code: 610201106, xml: '' }),
    close: () => undefined,
    read: (a) => ({ code: 0, ticket: sent ? `et${'0'.repeat(14)}4711` : '', rc: /<Code>(.*?)<\/Code>/.exec(a)?.[1] ?? '', text: /<Text>(.*?)<\/Text>/.exec(a)?.[1] ?? '', items: '' }),
    end: () => { if (p.crash === 'end') die() },
  }
}
