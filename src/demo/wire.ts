import type { ApiError } from '../service/api.ts'

export type Reply = { ok: true; value: unknown } | { ok: false; error: ApiError }
export type PickKind = 'invoice' | 'backup' | 'template' | 'image' | 'rescue' | 'cert'
export interface FileBytes { name: string; bytes: Uint8Array }
/** Was der Dienst von der Seite braucht: Dateien auswählen und speichern, drucken, Links öffnen */
export interface Page {
  save(name: string, bytes: Uint8Array): Promise<string | null>
  pick(kind: PickKind): Promise<FileBytes[]>
  open(url: string): Promise<void>
  print(bytes: Uint8Array): Promise<boolean>
}
export type ToWorker =
  | { start: { base: string; lang: string; checker: MessagePort } }
  | { call: number; name: string; args: unknown[] }
  | { answer: number; value?: unknown; error?: string }
export type FromWorker =
  | { ready: true }
  | { failed: string }
  | { reply: number; result: Reply }
  | { ask: number; what: keyof Page; args: unknown[] }
