/** Entwicklungsserver: Oberfläche und Dienst im Browser, ohne Electron. Nur auf diesem Rechner erreichbar. */
import { createServer } from 'node:http'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createServer as createVite } from 'vite'
import { ericHost, nodeProc } from '../elster/eric.ts'
import { toApiError, type Host } from '../service/api.ts'
import { Companies } from '../service/companies.ts'
import { checkAuto, watch } from '../service/watch.ts'
import { ValidatorClient } from '../validation/client.ts'

const root = resolve(import.meta.dirname, '../..'), data = resolve(process.env.NR_DATA ?? join(root, '.dev-data')), port = Number(process.env.PORT ?? 5187)
const out = join(data, 'downloads'), picks = join(data, 'pick')
for (const d of [out, picks]) mkdirSync(d, { recursive: true })
const validator = new ValidatorClient(pathToFileURL(join(root, 'src/validation/worker.ts')), { rulesDir: join(root, 'resources/rules') })
validator.start()
const options = {
  dataDir: data, fontsDir: join(root, 'resources/fonts'), validate: (b: Uint8Array, n?: string) => validator.validate(b, n),
  // Im Entwicklungsmodus spricht die Kasse nur mit der nachgebauten TSE aus scripts/dev-tse.ts.
  tseUrl: process.env.NR_TSE ?? 'http://127.0.0.1:5198',
  // Dasselbe gilt für Kartengeräte und USB-TSE: nur die Nachbauten aus scripts/dev-devices.ts.
  devices: { zvt: [5196], epson: [5194], sumup: 'http://127.0.0.1:5195', lan: false as const },
  // Und für Onlineshops: nur die Nachbauten aus scripts/dev-shops.ts.
  shops: { shopify: 'http://127.0.0.1:5190', amazon: 'http://127.0.0.1:5191' },
  // Und für den Kontoabruf: die nachgebaute Bank aus scripts/dev-fints.ts.
  bankUrl: process.env.NR_BANK ?? 'http://127.0.0.1:5199/fints',
  // Und für ELSTER: nur der Nachbau aus tests/fake-eric.ts. Echte Bibliotheken lädt dieser Server nie.
  elster: ericHost(nodeProc(join(root, 'tests/fake-eric-worker.ts'))),
  // Kein Schutz, nur für Testwerte. Das fertige Programm nutzt den Schlüsselspeicher des Betriebssystems.
  secrets: { encrypt: async (s: string) => `dev:${Buffer.from(s).toString('base64')}`, decrypt: async (s: string) => Buffer.from(s.slice(4), 'base64').toString() },
}
const EXT = { invoice: /\.(xml|pdf|eml)$/i, backup: /\.(nrbackup|db|zip)$/i, template: /\.json$/i, image: /\.(png|jpe?g)$/i, rescue: /\.txt$/i, cert: /\.(pfx|p12)$/i }
const host: Host = {
  saveFile: async (name, bytes) => { const p = join(out, name); writeFileSync(p, bytes); return p },
  pickSave: async (name) => join(out, name),
  pickOpen: async (kind) => readdirSync(picks).filter((f) => EXT[kind].test(f)).map((f) => join(picks, f)),
  pickDir: async () => out,
  openExternal: async (url) => console.log('openExternal', url),
  showFolder: async (p) => console.log('showFolder', p),
  printers: async () => [{ name: 'dev-a4', label: 'Testdrucker A4', isDefault: true }, { name: 'dev-label', label: 'Testdrucker Etiketten', isDefault: false }, { name: 'dev-bon', label: 'Testdrucker Bon', isDefault: false }],
  raw: async (printer, bytes) => { console.log('Rohdaten an', printer, Buffer.from(bytes).toString('hex')) },
  print: async (bytes, o) => { writeFileSync(join(out, `druck-${o.printer ?? 'dialog'}-${Math.round(o.width)}x${Math.round(o.height)}.pdf`), bytes); return true },
}
const hub = new Companies(options, host)
for (const a of hub.all()) { watch(a); setTimeout(() => void checkAuto(a), 5000) }
const pack = (_k: string, v: unknown) => {
  if (v instanceof Uint8Array) return { $b64: Buffer.from(v).toString('base64') }
  if (v && typeof v === 'object' && (v as { type?: string }).type === 'Buffer' && Array.isArray((v as { data?: unknown }).data)) return { $b64: Buffer.from((v as { data: number[] }).data).toString('base64') }
  return v
}
const unpack = (_k: string, v: unknown) => (v && typeof v === 'object' && '$b64' in v ? new Uint8Array(Buffer.from((v as { $b64: string }).$b64, 'base64')) : v)

const http = createServer()
const vite = await createVite({ configFile: join(root, 'vite.config.ts'), server: { middlewareMode: true, hmr: { server: http } }, appType: 'spa' })
http.on('request', async (req, res) => {
  const name = /^\/api\/(\w+)$/.exec(req.url ?? '')?.[1]
  if (!name) return vite.middlewares(req, res)
  const api = hub.api as unknown as Record<string, (...a: unknown[]) => unknown>
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  let reply: unknown
  // Fremde Webseiten dürfen den Dienst nicht aufrufen.
  if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json' || !Object.hasOwn(api, name) || (req.headers.origin && req.headers.origin !== `http://localhost:${port}`)) { res.statusCode = 403; return res.end() }
  try { reply = { ok: true, value: await api[name](...(JSON.parse(Buffer.concat(chunks).toString(), unpack) as unknown[])) } }
  catch (e) { if (process.env.NR_VERBOSE) console.error(name, e); reply = { ok: false, error: toApiError(e) } }
  res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(reply, pack))
})
http.listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`))
