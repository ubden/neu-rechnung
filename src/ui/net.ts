/** Aufrufe über HTTP. Am Server kommen Anmeldung, Dateien aus dem Browser und Meldungen der anderen Personen dazu, im Entwicklungsmodus nicht. */
import type { Admin, Visit } from '../server/admin.ts'
import type { Api, ApiError } from '../service/api.ts'
import { linkOk } from '../core/links.ts'

export class CallError extends Error { code: string; detail?: unknown; constructor(e: ApiError) { super(e.code); this.code = e.code; this.detail = e.detail } }
interface Out { url: string; name: string; print: boolean }
type Reply = { ok: true; value: unknown; files?: Out[] } | { ok: false; error: ApiError }

/** Läuft die Oberfläche auf einem Server für mehrere Personen? Das Zeichen setzt er in die Seite. */
export const ONLINE = !!document.querySelector('meta[name="nr-server"]')
const TAB = Math.random().toString(36).slice(2), JSON_TYPE = { 'content-type': 'application/json' }

// ---- Firma dieses Fensters ----
const KEY = 'nr-firma'
const keep = (id: string) => { try { if (id) sessionStorage.setItem(KEY, id); else sessionStorage.removeItem(KEY) } catch { /* Speicher gesperrt */ } }
let firm = ''
try { if (ONLINE) firm = sessionStorage.getItem(KEY) ?? '' } catch { /* Speicher gesperrt */ }
/** Jedes Fenster arbeitet in seiner Firma, auch wenn in einem anderen gewechselt wurde. Leer: die zuletzt gewählte. */
export function showFirm(id: string): void { if (!ONLINE || id === firm) return; firm = id; keep(id); if (id && line) { hangUp(); dial() } }

/** Wer in diesem Fenster arbeitet. Meldet sich in einem anderen jemand Neues an, nimmt der Server von hier nichts mehr an. */
let user = ''
export const showPerson = (id: string): void => { user = id }

// ---- Bytes reisen als Base64 durch JSON ----
const pack = (_k: string, v: unknown) => (v instanceof Uint8Array ? { $b64: btoa(Array.from(v, (c) => String.fromCharCode(c)).join('')) } : v)
const unpack = (_k: string, v: unknown) => (v && typeof v === 'object' && '$b64' in v ? Uint8Array.from(atob((v as { $b64: string }).$b64), (c) => c.charCodeAt(0)) : v)
async function send(path: string, body: BodyInit, headers: Record<string, string>, into = firm, by = user): Promise<{ value: unknown; files?: Out[] }> {
  let status: number, text: string
  try {
    const r = await fetch(path, { method: 'POST', headers: { ...headers, ...(ONLINE ? { 'x-tab': TAB, ...(into ? { 'x-firma': into } : {}), ...(by ? { 'x-person': by } : {}) } : {}) }, body })
    status = r.status; text = await r.text()
  } catch { throw new CallError({ code: 'offline' }) }
  let x: Reply | undefined; try { x = JSON.parse(text, unpack) as Reply } catch { /* Es antwortet nicht der Server, sondern etwas davor. */ }
  if (!x || typeof x.ok !== 'boolean') throw new CallError({ code: status === 413 ? 'too_big' : status >= 502 && status <= 504 ? 'offline' : 'unexpected', detail: `HTTP ${status}` })
  if (!x.ok) throw new CallError(x.error)
  return x
}

// ---- Abgemeldet ----
type Gate = { out: () => void; noFirm: () => void; line: (on: boolean) => void }
let gate: Gate | null = null, wait: { back: Promise<void>; go: () => void } | null = null
/** Die Anmeldung hört hier mit, sobald sie steht. */
export const setGate = (g: Gate): void => { gate = g }
/** Nach dem Anmelden laufen alle Aufrufe weiter, die darauf gewartet haben. Eingaben gehen so nicht verloren. */
export const signedIn = (): void => { const w = wait; wait = null; w?.go(); dial() }
function signedOut(): Promise<void> {
  if (!wait) { let go = () => {}; const back = new Promise<void>((ok) => { go = ok }); wait = { back, go }; hangUp(); gate?.out() }
  return wait.back
}
/** Der Server lehnt ohne Anmeldung ab, bevor er etwas tut. Ein zweiter Versuch danach macht deshalb nichts doppelt. */
async function patient<T>(f: () => Promise<T>): Promise<T> {
  for (;;) {
    try { return await f() } catch (e) {
      const code = ONLINE && e instanceof CallError ? e.code : ''
      if (code === 'signed_out') await signedOut()
      else if (code === 'no_firm') {
        // Der Zugang zu dieser Firma ist weg. Gibt es eine andere, geht es dort weiter.
        if (firm) { firm = ''; keep(''); location.hash = '#/home'; location.reload(); return new Promise<T>(() => {}) }
        gate?.noFirm(); throw e
      } else throw e
    }
  }
}

// ---- Dateien ----
/** Diese Aufrufe öffnen am Rechner einen Dateidialog. Im Browser wird die Datei vorher gewählt und hochgeladen. */
const PICK: Partial<Record<keyof Api, string>> = { incomingPick: '.xml,.pdf,.eml,.jpg,.jpeg,.png', templateImport: '.json', restore: '.nrbackup,.db,.zip', cloudRelink: '.txt', cloudOpen: '.txt' }
const choose = (accept: string, multiple: boolean) => new Promise<File[]>((ok) => {
  const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple
  i.onchange = () => { ok([...(i.files ?? [])]) }; i.oncancel = () => { ok([]) }; i.click()
})
function fetchFiles(l: Out[]): void {
  for (const f of l) {
    // Gedruckt wird aus der PDF-Ansicht des Browsers. Hält er das neue Fenster zurück, kommt das PDF als Datei.
    if (f.print && window.open(`${f.url}?ansicht`, '_blank')) continue
    const a = document.createElement('a'); a.href = f.url; a.download = f.name; a.click()
  }
}

/** Eine Webseite oder E-Mail öffnet der Browser selbst. Der Server steht woanders und könnte es nicht. */
function visit(url: string): void {
  if (!linkOk(url)) throw new CallError({ code: 'link_blocked' })
  Object.assign(document.createElement('a'), { href: url, target: '_blank', rel: 'noopener noreferrer' }).click()
}

export async function call(name: string, args: unknown[]): Promise<unknown> {
  if (ONLINE && name === 'openExternal') { visit(String(args[0])); return }
  const accept = ONLINE ? PICK[name as keyof Api] : undefined, files = accept ? await choose(accept, name === 'incomingPick') : []
  return patient(async () => {
    const up: string[] = []; for (const f of files) up.push((await send('/hochladen', f, { 'x-name': encodeURIComponent(f.name) })).value as string)
    const x = await send(`/api/${name}`, JSON.stringify(args, pack), { ...JSON_TYPE, ...(up.length ? { 'x-dateien': up.join() } : {}) })
    if (x.files) fetchFiles(x.files)
    return x.value
  })
}
/** Ein Versuch für eine bestimmte Person und Firma, ohne auf Verbindung oder Anmeldung zu warten */
export const once = async (by: string, into: string, name: keyof Api, args: unknown[]): Promise<unknown> => (await send(`/api/${name}`, JSON.stringify(args, pack), JSON_TYPE, into, by)).value
/** Ein Versuch aus diesem Fenster. Fehlt die Anmeldung, öffnet sie sich, der Aufruf kommt aber gleich zurück. */
export const brisk = async (name: keyof Api, args: unknown[]): Promise<unknown> => { try { return await once(user, firm, name, args) } catch (e) { if (ONLINE && e instanceof CallError && e.code === 'signed_out') void signedOut(); throw e } }
type Auth = { [K in keyof Admin]: Admin[K] extends (v: Visit, ...a: infer A) => infer R ? (...a: A) => R : never }
/** Beim An- und Abmelden steht noch nicht oder nicht mehr fest, wer hier arbeitet. */
const OPEN = ['info', 'login', 'logout', 'account', 'linkInfo', 'linkUse', 'setup']
/** Anmeldung, eigenes Konto und Benutzer. Nur auf dem Server. */
export const auth = new Proxy({} as Auth, { get: (_t, name: string) => (...a: unknown[]) => patient(async () => (await send(`/auth/${name}`, JSON.stringify(a), JSON_TYPE, firm, OPEN.includes(name) ? '' : user)).value) })

// ---- Meldungen des Servers ----
// Verborgene Fenster legen auf: Ohne HTTP/2 erlaubt der Browser nur sechs Leitungen für alle zusammen.
let line: EventSource | null = null, heard: (() => void) | null = null, missed = false, late: ReturnType<typeof setTimeout> | undefined, last = 0, next: ReturnType<typeof setTimeout> | undefined
/** Viele Änderungen kurz nacheinander laden die Ansicht nur einmal neu. */
const news = () => { if (next) return; const gap = Math.max(0, last + 5000 - Date.now()); next = setTimeout(() => { next = undefined; last = Date.now(); heard?.() }, gap ? gap + Math.random() * 700 : 0) }
function hangUp(): void { line?.close(); line = null }
function dial(): void {
  if (!ONLINE || line || wait || !heard || document.hidden) return
  const es = line = new EventSource(`/ereignisse?tab=${TAB}&firma=${encodeURIComponent(firm)}`)
  // Was während einer Unterbrechung geschah, holt ein Neuladen nach.
  es.onopen = () => { gate?.line(true); if (missed) { missed = false; news() } }
  es.addEventListener('neu', news)
  es.addEventListener('ende', () => { missed = true; hangUp(); void call('state', []).then(dial, () => undefined) })
  es.onerror = () => {
    missed = true; if (es !== line) return
    // Der Server lehnt ab oder ist weg. Ein kurzer Aufruf zeigt, was davon stimmt.
    if (es.readyState === EventSource.CLOSED) { hangUp(); void call('state', []).then(dial, () => { gate?.line(false); setTimeout(dial, 6000) }) } else gate?.line(false)
  }
}
/** Ruft `f`, sobald jemand anderes etwas geändert hat. */
export function hear(f: () => void): void {
  if (!ONLINE || heard) return
  heard = f; dial()
  document.addEventListener('visibilitychange', () => { clearTimeout(late); if (document.hidden) late = setTimeout(() => { missed = true; hangUp() }, 45_000); else dial() })
}
