// Prüft ein veröffentlichtes, wirklich installiertes Programm auf einem frischen Rechner (.github/workflows/installed.yml).
// Legt eine erfundene Firma an, schreibt eine E-Rechnung fest, wartet auf das Update von GitHub und sieht nach, ob danach alles noch da ist.
// Aufruf: node scripts/installed.mjs <Programmdatei> <installierte Version> <erwartete Version> <restart|quit|notify> [Bilderordner]
// Nicht auf einem Rechner mit echten Rechnungen starten: Das Skript arbeitet im normalen Datenordner des Programms.
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

if (!process.env.CI) { console.error('Nur für die Prüfung auf GitHub gedacht.'); process.exit(2) }
const [exe, from, to, how, shots = 'bilder'] = process.argv.slice(2), win = process.platform === 'win32', PORT = 9333
mkdirSync(shots, { recursive: true })
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), began = Date.now()
const say = (...x) => console.log(`[${((Date.now() - began) / 1000).toFixed(0).padStart(3)} s]`, ...x)
const need = (ok, text) => { if (!ok) throw new Error(text); say('ok:', text) }
const until = async (f, seconds, text) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(500)) { const x = await f(); if (x) return x } throw new Error(`Zeit abgelaufen: ${text}`) }

/** Nach einem Update heißt das AppImage anders. */
const program = () => (process.platform === 'linux' ? join(dirname(exe), readdirSync(dirname(exe)).filter((x) => x.endsWith('.AppImage')).sort().at(-1)) : exe)
const pids = () => {
  if (win) return [...execFileSync('tasklist', ['/FI', 'IMAGENAME eq Neu-Rechnung.exe', '/NH', '/FO', 'CSV'], { encoding: 'utf8' }).matchAll(/^"Neu-Rechnung\.exe","(\d+)"/gm)].map((m) => m[1])
  try { return execFileSync('pgrep', ['-f', process.platform === 'linux' ? '/tmp/\\.mount_Neu.*neu-rechnung' : 'Neu-Rechnung.app/Contents/MacOS'], { encoding: 'utf8' }).split('\n').filter(Boolean) } catch { return [] }
}
const running = () => pids().length > 0
const quit = () => { try { if (win) execFileSync('taskkill', ['/IM', 'Neu-Rechnung.exe']); else execFileSync('pkill', ['-TERM', '-f', process.platform === 'linux' ? '\\.mount_Neu' : 'Neu-Rechnung.app/Contents/MacOS']) } catch { /* schon beendet */ } }
// Unter macOS bleibt ein Programm ohne Fenster offen, dort wird es beendet. Bis 0.2.1 schloss der erste Versuch dort nur das Fenster.
const stop = async (version) => {
  quit(); if (process.platform === 'darwin' && ['0.2.0', '0.2.1'].includes(version)) { await wait(6000); quit() }
  await until(() => !running(), 30, 'Programm beenden')
}
async function open() {
  const file = program(); say('Start', file)
  const p = spawn(file, [`--remote-debugging-port=${PORT}`], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
  p.stdout.on('data', (d) => process.stdout.write(`   ${d}`)); p.stderr.on('data', (d) => process.stdout.write(`   ${d}`)); p.on('error', (e) => say('Startfehler', e.message)); p.unref()
  const page = await until(async () => { try { return (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((x) => x.type === 'page' && x.url.startsWith('neu:')) } catch { return null } }, 90, 'Fenster öffnen')
  const ws = new WebSocket(page.webSocketDebuggerUrl), open = new Map(); let n = 0
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no })
  ws.onmessage = (m) => { const d = JSON.parse(m.data); open.get(d.id)?.(d); open.delete(d.id) }
  const send = (method, params = {}) => new Promise((r) => { open.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })) })
  const run = async (js) => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${js}})()`, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'Skriptfehler'); return r.result?.result?.value }
  await until(() => run('return !!window.neu && !!document.querySelector("button")'), 60, 'Oberfläche laden')
  return {
    run, call: async (name, ...args) => { const r = await run(`return window.neu.call(${JSON.stringify(name)}, ${JSON.stringify(args)})`); if (!r?.ok) throw new Error(`${name}: ${JSON.stringify(r?.error)}`); return r.value },
    shot: async (name) => { await wait(1200); const r = await send('Page.captureScreenshot', { format: 'png' }); if (r.result) writeFileSync(join(shots, `${name}.png`), Buffer.from(r.result.data, 'base64')) },
    /** Schließt das Fenster wie mit dem Kreuz. */
    close: async () => { void send('Runtime.evaluate', { expression: 'window.close()' }); await wait(500); ws.close() },
  }
}

let a = await open()
need((await a.call('state')).version === from, `Version ${from} läuft`)
await a.shot('1-erster-start')
await a.call('companySave', { name: 'Prüfstand GmbH', legalForm: 'GmbH', street: 'Testweg 1', zip: '44135', city: 'Dortmund', country: 'DE', vatId: 'DE123456788', taxNumber: '314/5812/0375', contactName: 'Test Person', phone: '+49 231 555010', email: 'test@example.com', iban: 'DE89370400440532013000', registerCourt: 'Amtsgericht Dortmund, HRB 00000', managers: 'Test Person', smallBusiness: false, turnoverAbove800k: false })
await a.call('prefsSave', { uiLanguage: 'tr' })
const { id: contactId } = await a.call('contactSave', { name: 'Beispielkunde GmbH', street: 'Musterstraße 2', zip: '20457', city: 'Hamburg', country: 'DE', email: 'kunde@example.com', vatId: 'DE136695976' })
const { id: _i, note: _n, eformat, cc: _c, ...partner } = (await a.call('contacts')).find((x) => x.id === contactId)
const draft = await a.call('docNew', 'invoice'), line = { id: 'l1', name: 'Arbeitsstunde', qty: '3', unit: 'HUR', unitPrice: '68.00', taxCase: 'S19' }
const saved = await a.call('docSave', { ...draft, contactId, partner, serviceDate: draft.date, lines: [line], eformat: 'zugferd' })
const doc = typeof saved === 'number' ? saved : saved.id
await a.call('docFinalize', doc)
const before = await a.call('doc', doc)
need(!!before.number || !!before.data?.number, `E-Rechnung geprüft und festgeschrieben (${before.number ?? before.data?.number})`)
await a.run(`setTimeout(() => { location.hash = '#/doc/${doc}'; location.reload() }, 50)`); await wait(4000); await a.shot('2-rechnung')

let last = ''
await a.call('updateCheck')
const found = await until(async () => {
  const u = await a.call('update'), s = `${u.mode} ${u.state} ${u.version ?? ''} ${u.percent ?? ''} ${u.error ?? ''}`; if (s !== last) say('Update:', last = s)
  if (u.state === 'error') throw new Error(`Update: ${u.error}`)
  return ['ready', 'current'].includes(u.state) || (how === 'notify' && u.state === 'available') ? u : null
}, 300, 'Update laden')
await a.run("setTimeout(() => { location.hash = '#/settings/about'; location.reload() }, 50)"); await wait(2500); await a.shot('3-update')

if (from === to) { need(found.state === 'current', 'Das Programm hat die neueste Version'); if (process.platform === 'darwin') await stop(from); else { await a.close(); await until(() => !running(), 60, 'Programm beenden') } say('FERTIG'); process.exit(0) }
need(found.version === to, `Version ${to} gefunden`)
if (how === 'notify') { need(found.mode === 'notify', 'macOS weist nur hin'); await stop(from); say('FERTIG'); process.exit(0) }

// Unter Linux startet die neue Version in weniger als einer Sekunde. Deshalb zählt, ob die alten Prozesse weg sind.
const old = new Set(pids())
if (how === 'restart') await a.call('updateInstall'); else await a.close()
await until(() => !pids().some((p) => old.has(p)), 60, 'Programm beendet sich'); say('Programm beendet, Installation läuft')
if (how === 'restart') { await until(running, 180, 'Programm startet nach dem Update von selbst'); say('ok: Programm ist von selbst wieder gestartet'); await wait(8000); await stop(to) }
else if (win) { await until(() => execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Item '${exe}' -ErrorAction SilentlyContinue).VersionInfo.ProductVersion`], { encoding: 'utf8' }).startsWith(to), 180, 'Installation beim Beenden'); await wait(5000) }
else await until(() => program().includes(to), 60, 'Neues AppImage')

a = await open()
const s = await a.call('state')
need(s.version === to, `Nach dem Update läuft Version ${to}`)
need(s.company?.name === 'Prüfstand GmbH' && s.prefs.uiLanguage === 'tr', 'Firma und Einstellungen sind noch da')
const after = await a.call('doc', doc)
need(JSON.stringify(after.data ?? after) === JSON.stringify(before.data ?? before), 'Die festgeschriebene Rechnung ist unverändert')
const v = await a.call('verify'); say('Protokoll:', JSON.stringify(v).slice(0, 200))
const u = await a.call('updateCheck'); need(u.state === 'current', 'Das Programm hat die neueste Version')
await a.run("setTimeout(() => { location.hash = '#/settings/about'; location.reload() }, 50)"); await wait(2500); await a.shot('4-nach-dem-update')
await a.close(); await until(() => !running(), 60, 'Programm beenden'); say('FERTIG')
process.exit(0)
