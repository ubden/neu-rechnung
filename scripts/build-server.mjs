/** Baut den Server für mehrere Personen nach dist-server: Dienst, Prüf-Thread, Verbindung zu PostgreSQL und Oberfläche. */
import { createHash } from 'node:crypto'
import { cpSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
import { build as vite } from 'vite'

const node = { bundle: true, platform: 'node', target: 'node24', format: 'esm', outdir: 'dist-server', outExtension: { '.js': '.mjs' }, legalComments: 'none', logLevel: 'warning', sourcemap: false }
rmSync('dist-server', { recursive: true, force: true })
await Promise.all([
  build({ ...node, packages: 'external', entryPoints: { main: 'src/server/main.ts', heavy: 'src/server/heavy-worker.ts', validator: 'src/validation/worker.ts', eric: 'src/elster/worker.ts' } }),
  // Das Programm für den Schreibtisch braucht `pg` nicht. Deshalb steckt es nur hier mit in der Datei.
  build({ ...node, external: ['pg-native', 'cloudflare:sockets'], entryPoints: { 'pg-worker': 'src/db/pg-worker.ts' }, banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } }),
  vite({ configFile: 'vite.config.ts', mode: 'server', logLevel: 'warn' }),
])
// Telefon-App: Bilder und Beschreibung, dazu der Hintergrunddienst. Er kennt jede Programmdatei beim Namen, und mit jeder Änderung daran wechselt seine Prüfsumme.
const ui = 'dist-server/ui'; cpSync('packaging/web', ui, { recursive: true })
const files = readdirSync(ui, { recursive: true, encoding: 'utf8' }).filter((f) => f !== 'index.html' && statSync(join(ui, f)).isFile()).sort(), sum = createHash('sha256'); for (const f of ['index.html', ...files]) sum.update(f).update(readFileSync(join(ui, f)))
await build({ ...node, platform: 'browser', target: ['chrome120', 'firefox121', 'safari17.2'], outdir: ui, outExtension: {}, entryPoints: { sw: 'src/ui/sw.ts' }, define: { FILES: JSON.stringify(files.map((f) => '/' + f.replaceAll('\\', '/'))), BUILD: JSON.stringify(sum.digest('hex').slice(0, 16)) } })
