/** Was auf dem Gerät auf eine Verbindung wartet: Fotos von Belegen und Zeiten. Nur Seite und Hintergrunddienst dieses Servers kommen daran. */
import type { TimeInput } from '../service/types.ts'

export type Waiting = {
  /** Zugleich das Kennzeichen, an dem der Server einen zweiten Versuch erkennt */ id: string; at: string
  /** Wer und für welche Firma. Leer: kam über das Teilen-Menü und gehört noch niemandem. */ user: string; firm: string; firmName: string; /** Der Server hat es abgelehnt */ fault?: string; /** Versuche ohne klare Antwort */ tries?: number
} & ({ kind: 'receipt'; name: string; bytes: Uint8Array; /** Schon verkleinert. Jeder Versuch schickt dann dieselben Bytes, und der Server erkennt ein Foto wieder. */ small?: true } | { kind: 'time'; time: TimeInput })

const STORE = 'wartet'
const open = () => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('neu-rechnung', 1)
  r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'id' }) }; r.onsuccess = () => { ok(r.result) }; r.onerror = () => { no(r.error) }
})
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  // Erst wenn der Vorgang abgeschlossen ist, liegt der Eintrag wirklich auf dem Gerät.
  try { return await new Promise<T>((ok, no) => { const t = db.transaction(STORE, mode, { durability: 'strict' }), r = f(t.objectStore(STORE)); t.oncomplete = () => { ok(r.result) }; t.onabort = t.onerror = () => { no(t.error) } }) } finally { db.close() }
}
export const put = async (w: Waiting): Promise<void> => { await run('readwrite', (s) => s.put(w)) }
export const drop = async (id: string): Promise<void> => { await run('readwrite', (s) => s.delete(id)) }
export const all = async (): Promise<Waiting[]> => (await run('readonly', (s) => s.getAll() as IDBRequest<Waiting[]>)).sort((a, b) => a.at.localeCompare(b.at))
