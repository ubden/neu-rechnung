/** Hintergrunddienst der Telefon-App. Er hält nur die Programmdateien bereit und nimmt Dateien aus dem Teilen-Menü an. Rechnungen, Kunden und andere Daten legt er nie ab. */
import { put } from './queue.ts'

/** Beides setzt der Bau ein: alle Programmdateien und ihre gemeinsame Prüfsumme. */
declare const FILES: string[]
declare const BUILD: string
interface Life extends Event { waitUntil(p: Promise<unknown>): void }
interface Ask extends Life { request: Request; respondWith(r: Response | Promise<Response>): void }
interface Worker { addEventListener(type: 'install' | 'activate', f: (e: Life) => void): void; addEventListener(type: 'fetch', f: (e: Ask) => void): void; clients: { claim(): Promise<void> } }
const sw = self as unknown as Worker, NAME = 'programm-', CACHE = NAME + BUILD, known = new Set(FILES), MAX = 100 * 1024 * 1024

sw.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', ...FILES].map((f) => new Request(f, { cache: 'reload' }))))) })
sw.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((l) => Promise.all(l.filter((k) => k.startsWith(NAME) && k !== CACHE).map((k) => caches.delete(k)))).then(() => sw.clients.claim())) })

/** Die Seite selbst kommt vom Server, damit niemand mit einer alten Fassung arbeitet. Antwortet er nicht, kommt sie vom Gerät. */
async function page(r: Request): Promise<Response> {
  const kept = await caches.match('/', { cacheName: CACHE }).catch(() => undefined), net = fetch(r)
  if (!kept) return net
  net.catch(() => undefined)
  const first = await Promise.race([net.catch(() => null), new Promise<null>((ok) => { setTimeout(ok, 4000, null) })])
  return first && first.status < 500 ? first : kept
}
/** Aus dem Teilen-Menü des Telefons. Die Seite schickt die Dateien erst ab, wenn die Person das bestätigt. */
async function share(r: Request): Promise<Response> {
  const go = (to: string) => Response.redirect(new URL(to, location.origin).href, 303)
  // Das Teilen-Menü nennt keine Website als Absender. Schickt eine fremde Seite etwas hierher, bleibt es draußen.
  if (/^https?:/.test(r.referrer) && new URL(r.referrer).origin !== location.origin) return go('/')
  let room = MAX, all = true
  try {
    for (const [i, f] of (await r.formData()).getAll('dateien').entries()) {
      if (!(f instanceof File) || !f.size) continue
      if (i >= 30 || f.size > room) { all = false; continue }
      room -= f.size; await put({ id: crypto.randomUUID(), at: new Date().toISOString(), user: '', firm: '', firmName: '', kind: 'receipt', name: f.name || 'Foto.jpg', bytes: new Uint8Array(await f.arrayBuffer()) })
    }
  } catch { all = false /* Der Speicher des Geräts ist voll oder gesperrt. */ }
  return go(all ? '/#/receipt' : '/#/receipt/voll')
}
sw.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (u.origin !== location.origin) return
  if (e.request.method === 'POST') { if (u.pathname === '/teilen') e.respondWith(share(e.request)); return }
  if (e.request.method !== 'GET') return
  if (e.request.mode === 'navigate') { if (u.pathname === '/') e.respondWith(page(e.request)); return }
  if (known.has(u.pathname)) e.respondWith(caches.match(u.pathname, { cacheName: CACHE }).catch(() => undefined).then((r) => r ?? fetch(e.request)))
})
