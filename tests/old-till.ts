import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { localIso } from '../src/core/till.ts'
import type { App } from '../src/service/app.ts'
import { newApp, tempDir } from './service-helpers.ts'

/** Tag, an dem die Daten entstanden sind */
export const DAY = '2026-12-29'
/** Datenbank aus Version 0.8.0, die noch bar mit TSE kassierte: 18 Kassenbelege, zwei Tagesabschlüsse, die Belege 16 bis 18 noch ohne Abschluss. Nur erfundene Angaben. */
export const oldDb = (): Uint8Array => gunzipSync(readFileSync('tests/fixtures/kasse/kasse-0.8.db.gz'))
/** Was Version 0.8.0 selbst nach DSFinV-K ausgegeben hat, je Datei */
export const oldExport = (): Record<string, string> => JSON.parse(gunzipSync(readFileSync('tests/fixtures/kasse/dsfinvk-0.8.json.gz')).toString()) as Record<string, string>
/** Öffnet diese Daten mit dem heutigen Programm */
export const oldTill = (dir = tempDir()): App => { writeFileSync(join(dir, 'neu-rechnung.db'), oldDb()); return newApp({ dataDir: dir, setup: false }) }
/** Schreibt einen Kassenbeleg so in die Datenbank, wie es die frühere Kasse tat */
export const oldReceipt = (app: App, x: { kind: string; amount: string; cash: boolean; docId?: number; entryId?: number }): number => app.db.tx(() => {
  const nr = Number(app.db.get<{ n: number }>('SELECT coalesce(max(id), 0) + 1 n FROM till_receipts')!.n), end = localIso(new Date())
  app.db.run('INSERT INTO till_receipts (id, kind, storno, doc_id, entry_id, ref_id, ended_at, gross, cash, data, tse) VALUES (?,?,0,?,?,null,?,?,?,?,?)', nr, x.kind, x.docId ?? null, x.entryId ?? null, end, x.amount, x.cash ? x.amount : '0.00', JSON.stringify({ kind: x.kind, end, gross: x.amount }), '{"tseId":1}')
  app.db.audit('till', 'till_receipt', nr, { kind: x.kind, gross: x.amount, hash: app.db.tillHash('receipt', nr) })
  return nr
})
