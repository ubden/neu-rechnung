import type { ParsedInvoice, ValidationReport } from '../core/types.ts'
import { clean } from '../core/clean.ts'
import { AppError } from '../core/errors.ts'
import { sha256 } from '../db/db.ts'
import { isPdf } from '../einvoice/pdf-extract.ts'
import { parseEml } from '../mail/eml.ts'
import { isPicture, photoPdf } from '../pdf/photo.ts'
import type { App } from './app.ts'
import { bookIncoming, entryOf, livePays, removeEntry } from './entries.ts'
import type { IncomingDetail, IncomingSummary } from './types.ts'
import { safeName } from './zip.ts'

export interface ImportFile { name: string; bytes: Uint8Array; source?: string; sender?: string; messageId?: string }
export interface ImportResult { name: string; id?: number; status: 'imported' | 'duplicate' | 'skipped' | 'error'; verdict?: ValidationReport['verdict']; error?: string }
const COLS = 'id, name, source, sender, supplier, number, date, due_date, gross, currency, status, duplicate_of, received_at, json_extract(report, \'$.verdict\') verdict'

/** Übernimmt Rechnungen unverändert ins Archiv. EML-Dateien werden in ihre Anhänge zerlegt. */
export async function importFiles(app: App, files: ImportFile[], onlyEInvoices = false): Promise<ImportResult[]> {
  const out: ImportResult[] = []
  for (const file of files) {
    // Namen und Absender aus fremden E-Mails können alles enthalten.
    const f = { ...file, name: clean(file.name), ...(file.sender ? { sender: clean(file.sender) } : {}), ...(file.messageId ? { messageId: clean(file.messageId) } : {}) }
    try {
      if (/\.eml$/i.test(f.name)) {
        const mail = await parseEml(f.bytes)
        if (!mail.files.length) out.push({ name: f.name, status: 'skipped', error: 'eml_no_invoice' })
        else out.push(...await importFiles(app, mail.files.map((a) => ({ ...a, source: 'eml', sender: mail.from, messageId: mail.messageId })), onlyEInvoices))
        continue
      }
      out.push(await importOne(app, f, onlyEInvoices))
    } catch (e) { out.push({ name: f.name, status: 'error', error: e instanceof AppError ? e.code : (e as Error).message }) }
  }
  return out
}
async function importOne(app: App, x: ImportFile, onlyEInvoices: boolean): Promise<ImportResult> {
  // Ein fotografierter Beleg kommt als PDF ins Archiv. Bilder aus E-Mails sind meist nur Logos.
  const f = !onlyEInvoices && (x.source ?? 'manual') === 'manual' && isPicture(x.bytes) ? { ...x, name: `${x.name.replace(/\.[^.]+$/, '')}.pdf`, bytes: await photoPdf(x.bytes) } : x
  const hash = sha256(f.bytes)
  const known = app.db.get<{ id: number }>('SELECT id FROM incoming WHERE sha256 = ?', hash)
  if (known) return { name: f.name, id: known.id, status: 'duplicate' }
  const { report, parsed } = await app.opt.validate(f.bytes, f.name)
  if (!parsed && !isPdf(f.bytes) && onlyEInvoices) return { name: f.name, status: 'skipped' }
  if (!parsed && onlyEInvoices) return { name: f.name, status: 'skipped' }
  if (!parsed && !isPdf(f.bytes) && report.syntax === 'unknown') return { name: f.name, status: 'error', verdict: report.verdict, error: 'not_invoice_file' }
  return app.db.tx(() => {
    const again = app.db.get<{ id: number }>('SELECT id FROM incoming WHERE sha256 = ?', hash)
    if (again) return { name: f.name, id: again.id, status: 'duplicate' as const }
    const dup = parsed?.number ? app.db.get<{ id: number }>("SELECT id FROM incoming WHERE number = ? AND supplier = ? AND status <> 'ignored' ORDER BY id LIMIT 1", parsed.number, parsed.seller.name) : undefined
    const id = app.db.run('INSERT INTO incoming (name, source, sender, message_id, sha256, bytes, supplier, number, date, due_date, gross, currency, parsed, report, duplicate_of, received_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      safeName(f.name), f.source ?? 'manual', f.sender ?? null, f.messageId ?? null, hash, f.bytes, parsed?.seller.name ?? null, parsed?.number ?? null, parsed?.date || null, parsed?.dueDate ?? null, parsed?.gross ?? null, parsed?.currency ?? null,
      parsed ? JSON.stringify(parsed) : null, JSON.stringify(report), dup?.id ?? null, new Date().toISOString())
    app.db.audit('import', 'incoming', id, { name: f.name, sha256: hash, source: f.source ?? 'manual', number: parsed?.number, supplier: parsed?.seller.name })
    return { name: f.name, id, status: 'imported' as const, verdict: report.verdict }
  })
}
export const listIncoming = (app: App): IncomingSummary[] => app.db.all<IncomingSummary>(`SELECT ${COLS} FROM incoming ORDER BY id DESC`)
export function getIncoming(app: App, id: number): IncomingDetail {
  const r = app.db.get<IncomingSummary & { parsed: string | null; report: string; note: string | null; head: Uint8Array }>(`SELECT ${COLS}, parsed, report, note, substr(bytes, 1, 1024) head FROM incoming WHERE id = ?`, id)
  if (!r) throw new AppError('not_found')
  const { head, ...x } = r
  return { ...x, parsed: r.parsed ? (JSON.parse(r.parsed) as ParsedInvoice) : null, report: JSON.parse(r.report) as ValidationReport, isPdf: isPdf(head), entryId: entryOf(app, id) }
}
export function incomingFile(app: App, id: number): { name: string; mime: string; bytes: Uint8Array } {
  const r = app.db.get<{ name: string; bytes: Uint8Array }>('SELECT name, bytes FROM incoming WHERE id = ?', id)
  if (!r) throw new AppError('not_found')
  return { ...r, mime: isPdf(r.bytes) ? 'application/pdf' : 'application/xml' }
}
export function setIncomingStatus(app: App, id: number, status: 'new' | 'checked' | 'rejected' | 'ignored', note?: string, /** Darf dabei eine Ausgabe entstehen oder wegfallen? */ book = true): void {
  if (!['new', 'checked', 'rejected', 'ignored'].includes(status)) throw new AppError('not_found')
  if (!book && status !== 'checked' && entryOf(app, id) !== null) throw new AppError('no_right')
  app.db.tx(() => {
    app.db.run('UPDATE incoming SET status = ?, note = ? WHERE id = ?', status, note ?? null, id); app.db.audit('status', 'incoming', id, { status, note })
    // Geprüft heißt: Die Rechnung wird zur Ausgabe. Wird sie doch abgelehnt, entfällt eine noch unbezahlte Ausgabe wieder.
    if (status === 'checked') { if (book && app.prefs().modules.includes('expenses')) bookIncoming(app, id) }
    else { const e = entryOf(app, id); if (e !== null && !livePays(app, 'entry_id = ?', e).length) removeEntry(app, e) }
  })
}
