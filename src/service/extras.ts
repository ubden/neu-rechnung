import { AppError } from '../core/errors.ts'
import { sha256 } from '../db/db.ts'
import type { App } from './app.ts'
import type { DocExtras, DocFile } from './types.ts'
import { safeName } from './zip.ts'

const MIME: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', txt: 'text/plain', csv: 'text/csv', xml: 'application/xml', zip: 'application/zip', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
export const MAX_FILE = 20 * 1024 * 1024
const must = (app: App, id: number) => { if (!app.db.get('SELECT 1 FROM documents WHERE id = ?', id)) throw new AppError('not_found') }

export const getExtras = (app: App, id: number): DocExtras => ({
  note: app.db.get<{ text: string }>('SELECT text FROM doc_notes WHERE doc_id = ?', id)?.text ?? '',
  files: app.db.all<DocFile>('SELECT id, name, mime, length(bytes) size, send, sent_at FROM doc_files WHERE doc_id = ? ORDER BY id', id),
})
export function saveNote(app: App, id: number, text: string): void {
  must(app, id)
  if (!text.trim()) app.db.run('DELETE FROM doc_notes WHERE doc_id = ?', id)
  else app.db.run('INSERT INTO doc_notes (doc_id, text, updated_at) VALUES (?,?,?) ON CONFLICT(doc_id) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at', id, text.slice(0, 20_000), new Date().toISOString())
}
export function addFiles(app: App, id: number, files: { name: string; bytes: Uint8Array }[]): DocExtras {
  must(app, id)
  for (const f of files) if (!f.bytes.length || f.bytes.length > MAX_FILE) throw new AppError(f.bytes.length ? 'file_too_big' : 'file_empty', f.name)
  app.db.tx(() => {
    for (const f of files) {
      const name = safeName(f.name), sum = sha256(f.bytes)
      if (app.db.get('SELECT 1 FROM doc_files WHERE doc_id = ? AND sha256 = ? AND name = ?', id, sum, name)) continue
      app.db.run('INSERT INTO doc_files (doc_id, name, mime, sha256, bytes, created_at) VALUES (?,?,?,?,?,?)', id, name, MIME[name.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream', sum, f.bytes, new Date().toISOString())
    }
  })
  return getExtras(app, id)
}
export const setFileSend = (app: App, id: number, on: boolean): void => { app.db.run('UPDATE doc_files SET send = ? WHERE id = ?', on ? 1 : 0, id) }
export const deleteFile = (app: App, id: number): void => { app.db.run('DELETE FROM doc_files WHERE id = ?', id) }
export function extraFile(app: App, id: number): { name: string; mime: string; bytes: Uint8Array } {
  const f = app.db.get<{ name: string; mime: string; bytes: Uint8Array }>('SELECT name, mime, bytes FROM doc_files WHERE id = ?', id)
  if (!f) throw new AppError('not_found')
  return f
}
