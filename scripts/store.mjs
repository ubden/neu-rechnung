/**
 * Packt das fertige Programm aus release/win-unpacked für den Microsoft Store: `npm run store`, vorher `npm run dist`. Braucht das Windows SDK.
 * Das Paket bleibt ohne Signatur, die setzt Microsoft nach der Prüfung. Name und Herausgeber stehen in packaging/store/identity.json.
 * Sie kommen aus dem Partner Center (Produktverwaltung → Produktidentität) und sind öffentlich. Ohne sie entsteht ein Testpaket, das der Store ablehnt.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const TEST = { name: 'Neu-Rechnung.Test', publisher: 'CN=Neu-Rechnung Test', publisherName: 'Neu-Rechnung Test' }
/** Der Store verlangt vorn mindestens 1 und hinten 0. Aus 0.3.0 wird 1.3.0.0, aus 1.0.0 wird 2.0.0.0. So steigt die Nummer immer. */
export const storeVersion = (v) => { const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v); if (!m) throw new Error(`Der Store kennt nur Versionen wie 1.2.3, nicht ${v}.`); return `${Number(m[1]) + 1}.${m[2]}.${m[3]}.0` }
export const identity = (x) => (['name', 'publisher', 'publisherName'].every((k) => typeof x[k] === 'string' && x[k].trim()) ? { ...x, test: false } : { ...TEST, test: true })
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export const manifest = (template, id, version) => template.replace(/\{\{(\w+)\}\}/g, (_, k) => xml({ ...id, version: storeVersion(version) }[k]))
/** Die Suche nach Updates bei GitHub entfällt, der Rest kommt unverändert hinein. */
export const wanted = (file) => !/^(resources[\\/](app-update\.yml|default_app\.asar)|Uninstall .*|.*\.(appx|msix|pri))$/i.test(file)

const PRI = `<?xml version="1.0" encoding="utf-8"?>
<resources targetOsVersion="10.0.0" majorVersion="1"><index root="\\" startIndexAt="\\"><default>
<qualifier name="Language" value="de-DE" /><qualifier name="Contrast" value="standard" /><qualifier name="Scale" value="200" /><qualifier name="HomeRegion" value="001" /><qualifier name="TargetSize" value="256" />
<qualifier name="LayoutDirection" value="LTR" /><qualifier name="DXFeatureLevel" value="DX9" /><qualifier name="Configuration" value="" /><qualifier name="AlternateForm" value="" /><qualifier name="Platform" value="UAP" />
</default><indexer-config type="folder" foldernameAsQualifier="true" filenameAsQualifier="true" qualifierDelimiter="." /></index></resources>`

function sdk() {
  const kits = join(process.env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)', 'Windows Kits/10/bin')
  const dir = (existsSync(kits) ? readdirSync(kits) : []).filter((x) => /^10\./.test(x) && existsSync(join(kits, x, 'x64/makeappx.exe'))).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1)
  if (!dir) throw new Error('Das Windows SDK fehlt (makeappx.exe).')
  return join(kits, dir, 'x64')
}

function main() {
  const root = resolve(import.meta.dirname, '..'), from = join(root, 'packaging/store'), app = join(root, 'release/win-unpacked'), stage = join(root, 'release/store'), read = (f) => readFileSync(f, 'utf8')
  if (!existsSync(join(app, 'Neu-Rechnung.exe'))) throw new Error('release/win-unpacked fehlt. Bitte zuerst `npm run dist` ausführen.')
  const { version } = JSON.parse(read(join(root, 'package.json'))), id = identity(JSON.parse(read(join(from, 'identity.json')))), bin = sdk()
  const run = (tool, ...args) => { try { return execFileSync(join(bin, `${tool}.exe`), args, { encoding: 'utf8', maxBuffer: 1e8 }) } catch (e) { throw new Error(`${tool}: ${e.stdout ?? ''}${e.stderr ?? ''}`) } }
  rmSync(stage, { recursive: true, force: true }); mkdirSync(stage, { recursive: true })
  cpSync(join(from, 'assets'), join(stage, 'assets'), { recursive: true })
  const config = join(root, 'release/store-pri.xml'), list = join(root, 'release/store-files.txt'), out = join(root, 'release', `Neu-Rechnung-Store-${version}${id.test ? '-Test' : ''}.msix`)
  try {
    writeFileSync(config, PRI)
    run('makepri', 'new', '/pr', stage, '/cf', config, '/in', id.name, '/of', join(stage, 'resources.pri'), '/o')
    writeFileSync(join(stage, 'AppxManifest.xml'), manifest(read(join(from, 'AppxManifest.xml')), id, version))
    const files = [[app, wanted], [stage, () => true]].flatMap(([dir, ok]) => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((x) => statSync(join(dir, x)).isFile() && ok(x)).map((x) => `"${join(dir, x)}" "${relative(dir, join(dir, x))}"`))
    writeFileSync(list, `[Files]\r\n${files.join('\r\n')}\r\n`)
    run('makeappx', 'pack', '/f', list, '/p', out, '/o')
    console.log(`${out}\n${files.length} Dateien, ${(statSync(out).size / 1e6).toFixed(1)} MB, Version ${storeVersion(version)}${id.test ? '\nNur zum Testen: In packaging/store/identity.json fehlen die Angaben aus dem Partner Center.' : ''}`)
  } finally { rmSync(config, { force: true }); rmSync(list, { force: true }) }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
