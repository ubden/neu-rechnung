/** Ohne Verbindung bleiben Fotos und Zeiten auf dem Gerät und gehen später genau einmal an den Server. Rechnungen brauchen ihn immer, weil er die Nummern vergibt. */
import { useEffect, useState } from 'react'
import type { Api } from '../service/api.ts'
import type { TimeInput } from '../service/types.ts'
import { changed } from './api.ts'
import { isPhotoName, photo, type FileIn } from './files.ts'
import { CallError, once, ONLINE } from './net.ts'
import { all, drop, put, type Waiting } from './queue.ts'

/** Wer auf diesem Gerät zuletzt gearbeitet hat. Damit geht auch ein Start ohne Netz. */
export interface Person { id: string; name: string; firm: string; firmName: string; receipt: boolean; time: boolean }
const KEY = 'nr-person', ears = new Set<() => void>(), tell = () => { for (const f of ears) f() }
/** Zwei Fenster können zwei Firmen zeigen. Der gemeinsame Speicher zählt deshalb nur, solange dieses Fenster noch niemanden kennt. */
let mine: Person | null = null
export const person = (): Person | null => { if (mine) return mine; try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Person | null } catch { return null } }
export const keepPerson = (p: Person | null): void => { mine = p; try { if (p) localStorage.setItem(KEY, JSON.stringify(p)); else localStorage.removeItem(KEY) } catch { /* Speicher gesperrt */ } tell() }

/** Kein Netz, abgelaufene Anmeldung oder eine Antwort, die nicht ankam: Dann bleibt die Eingabe auf dem Gerät. Ein zweiter Versuch legt nichts doppelt an. */
export const held = (e: unknown): boolean => ONLINE && e instanceof CallError && ['offline', 'signed_out', 'maybe_saved'].includes(e.code) && !!person()
/** Kennzeichen für einen neuen Zeiteintrag. Kommt nur die Antwort nicht an, legt der nächste Versuch nichts doppelt an. */
export const mark = (): string | undefined => (ONLINE ? crypto.randomUUID() : undefined)
const base = (p: Person, id: string = crypto.randomUUID()) => ({ id, at: new Date().toISOString(), user: p.id, firm: p.firm, firmName: p.firmName })
export async function laterTime(time: TimeInput): Promise<void> { await put({ ...base(person()!, time.once), kind: 'time', time }); tell() }
/** Die Dateien sind schon verkleinert. */
export async function laterFiles(files: FileIn[]): Promise<void> { for (const f of files) await put({ ...base(person()!), kind: 'receipt', ...f, small: true }); tell() }
/** Kleiner machen, bevor es liegen bleibt oder reist */
export const small = (f: FileIn): Promise<FileIn> => (isPhotoName(f.name) ? photo(f, 2400, /\.(png|jpe?g)$/i).catch(() => f) : Promise.resolve(f))

/** Schickt alles Wartende dieser Person. Zwei Fenster tun das nie zugleich. */
export async function sendLater(): Promise<number> {
  if (!ONLINE || !navigator.locks) return 0
  return navigator.locks.request('nr-senden', { ifAvailable: true }, async (lock) => {
    const me = person(); if (!lock || !me) return 0
    let sent = 0
    for (let w of await all()) {
      if (w.fault || w.user !== me.id) continue
      try {
        if (w.kind === 'time') await once(w.user, w.firm, 'timeSave', [{ ...w.time, once: w.id }])
        else {
          if (!w.small) { w = { ...w, ...(await small({ name: w.name, bytes: w.bytes })), small: true }; await put(w) }
          const [r] = (await once(w.user, w.firm, 'incomingImport', [[{ name: w.name, bytes: w.bytes }]])) as Awaited<ReturnType<Api['incomingImport']>>
          if (r.status !== 'imported' && r.status !== 'duplicate') { await put({ ...w, fault: r.error ?? 'not_invoice_file' }); continue }
        }
        await drop(w.id); sent++
      } catch (e) {
        const code = e instanceof CallError ? e.code : 'unexpected', tries = (w.tries ?? 0) + 1
        // Ohne Verbindung oder Anmeldung bleibt alles liegen, eine Ablehnung zeigt die Liste.
        if (code === 'offline' || code === 'signed_out') break
        // Ein unklarer Fehler hält die übrigen nicht auf und bekommt noch ein paar Versuche.
        await put(['unexpected', 'maybe_saved'].includes(code) && tries < 5 ? { ...w, tries } : { ...w, tries, fault: code })
      }
    }
    tell(); if (sent) changed()
    return sent
  })
}
/** Geteilte Dateien gehören erst nach einem Klick zu jemandem. Sonst könnte jede fremde Website Belege unterschieben. */
export async function take(list: Waiting[]): Promise<number> { const me = person()!; for (const w of list) await put({ ...w, user: me.id, firm: me.firm, firmName: me.firmName }); tell(); return sendLater() }
/** Wie viel von dieser Person noch nicht beim Server ist */
export const left = async (): Promise<number> => { if (!ONLINE) return 0; const me = person(); return (await all().catch(() => [])).filter((w) => w.user === me?.id).length }
export async function forget(id: string): Promise<void> { await drop(id); tell() }
/** Noch einmal versuchen, was der Server abgelehnt hat */
export async function again(w: Waiting): Promise<void> { const { fault: _f, tries: _t, ...x } = w; await put(x as Waiting); await sendLater() }

/** Was von dieser Person noch auf dem Gerät liegt */
export function useLater(): Waiting[] {
  const [list, set] = useState<Waiting[]>([])
  useEffect(() => { if (!ONLINE) return; const f = () => { const me = person(); all().then((l) => { set(l.filter((w) => !w.user || w.user === me?.id)) }, () => undefined) }; ears.add(f); f(); return () => { ears.delete(f) } }, [])
  return list
}
let wake: (() => void) | null = null
/** Nach einer neuen Anmeldung nicht erst auf die nächste Minute warten */
export const sendNow = (): void => { wake?.() }
/** Läuft, solange jemand angemeldet ist: beim Start, sobald das Netz zurück ist, und sonst jede Minute. */
export function useSender(p: Person | null, onSent: (n: number) => void): void {
  const key = JSON.stringify(p)
  useEffect(() => {
    if (!p) return
    keepPerson(p); const go = () => { sendLater().then((n) => { if (n) onSent(n) }, () => undefined) }, h = setInterval(go, 60_000)
    wake = go; go(); window.addEventListener('online', go); return () => { wake = null; clearInterval(h); window.removeEventListener('online', go) }
  }, [key])
}
