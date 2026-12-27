/** Baut die Demo für den Browser nach dist-demo: Beispieldaten, Pakete, Oberfläche. Aufruf: npm run demo:web */
import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { zipSync } from 'fflate'
import { build as vite } from 'vite'

const root = resolve(import.meta.dirname, '..').replaceAll('\\', '/'), out = join(root, 'build/demo'), work = mkdtempSync(join(tmpdir(), 'nr-demo-'))
const files = (dir, at = '') => readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`, `${at}${e.name}/`) : [[at + e.name, readFileSync(join(root, dir, e.name))]]))
const pack = (name, list) => { writeFileSync(join(out, name), zipSync(Object.fromEntries(list), { level: 9 })) }
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true })

// Die Beispieldaten entstehen mit demselben Vermerk „DEMO“ wie alles, was später im Browser entsteht.
const shim = (f) => `${root}/src/demo/shim/${f}.ts`
await build({
  entryPoints: [join(root, 'src/demo/seed.ts')], outfile: join(root, 'node_modules/.cache/neu-rechnung/seed.mjs'), bundle: true, platform: 'node', target: 'node24', format: 'esm', packages: 'external', logLevel: 'warning',
  plugins: [{ name: 'demo', setup(b) {
    const real = (a) => a.importer.replaceAll('\\', '/').includes('/src/demo/shim/')
    b.onResolve({ filter: /^pdfkit$/ }, (a) => (real(a) ? { path: 'pdfkit', external: true } : { path: shim('pdfkit') }))
    b.onResolve({ filter: /(einvoice|^\.)\/model\.ts$/ }, (a) => (real(a) || !/[\\/]src[\\/](service|pdf|einvoice)$/.test(a.resolveDir) ? undefined : { path: shim('model') }))
  } }],
})
const run = spawnSync(process.execPath, [join(root, 'node_modules/.cache/neu-rechnung/seed.mjs'), work, root], { stdio: 'inherit', cwd: root })
if (run.status) process.exit(run.status)
pack('data.zip', [['neu-rechnung.db', readFileSync(join(work, 'paket.db'))]])
cpSync(join(work, 'Beispiele'), join(out, 'samples'), { recursive: true })
rmSync(work, { recursive: true, force: true })

pack('rules.zip', [...files('resources/rules').filter(([n]) => n.endsWith('.xsd')).map(([n, b]) => [`rules/${n}`, b]), ...files('build/sef').map(([n, b]) => [`sef/${n}`, b])])
pack('fonts.zip', files('resources/fonts').filter(([n]) => n.endsWith('.ttf')))
// SaxonJS darf nur unverändert weitergegeben werden. Sein Lizenztext steht in THIRD_PARTY_NOTICES.txt.
copyFileSync(join(root, 'node_modules/saxon-js/SaxonJS2N.js'), join(out, 'SaxonJS2N.js'))
copyFileSync(join(root, 'src/demo/static/checker.js'), join(out, 'checker.js'))
copyFileSync(join(root, 'resources/icon.png'), join(out, 'icon.png'))
copyFileSync(join(root, 'LICENSE'), join(out, 'LICENSE.txt'))
if (spawnSync(process.execPath, ['scripts/notices.mjs', join(out, 'THIRD_PARTY_NOTICES.txt'), '@noble/hashes', '@sqlite.org/sqlite-wasm', 'buffer', 'fflate'], { stdio: 'inherit', cwd: root }).status) process.exit(1)
await vite({ configFile: join(root, 'vite.demo.config.ts'), logLevel: 'warn' })
