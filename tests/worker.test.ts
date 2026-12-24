import { cpSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, expect, test } from 'vitest'
import { writeCii } from '../src/einvoice/cii.ts'
import { writeUbl } from '../src/einvoice/ubl.ts'
import { toSemantic } from '../src/einvoice/model.ts'
import { ValidatorClient } from '../src/validation/client.ts'
import { company, doc } from './helpers.ts'

const file = pathToFileURL(resolve('src/validation/worker.ts')), clients: ValidatorClient[] = []
const client = (rulesDir: string) => { const c = new ValidatorClient(file, { rulesDir, sefDir: 'build/sef' }); clients.push(c); return c }
const xml = () => new TextEncoder().encode(writeCii(toSemantic(doc(), company, 'RE-1', 'xrechnung')))
afterAll(() => Promise.all(clients.map((c) => c.stop())))

test('prüft im eigenen Thread und startet nach einem Abbruch neu', async () => {
  const c = client('resources/rules'), [a, b] = await Promise.all([c.validate(xml(), 'a.xml'), c.validate(new TextEncoder().encode('kein xml'), 'b.xml')])
  expect(a.report.verdict).toBe('valid')
  expect(b.report.verdict).toBe('format')
  await c.stop()
  expect((await c.validate(xml())).report.verdict).toBe('valid')
})

test('eine Störung im Programm wird nicht als Fehler der Rechnung gemeldet', async () => {
  await expect(client('gibt-es-nicht').validate(xml())).rejects.toMatchObject({ code: 'validator_failed' })
})

test('findet die Schemas auch unter Pfaden mit Leerzeichen und Umlauten', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'nr-')), 'Müller & Söhne İş', 'rules')
  cpSync('resources/rules', dir, { recursive: true })
  const c = client(resolve(dir)), sem = toSemantic(doc(), company, 'RE-1', 'xrechnung')
  for (const x of [writeCii(sem), writeUbl(sem)]) expect((await c.validate(new TextEncoder().encode(x))).report.verdict).toBe('valid')
})
