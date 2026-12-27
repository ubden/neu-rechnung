// Prüft das Paket für den Microsoft Store auf einem frischen Rechner (.github/workflows/store.yml).
// Schreibt mit dem eingerichteten Programm eine E-Rechnung, installiert dann das Paket und sieht nach, ob die Daten umziehen, beide Versionen denselben Bestand
// nutzen und nach dem Deinstallieren alles noch da ist.
// Aufruf: node scripts/store-check.mjs <Programmdatei> <signiertes Paket> [Bilderordner]
// Nicht auf einem Rechner mit echten Rechnungen starten: Das Skript arbeitet im normalen Datenordner des Programms.
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

if (!process.env.CI || process.platform !== 'win32') { console.error('Nur für die Prüfung auf GitHub gedacht.'); process.exit(2) }
const [exe, pack, shots = 'bilder'] = process.argv.slice(2).map((x) => resolve(x)), PORT = 9333, old = join(process.env.APPDATA, 'Neu-Rechnung'), home = join(homedir(), 'Neu-Rechnung')
mkdirSync(shots, { recursive: true })
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), began = Date.now()
const say = (...x) => console.log(`[${((Date.now() - began) / 1000).toFixed(0).padStart(3)} s]`, ...x)
const need = (ok, text) => { if (!ok) throw new Error(`Fehlt: ${text}`); say('ok:', text) }
const until = async (f, seconds, text) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(500)) { const x = await f(); if (x) return x } throw new Error(`Zeit abgelaufen: ${text}`) }
const ps = (command, env = {}) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; ${command}`], { encoding: 'utf8', env: { ...process.env, ...env } }).trim()
const running = () => execFileSync('tasklist', ['/FI', 'IMAGENAME eq Neu-Rechnung.exe', '/NH', '/FO', 'CSV'], { encoding: 'utf8' }).includes('Neu-Rechnung.exe')
const digest = (dir) => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((x) => statSync(join(dir, x)).isFile()).sort().map((x) => `${x} ${createHash('sha256').update(readFileSync(join(dir, x))).digest('hex')}`).join('\n')

/** Verbindet sich mit dem Fenster, das gerade aufgeht. */
async function attach(seconds) {
  const page = await until(async () => { try { return (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((x) => x.type === 'page' && x.url.startsWith('neu:')) } catch { return null } }, seconds, 'Fenster öffnen')
  const ws = new WebSocket(page.webSocketDebuggerUrl), open = new Map(); let n = 0
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no })
  ws.onmessage = (m) => { const d = JSON.parse(m.data); open.get(d.id)?.(d); open.delete(d.id) }
  const send = (method, params = {}) => new Promise((r) => { open.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })) })
  const run = async (js) => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${js}})()`, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'Skriptfehler'); return r.result?.result?.value }
  await until(() => run('return !!window.neu && !!document.querySelector("button")'), 60, 'Oberfläche laden')
  const raw = (name, ...args) => run(`return window.neu.call(${JSON.stringify(name)}, ${JSON.stringify(args)})`)
  return {
    raw, call: async (name, ...args) => { const r = await raw(name, ...args); if (!r?.ok) throw new Error(`${name}: ${JSON.stringify(r?.error)}`); return r.value },
    shot: async (name) => { await wait(1200); const r = await send('Page.captureScreenshot', { format: 'png' }); if (r.result) writeFileSync(join(shots, `${name}.png`), Buffer.from(r.result.data, 'base64')) },
    show: async (hash) => { await run(`setTimeout(() => { location.hash = '${hash}'; location.reload() }, 50)`); await wait(2500) },
    close: async () => { void send('Runtime.evaluate', { expression: 'window.close()' }); await until(() => !running(), 60, 'Programm beenden'); ws.close() },
  }
}
const setup = async () => { say('Start', exe); spawn(exe, [`--remote-debugging-port=${PORT}`], { detached: true, stdio: 'ignore' }).unref(); return attach(90) }
let family = ''
/** So wie aus dem Startmenü, nur mit einem Zugang für dieses Skript. */
const launch = (...args) => ps(`Start-Process "shell:AppsFolder\\${family}!NeuRechnung"${args.length ? ` -ArgumentList '${args.join("','")}'` : ''}`)
const packaged = async () => {
  say('Start aus dem Paket'); launch(`--remote-debugging-port=${PORT}`)
  try { return await attach(60) } catch (e) {
    say('Ohne Zugang gestartet, zweiter Weg:', e.message); try { execFileSync('taskkill', ['/F', '/IM', 'Neu-Rechnung.exe']) } catch { /* lief nicht */ }
    ps(`Invoke-CommandInDesktopPackage -PackageFamilyName '${family}' -AppId NeuRechnung -Command (Join-Path (Get-AppxPackage | Where-Object PackageFamilyName -eq '${family}').InstallLocation 'Neu-Rechnung.exe') -Args '--remote-debugging-port=${PORT}'`)
    return attach(60)
  }
}
async function invoice(a, contactId, partner) {
  const draft = await a.call('docNew', 'invoice'), line = { id: 'l1', name: 'Arbeitsstunde', qty: '3', unit: 'HUR', unitPrice: '68.00', taxCase: 'S19' }
  const saved = await a.call('docSave', { ...draft, contactId, partner, serviceDate: draft.date, lines: [line], eformat: 'zugferd' }), id = saved.id ?? saved
  await a.call('docFinalize', id); return { id, doc: await a.call('doc', id) }
}

need(!existsSync(old) && !existsSync(home), 'Der Rechner hat noch keine Daten')
let a = await setup()
need((await a.call('state')).dataDir === join(old, 'Daten'), 'Das eingerichtete Programm nutzt %APPDATA%')
await a.call('companySave', { name: 'Prüfstand GmbH', legalForm: 'GmbH', street: 'Testweg 1', zip: '44135', city: 'Dortmund', country: 'DE', vatId: 'DE123456788', taxNumber: '314/5812/0375', contactName: 'Test Person', phone: '+49 231 555010', email: 'test@example.com', iban: 'DE89370400440532013000', registerCourt: 'Amtsgericht Dortmund, HRB 00000', managers: 'Test Person', smallBusiness: false, turnoverAbove800k: false })
const { id: contactId } = await a.call('contactSave', { name: 'Beispielkunde GmbH', street: 'Musterstraße 2', zip: '20457', city: 'Hamburg', country: 'DE', email: 'kunde@example.com', vatId: 'DE136695976' })
const { id: _i, note: _n, eformat: _e, cc: _c, ...partner } = (await a.call('contacts')).find((x) => x.id === contactId)
const first = await invoice(a, contactId, partner); say('Rechnung', first.doc.number)
// Ein erfundenes Passwort. Der Zugang zeigt auf einen geschlossenen Anschluss auf diesem Rechner.
const m = await a.call('mail'); await a.call('mailSave', { ...m, smtp: { ...m.smtp, host: '127.0.0.1', port: 9, user: 'u' } }, { smtp: `t${Date.now()}` })
const password = async () => (await a.raw('mailTestSmtp', await a.call('mail'))).error?.code
need(await password() === 'mail_connect', 'Das gespeicherte Passwort ist lesbar')

ps('Add-AppxPackage -Path $env:NR_PACK', { NR_PACK: pack })
family = ps("(Get-AppxPackage | Where-Object { $_.Name -eq ([xml](Get-Content release/store/AppxManifest.xml)).Package.Identity.Name }).PackageFamilyName"); need(!!family, `Paket installiert: ${family}`)
launch(); await wait(10_000)
need(!existsSync(home), 'Solange die bisherige Version läuft, wird nichts übernommen')
ps("Get-Process Neu-Rechnung | Where-Object { $_.Path -like '*WindowsApps*' } | Stop-Process -Force")
await a.close(); const before = digest(join(old, 'Daten'))

a = await packaged(); await a.shot('1-aus-dem-paket')
let s = await a.call('state')
need(s.dataDir === join(home, 'Daten'), `Die Store-Version nutzt ${home}`); need(s.company?.name === 'Prüfstand GmbH', 'Die Firma ist da')
need(JSON.stringify(await a.call('doc', first.id)) === JSON.stringify(first.doc), 'Die festgeschriebene Rechnung ist unverändert'); need((await a.call('verify')).ok, 'Das Protokoll ist unversehrt')
need(await password() === 'mail_connect', 'Das gespeicherte Passwort ist auch hier lesbar')
need((await a.call('updateCheck')).mode === 'store', 'Updates kommen aus dem Store'); await a.show('#/settings/about'); await a.shot('2-updates')
const second = await invoice(a, contactId, partner); need(second.doc.number !== first.doc.number, `Nächste Nummer: ${second.doc.number}`)
await a.show(`#/doc/${second.id}`); await a.shot('3-rechnung'); await a.close()
need(digest(join(old, 'Daten')) === before, 'Die bisherigen Daten sind unberührt')
const hidden = join(process.env.LOCALAPPDATA, 'Packages', family, 'LocalCache', 'Roaming', 'Neu-Rechnung'); need(!existsSync(join(hidden, 'Daten')), 'Windows hat keine Rechnungen umgeleitet')

a = await setup(); s = await a.call('state'); need(s.dataDir === join(home, 'Daten'), 'Das eingerichtete Programm nutzt jetzt denselben Ordner')
const third = await invoice(a, contactId, partner); need(new Set([first, second, third].map((x) => x.doc.number)).size === 3, `Keine Nummer doppelt: ${third.doc.number}`); await a.close()

ps(`Get-AppxPackage | Where-Object PackageFamilyName -eq '${family}' | Remove-AppxPackage`)
need(!ps(`(Get-AppxPackage | Where-Object PackageFamilyName -eq '${family}').Name`), 'Paket deinstalliert')
a = await setup(); for (const x of [first, second, third]) need((await a.call('doc', x.id)).number === x.doc.number, `Nach dem Deinstallieren noch da: ${x.doc.number}`)
need((await a.call('verify')).ok, 'Das Protokoll ist unversehrt'); await a.close(); say('FERTIG'); process.exit(0)
