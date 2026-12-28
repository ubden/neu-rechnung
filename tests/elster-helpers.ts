/** Eingerichtete Firma mit dem Nachbau von ERiC in einem eigenen Prozess */
import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { AppError } from '../src/core/errors.ts'
import { localToday } from '../src/core/calc.ts'
import type { VatRule } from '../src/core/vat.ts'
import { ericHost, nodeProc, type EricHost } from '../src/elster/eric.ts'
import { elsterAgree, elsterCert, elsterCheck, elsterFolder, elsterMaker, elsterOn, elsterSend } from '../src/service/elster.ts'
import type { ElsterTask } from '../src/service/types.ts'
import { saveVatRule, vatPage } from '../src/service/vat.ts'
import { fakeFolder, GOOD_PIN, type Plan } from './fake-eric.ts'
import { company, doc, line } from './helpers.ts'
import { newApp, tempDir } from './service-helpers.ts'

// Eigener Ordner je Testdatei, damit `left` nur die eigenen Reste sieht.
const own = mkdtempSync(join(tmpdir(), 'nr-elster-')); for (const k of ['TMP', 'TEMP', 'TMPDIR']) process.env[k] = own

export type A = ReturnType<typeof newApp>
export const code = async (f: () => unknown): Promise<string> => { try { await f(); return 'ok' } catch (e) { return e instanceof AppError ? e.code : (e as Error).message } }
export const fake = (o: Parameters<typeof ericHost>[1] = {}): EricHost => ericHost(nodeProc(resolve('tests/fake-eric-worker.ts')), { can: true, signer: async () => null, ...o })
/** Aufbau eines PKCS#12-Behälters, ohne Inhalt */
export const PFX = new Uint8Array(Buffer.concat([Buffer.from('3082080002010330820700', 'hex'), Buffer.from('06092a864886f70d010701', 'hex'), Buffer.alloc(1200, 7)]))
export const mk = (app: A, date: string, price: string) => app.finalize(app.saveDraft(doc({ eformat: 'pdf', date, serviceDate: date, dueDate: new Date(Date.parse(date) + 14 * 864e5).toISOString().slice(0, 10), lines: [line({ qty: '1', unitPrice: price })] })))
export const Q: ElsterTask = { kind: 'return', period: '2026-Q1' }, YEAR = Number(localToday().slice(0, 4))
/** Fertig eingerichtet, mit einer Rechnung im ersten Vierteljahr */
export async function ready(plan: Plan = {}, o: { rule?: Partial<VatRule>; since?: string; host?: Parameters<typeof ericHost>[1]; agree?: boolean } = {}) {
  const dir = fakeFolder(tempDir(), plan), dataDir = tempDir(), app = newApp({ dataDir, elster: fake(o.host) })
  app.saveCompany({ ...company, taxNumber: '198/815/08152', zip: '80331', city: 'München' })
  saveVatRule(app, { year: 2026, rule: { period: 'quarter', basis: 'soll', extended: false, ...o.rule }, since: o.since ?? '2026-Q1' })
  elsterOn(app, true); elsterMaker(app, '12345'); await elsterFolder(app, dir); await elsterCert(app, join(dataDir, 'firma_elster.pfx'), PFX); if (o.agree !== false) elsterAgree(app)
  return { app, dir, dataDir }
}
export const send = async (app: A, task: ElsterTask = Q, pin = GOOD_PIN) => elsterSend(app, task, pin, (await elsterCheck(app, task)).key)
export const report = (app: A, p = '2026-Q1') => vatPage(app, p).report!
export const left = () => readdirSync(tmpdir()).filter((n) => n.startsWith('neu-rechnung-eric-'))
