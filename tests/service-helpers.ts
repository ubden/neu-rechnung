import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { App } from '../src/service/app.ts'
import { company, newValidator } from './helpers.ts'

const v = newValidator()
export const tempDir = () => mkdtempSync(join(tmpdir(), 'nr-test-'))
export const secrets = { encrypt: async (s: string) => `enc:${Buffer.from(s).toString('base64')}`, decrypt: async (s: string) => Buffer.from(s.slice(4), 'base64').toString() }
export const newApp = (o: { dataDir?: string; setup?: boolean } = {}) => {
  const app = new App({ dataDir: o.dataDir ?? tempDir(), fontsDir: 'resources/fonts', secrets, validate: (b, n) => v.validate(b, n) })
  if (o.setup !== false) app.saveCompany(company)
  return app
}
