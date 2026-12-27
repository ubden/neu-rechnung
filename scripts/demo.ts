/** Legt einen Datenordner mit erfundenen Beispieldaten an: node scripts/demo.ts <Ordner>. Nur für Entwicklung und Bildschirmfotos. */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { App } from '../src/service/app.ts'
import { Validator } from '../src/validation/validator.ts'
import { fill } from './demo-data.ts'

const root = resolve(import.meta.dirname, '..'), dir = resolve(process.argv[2] ?? join(root, '.dev-data'))
if (existsSync(join(dir, 'neu-rechnung.db'))) { console.error(`${dir} enthält schon Daten.`); process.exit(1) }
mkdirSync(join(dir, 'pick'), { recursive: true })
const v = new Validator(join(root, 'resources/rules'), join(root, 'build/sef'))
const app = new App({ dataDir: dir, fontsDir: join(root, 'resources/fonts'), validate: (b, n) => v.validate(b, n), secrets: { encrypt: async (s) => `dev:${Buffer.from(s).toString('base64')}`, decrypt: async (s) => Buffer.from(s.slice(4), 'base64').toString() } })
const { name, bytes } = await fill(app)
writeFileSync(join(dir, 'pick', name), bytes)
console.log(`${dir}: ${app.listDocs().length} Belege, ${app.listContacts().length} Kontakte`)
process.exit(0)
