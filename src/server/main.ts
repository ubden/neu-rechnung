/** Neu-Rechnung als Server für mehrere Personen. Alle Einstellungen kommen aus der Umgebung, siehe docs/server.md. */
import { accessSync, constants, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setFlagsFromString } from 'node:v8'
import { Bridge } from '../db/pg.ts'
import { ericHost, nodeProc } from '../elster/eric.ts'
import { VERSION } from '../service/app.ts'
import { ValidatorClient } from '../validation/client.ts'
import { createServer, openStaff } from './start.ts'

// Node 24 stürzt selten ab, wenn es in mehreren Fäden WebAssembly aufräumt (nodejs/node#66366). Die amtliche Prüfung läuft so. Ohne das Aufräumen bleibt nur etwas Speicher belegt.
setFlagsFromString('--no-wasm-code-gc')

const env = process.env, here = import.meta.dirname, source = import.meta.url.endsWith('.ts'), root = resolve(here, source ? '../..' : '..')
const say = (s: string) => { console.log(s) }, stop = (s: string): never => { console.error(s); process.exit(1) }
const data = resolve(env.NR_DATA ?? join(root, 'daten')), port = Number(env.NR_PORT ?? 8080), host = env.NR_HOST ?? '127.0.0.1', ui = resolve(env.NR_UI ?? (source ? join(root, 'dist-server/ui') : join(here, 'ui')))
if (!Number.isInteger(port) || port < 0 || port > 65535) stop('NR_PORT muss eine Zahl zwischen 0 und 65535 sein.')
if (!existsSync(join(ui, 'index.html'))) stop(`Die Oberfläche fehlt: ${ui}`)

function address(): string | undefined {
  if (!env.NR_URL) return undefined
  let u: URL; try { u = new URL(env.NR_URL) } catch { return stop('NR_URL ist keine gültige Adresse. Beispiel: https://rechnung.meine-firma.de') }
  if (!/^https?:$/.test(u.protocol) || u.pathname !== '/' || u.search || u.hash) stop('NR_URL besteht nur aus https:// und dem Namen, ohne Pfad dahinter.')
  // Ohne Verschlüsselung läse jeder im Netz Passwörter und Rechnungen mit.
  if (u.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) stop('NR_URL muss mit https:// beginnen. Ohne Verschlüsselung läuft Neu-Rechnung nur auf diesem Rechner.')
  return u.origin
}
/** Das Passwort steht besser in einer eigenen Datei als in der Umgebung, denn die zeigt Docker jedem mit Zugriff an. */
function database(): string | undefined {
  if (!env.NR_DATABASE) return undefined
  const u = new URL(env.NR_DATABASE); if (env.NR_DATABASE_PASSWORD_FILE) u.password = encodeURIComponent(readFileSync(env.NR_DATABASE_PASSWORD_FILE, 'utf8').trim())
  return u.href
}
// Im Container ist nur der Datenordner beschreibbar. Bei einem frischen Ordner fehlt darin noch der Platz für Zwischendateien.
if (env.TMPDIR) mkdirSync(env.TMPDIR, { recursive: true })
const code = (e: unknown) => (e as { code?: string }).code
/** Beim gemeinsamen Start braucht die Datenbank oft einen Moment länger. */
async function connected(url: string | undefined, lock: boolean): Promise<Bridge | undefined> {
  if (!url) return undefined
  const b = new Bridge(url, { lock })
  for (let i = 0; ; i++) {
    try { b.call({ sql: 'SELECT 1', params: [], schema: 'public' }); return b } catch (e) {
      if (code(e) === 'NR_LOCK') stop('Mit dieser Datenbank arbeitet schon ein anderer Server. Zwei zugleich gäben Nummern doppelt aus.')
      if (code(e) === '28P01') stop('Die Datenbank lehnt das Passwort ab.')
      if (i >= 30) stop(`Die Datenbank ist nicht erreichbar: ${(e as Error).message}`)
      if (!i) say('Warte auf die Datenbank …')
      await new Promise((ok) => { setTimeout(ok, 2000) })
    }
  }
}
/** Docker kann nach außen einen anderen Anschluss zeigen als den im Container. */
const local = (p: number) => `http://localhost:${env.NR_PORT_SHOWN || p}`
const url = address(), locked = (e: unknown) => /database is locked/.test((e as Error).message)

// Wer sich ausgesperrt hat, holt sich hier einen neuen Link: node main.mjs --link <Anmeldename>
const at = process.argv.indexOf('--link')
if (at > 0) {
  const bridge = await connected(database(), false)
  try {
    const staff = openStaff({ dataDir: data }, bridge), u = staff.byLogin(process.argv[at + 1] ?? '') ?? stop('Diesen Anmeldenamen gibt es nicht.')
    if (u.off) staff.setOff(u.id, false)
    if (process.argv.includes('--ohne-code')) staff.totpOff(u.id)
    say(`Link für ${u.name}, eine Woche gültig:\n${url ?? local(port)}/#/zugang/${staff.link(u.id)}`); staff.close()
  } catch (e) { stop(locked(e) ? 'Bitte zuerst den Server beenden.' : (e as Error).message) }
  process.exit(0)
}

const validator = new ValidatorClient(source ? new URL('../validation/worker.ts', import.meta.url) : pathToFileURL(join(here, 'validator.mjs')), { rulesDir: join(root, 'resources/rules') })
const bridge = await connected(database(), true)
if (bridge) bridge.onDead = () => { console.error('Die Datenbank antwortet nicht mehr. Der Server beendet sich, damit er neu starten kann.'); setImmediate(() => { process.exit(1) }) }
if (bridge?.call({ sql: "SELECT CASE WHEN has_schema_privilege('nr', 'CREATE') THEN 1 ELSE 0 END", params: [], schema: 'public' }).rows?.[0]?.[0]) say('Hinweis: Diese Datenbank lässt keinen zweiten Benutzer zu. Neu-Rechnung arbeitet deshalb mit dem Eigentümer. Mit dem Recht CREATEROLE wären festgeschriebene Daten besser geschützt, siehe docs/server.md.')
// Ein eigener Ordner für die Sicherungen gehört nach dem Anlegen oft noch root.
for (const d of [data, join(data, 'sicherungen')]) try { mkdirSync(d, { recursive: true }); accessSync(d, constants.W_OK) } catch (e) {
  stop(`In den Ordner ${d} lässt sich nichts schreiben (${code(e) ?? (e as Error).message}). Er muss dem Benutzer ${process.getuid?.() ?? 'des Servers'} gehören.${d === data ? '' : ' Mit Docker ist das der Ordner aus NR_BACKUPS: sudo chown 1000:1000 <Ordner>'}`)
}
let server: ReturnType<typeof createServer>
try { server = createServer({ dataDir: data, uiDir: ui, fontsDir: join(root, 'resources/fonts'), validate: (b, n) => validator.validate(b, n), database: bridge, url, proxy: env.NR_PROXY === '1', elster: env.NR_ERIC ? ericHost(nodeProc(source ? join(import.meta.dirname, '../elster/worker.ts') : join(here, 'eric.mjs')), { folder: resolve(env.NR_ERIC) }) : undefined }) } catch (e) {
  if (locked(e)) stop('Mit diesem Datenordner arbeitet schon ein anderer Server.')
  if (code(e) === 'db_newer') stop('Diese Daten stammen aus einer neueren Version. Bitte die aktuelle Version starten.')
  throw e
}
const real = await server.web.listenOn(port, host), shown = url ?? local(real)
say(`Neu-Rechnung ${VERSION} läuft: ${shown}`)
if (server.staff.setupCode) say(`\n  Einrichtungscode: ${server.staff.setupCode}\n  Damit legen Sie auf ${shown} das erste Konto an.\n`)
validator.start(); server.jobs.start()

let closing = false
const end = () => { if (closing) return; closing = true; say('Neu-Rechnung wird beendet …'); setTimeout(() => { process.exit(1) }, 20_000).unref(); server.close().then(() => bridge?.stop()).then(() => { process.exit(0) }, (e: unknown) => { console.error(e); process.exit(1) }) }
process.on('SIGTERM', end); process.on('SIGINT', end)
