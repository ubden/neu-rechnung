/** Hauptprozess: Fenster, Dialoge, Schlüsselspeicher und die Brücke zum Dienst. */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, normalize, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, protocol, safeStorage, screen, session, shell, utilityProcess, type FileFilter, type MenuItemConstructorOptions } from 'electron'
import { AppError } from '../core/errors.ts'
import { printRaw } from '../devices/raw.ts'
import { ericEnv, ericHost, type StartProc } from '../elster/eric.ts'
import { toApiError, type Host } from '../service/api.ts'
import { cloudAuto } from '../service/cloud.ts'
import { checkAuto, watch } from '../service/watch.ts'
import type { AppOptions } from '../service/app.ts'
import { Companies } from '../service/companies.ts'
import { ValidatorClient } from '../validation/client.ts'
import { InUse, place, type Place } from './folder.ts'
import { cleanUp, Updates, type Engine } from './update.ts'

const ORIGIN = 'neu://app/'
const arg = (name: string) => app.commandLine.getSwitchValue(name) || undefined
// Eigener Datenordner, etwa auf einem verschlüsselten Laufwerk: Neu-Rechnung.exe --daten="E:\Rechnungen"
const custom = arg('daten')
/** Aus dem Microsoft Store. Dort kommen auch die Updates her. */
const store = process.windowsStore === true
// Läuft vor allem anderen, weil Chromium den Ordner beim Start liest.
function locate(): Place {
  if (custom) { mkdirSync(custom, { recursive: true }); const program = join(custom, 'Programm'); app.setPath('userData', program); return { program, data: custom, late: false } }
  const old = app.getPath('userData')
  if (process.platform !== 'win32') return { program: old, data: join(old, 'Daten'), late: false }
  for (let left = 3; ; left--) {
    try { const p = place({ home: app.getPath('home'), old, store }); if (p.program !== old) app.setPath('userData', p.program); return p }
    catch (e) {
      const busy = e instanceof InUse
      dialog.showErrorBox('Neu-Rechnung', busy
        ? 'Die bisherige Version von Neu-Rechnung ist noch geöffnet. Bitte schließen Sie sie und klicken Sie dann auf OK. Ihre Daten werden danach übernommen.\n\nNeu-Rechnung’un önceki sürümü hâlâ açık. Lütfen kapatın, sonra Tamam’a tıklayın. Verileriniz ardından aktarılır.\n\nThe previous version of Neu-Rechnung is still open. Please close it, then click OK. Your data is taken over afterwards.'
        : `Ihre Daten ließen sich nicht übernehmen. Sie sind unverändert. / Verileriniz aktarılamadı, olduğu gibi duruyor. / Your data could not be taken over. It is unchanged.\n\n${old}\n\n${(e as Error).message}`)
      if (!busy || !left) process.exit(1)
    }
  }
}
const folder = locate()
// Nachgebaute TSE auf diesem Rechner, nur zum Testen. Ihre Belege tragen immer den Aufdruck „Testbeleg“.
const tseUrl = /^http:\/\/127\.0\.0\.1:\d+$/.exec(arg('tse') ?? '')?.[0]
// Nachgebaute Geräte auf diesem Rechner, nur zum Testen: --geraete=zvt:20007,epson:8009,sumup:5195
const devices = arg('geraete') ? Object.fromEntries(arg('geraete')!.split(',').flatMap((x): [string, unknown][] => { const m = /^(zvt|epson|sumup):(\d{1,5})$/.exec(x); return m ? [[m[1], m[1] === 'sumup' ? `http://127.0.0.1:${m[2]}` : [Number(m[2])]]] : [] }).concat([['lan', false]])) as AppOptions['devices'] : undefined
// Nachgebaute Onlineshops auf diesem Rechner, nur zum Testen: --shops=shopify:5190,amazon:5191
const shops = arg('shops') ? Object.fromEntries(arg('shops')!.split(',').flatMap((x) => { const m = /^(shopify|amazon):(\d{1,5})$/.exec(x); return m ? [[m[1], `http://127.0.0.1:${m[2]}`]] : [] })) as AppOptions['shops'] : undefined
// Nachgebaute Bank auf diesem Rechner, nur zum Testen und nur mit eigenem Datenordner: --bank=5199
const bankUrl = custom && /^\d{1,5}$/.test(arg('bank') ?? '') ? `http://127.0.0.1:${arg('bank')}/fints` : undefined
// Nachgebaute Quelle für Updates auf diesem Rechner, nur zum Testen und nur mit eigenem Datenordner: --update=5189
const updateUrl = custom && /^\d{1,5}$/.test(arg('update') ?? '') ? `http://127.0.0.1:${arg('update')}/` : undefined
// Datumsfelder zeigen so überall TT.MM.JJJJ. Das passt für Deutsch und Türkisch.
app.commandLine.appendSwitch('lang', 'de')
protocol.registerSchemesAsPrivileged([{ scheme: 'neu', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

const dataDir = folder.data
const here = import.meta.dirname, resources = app.isPackaged ? process.resourcesPath : join(here, '../../resources')
/** ERiC läuft in einem eigenen Prozess. Stürzt es ab, bleibt das Programm offen. */
const ericProc: StartProc = (work) => {
  const c = utilityProcess.fork(join(here, 'eric.mjs'), [], { cwd: work, env: ericEnv(work), stdio: 'ignore', serviceName: 'Neu-Rechnung ERiC' })
  return { send: (m) => { c.postMessage(m) }, hear: (fn) => { c.on('message', fn) }, gone: (fn) => { c.once('exit', fn) }, kill: () => { c.kill() } }
}
const log = (e: unknown) => {
  try {
    mkdirSync(dataDir, { recursive: true })
    const f = join(dataDir, 'fehler.log'), text = `${new Date().toISOString()} ${e instanceof Error ? e.stack : String(e)}\n`
    if ((statSync(f, { throwIfNoEntry: false })?.size ?? 0) > 1e6) writeFileSync(f, text); else appendFileSync(f, text)
  } catch { /* Protokoll ist Beiwerk */ }
}
process.on('uncaughtException', log)
process.on('unhandledRejection', log)

let win: BrowserWindow | undefined, service: Companies | undefined, updater: Updates | undefined
const L = (de: string, tr: string, en: string) => { try { const l = service?.app.prefs().uiLanguage; return l === 'tr' ? tr : l === 'en' ? en : de } catch { return de } }

const secrets = {
  async encrypt(s: string) {
    // Ohne Schlüsselbund würde Linux nur scheinbar verschlüsseln. Dann lieber gar nicht speichern.
    if (!(await safeStorage.isAsyncEncryptionAvailable()) || (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) throw new AppError('no_keyring')
    return (await safeStorage.encryptStringAsync(s)).toString('base64')
  },
  async decrypt(s: string) { return (await safeStorage.decryptStringAsync(Buffer.from(s, 'base64'))).result },
}

const filters = (kind: string): FileFilter[] => ({
  invoice: [{ name: L('Rechnungen', 'Faturalar', 'Invoices'), extensions: ['xml', 'pdf', 'eml'] }], backup: [{ name: L('Sicherung', 'Yedek', 'Backup'), extensions: ['nrbackup'] }],
  template: [{ name: L('Vorlage', 'Şablon', 'Template'), extensions: ['json'] }], image: [{ name: L('Bild', 'Resim', 'Image'), extensions: ['png', 'jpg', 'jpeg'] }],
  cert: [{ name: L('ELSTER-Zertifikat', 'ELSTER sertifikası', 'ELSTER certificate'), extensions: ['pfx', 'p12'] }],
  rescue: [{ name: L('Rettungsdatei', 'Kurtarma dosyası', 'Recovery file'), extensions: ['txt'] }],
}[kind] ?? [{ name: kind.toUpperCase(), extensions: [kind] }])
let lastDir: string | undefined
const pickSave = async (name: string) => {
  const r = await dialog.showSaveDialog(win!, { defaultPath: join(lastDir ?? app.getPath('documents'), name), filters: filters(extname(name).slice(1) || 'pdf') })
  if (r.canceled || !r.filePath) return null
  lastDir = join(r.filePath, '..')
  return r.filePath
}
/**
 * Druckt ein PDF in Originalgröße über ein unsichtbares Fenster mit eigener Sitzung. Die Datei liegt nur dafür kurz auf der Platte.
 * Aufträge laufen nacheinander, damit sich Etiketten und Belege nicht in die Quere kommen.
 */
const printDir = () => join(app.getPath('userData'), 'Druck')
async function printPdf(bytes: Uint8Array, o: { printer?: string; width: number; height: number }): Promise<boolean> {
  mkdirSync(printDir(), { recursive: true })
  const file = join(printDir(), `${Date.now()}.pdf`), s = session.fromPartition('druck')
  writeFileSync(file, bytes)
  s.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(file|chrome-extension|chrome|blob|data):/.test(d.url) }))
  const w = new BrowserWindow({ show: false, webPreferences: { session: s, sandbox: true, plugins: true } }), c = w.webContents
  try {
    // Der Betrachter meldet, wann alle Seiten bereit sind. Vorher käme leeres Papier heraus.
    const ready = new Promise<void>((ok) => { (c as unknown as NodeJS.EventEmitter).once('-pdf-ready-to-print', () => ok()); setTimeout(ok, 10_000) })
    await w.loadURL(pathToFileURL(file).href); await ready
    return await new Promise<boolean>((ok, bad) => c.print({ silent: !!o.printer, ...(o.printer ? { deviceName: o.printer } : {}), margins: { marginType: 'none' }, pageSize: { width: Math.round(o.width * 1000), height: Math.round(o.height * 1000) }, printBackground: true, scaleFactor: 100 }, (done, why) => { if (done) ok(true); else if (/cancel/i.test(why)) ok(false); else bad(new AppError('print_failed', why)) }))
  } finally { setTimeout(() => { if (!w.isDestroyed()) w.destroy(); rmSync(file, { force: true }) }, 4000) }
}
let printing: Promise<unknown> = Promise.resolve()
const host: Host = {
  printers: async () => (await win!.webContents.getPrintersAsync()).map((p) => ({ name: p.name, label: p.displayName || p.name, isDefault: !!(p as { isDefault?: boolean }).isDefault })),
  print: (bytes, o) => { const job = printing.then(() => printPdf(bytes, o)); printing = job.catch(() => undefined); return job },
  raw: (printer, bytes) => printRaw(printer, bytes),
  pickSave,
  saveFile: async (name, bytes) => { const p = await pickSave(name); if (p) writeFileSync(p, bytes); return p },
  pickOpen: async (kind) => { const r = await dialog.showOpenDialog(win!, { filters: filters(kind), properties: kind === 'invoice' ? ['openFile', 'multiSelections'] : ['openFile'] }); return r.canceled ? [] : r.filePaths },
  pickDir: async () => { const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0] },
  openExternal: (url) => shell.openExternal(url),
  showFolder: async (p) => { await shell.openPath(p) },
}
/**
 * Selbst installieren kann sich nur das eingerichtete Programm unter Windows und das AppImage. Eine entpackte Kopie würde sonst das Programm überschreiben,
 * das auf dem Rechner installiert ist. macOS verlangt dafür eine gekaufte Signatur. Dort weist das Programm nur auf die neue Version hin.
 */
function updates(): Updates {
  const config = join(process.resourcesPath, 'app-update.yml'), setup = process.platform === 'win32' ? existsSync(join(dirname(process.execPath), `Uninstall ${app.getName()}.exe`)) : process.platform === 'linux' && !!process.env.APPIMAGE
  if (app.isPackaged && setup) setTimeout(() => {
    const name = /^updaterCacheDirName:\s*'?([\w-]+)/m.exec(readFileSync(config, 'utf8'))?.[1], base = process.platform === 'win32' ? process.env.LOCALAPPDATA : process.env.XDG_CACHE_HOME ?? join(app.getPath('home'), '.cache')
    if (name && base) cleanUp(join(base, name), app.getVersion())
  }, 15_000).unref()
  return new Updates({
    mode: store ? 'store' : !app.isPackaged || !existsSync(config) ? 'none' : setup ? 'auto' : 'notify',
    // Nach dem Neustart fehlt der eigene Datenordner. Dann startet lieber der Nutzer selbst.
    restart: !custom, version: app.getVersion(), file: join(app.getPath('userData'), 'update.json'), log,
    quit: () => app.quit(),
    engine: async () => {
      const { default: { autoUpdater: u } } = await import('electron-updater')
      u.logger = null; u.disableDifferentialDownload = true
      // electron-updater schickt sonst eine dauerhafte Kennung mit.
      u.requestHeaders = { 'x-user-staging-id': '' }
      if (updateUrl) u.setFeedURL({ provider: 'generic', url: updateUrl })
      return u as unknown as Engine
    },
  })
}

/** Liefert nur Dateien der eigenen Oberfläche aus. */
function serveUi(): void {
  const root = join(here, '../ui')
  protocol.handle('neu', async (req) => {
    const u = new URL(req.url), file = normalize(join(root, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname)))
    if (u.host !== 'app' || !file.startsWith(root + sep)) return new Response(null, { status: 404 })
    return net.fetch(pathToFileURL(file).href)
  })
}
/** Die Oberfläche braucht kein Netz. Nur E-Mail und Cloud-Sicherung im Hauptprozess verbinden sich nach außen. */
function lockDown(): void {
  const s = session.defaultSession
  s.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(neu|blob|data|devtools|file):/.test(d.url) }))
  s.setPermissionRequestHandler((_w, permission, cb) => cb(permission === 'clipboard-sanitized-write'))
  s.setPermissionCheckHandler((_w, permission) => permission === 'clipboard-sanitized-write')
  app.on('web-contents-created', (_e, w) => {
    w.setWindowOpenHandler(() => ({ action: 'deny' }))
    w.on('will-navigate', (e) => { if (!e.url.startsWith(ORIGIN)) e.preventDefault() })
    w.on('will-attach-webview', (e) => e.preventDefault())
  })
}
function bridge(): void {
  ipcMain.handle('neu', async (e, name: unknown, args: unknown) => {
    // Jeder Aufruf gilt für die Firma, die in diesem Moment offen ist.
    const api = service!.api as unknown as Record<string, (...a: unknown[]) => unknown>
    if (!e.senderFrame?.url.startsWith(ORIGIN) || typeof name !== 'string' || !Object.hasOwn(api, name) || !Array.isArray(args)) return { ok: false, error: { code: 'unexpected', detail: 'blocked' } }
    try { return { ok: true, value: await api[name](...args) } }
    catch (x) { if (!(x instanceof AppError)) log(x); return { ok: false, error: toApiError(x) } }
  })
}

interface WinState { width: number; height: number; x?: number; y?: number; max?: boolean }
const stateFile = () => join(app.getPath('userData'), 'fenster.json')
function loadState(): WinState {
  const def = { width: 1360, height: 860 }
  try {
    const s = JSON.parse(readFileSync(stateFile(), 'utf8')) as WinState
    const visible = s.x !== undefined && screen.getAllDisplays().some(({ workArea: a }) => s.x! + 100 > a.x && s.x! + 100 < a.x + a.width && s.y! >= a.y - 10 && s.y! < a.y + a.height - 60)
    return { ...def, ...s, ...(visible ? {} : { x: undefined, y: undefined }) }
  } catch { return def }
}
function menu(): void {
  // Unter macOS hängen Kopieren, Einfügen und Beenden am Menü. Windows und Linux brauchen keins.
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null)
}
let leaving = false
function open(): void {
  const st = loadState(), area = screen.getPrimaryDisplay().workAreaSize, theme = service!.app.prefs().theme, dark = theme === 'dark' || (theme !== 'light' && nativeTheme.shouldUseDarkColors)
  win = new BrowserWindow({
    ...st, width: Math.min(st.width, area.width), height: Math.min(st.height, area.height), minWidth: 900, minHeight: 600, show: false, title: 'Neu-Rechnung', backgroundColor: dark ? '#121715' : '#eef1ef',
    ...(process.platform === 'linux' ? { icon: join(resources, 'icon.png') } : {}),
    webPreferences: { preload: join(here, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  })
  const w = win, c = w.webContents
  if (st.max) w.maximize()
  w.once('ready-to-show', () => { w.show(); console.log(`bereit ${Math.round(process.uptime() * 1000)} ms`) })
  // Vor dem Schließen den offenen Entwurf sichern.
  let flushed = false
  w.on('close', (e) => {
    try { writeFileSync(stateFile(), JSON.stringify({ ...w.getNormalBounds(), max: w.isMaximized() })) } catch (x) { log(x) }
    if (flushed || c.isDestroyed() || c.isCrashed()) return
    e.preventDefault()
    const done = () => { if (flushed) return; flushed = true; clearTimeout(timer); ipcMain.removeListener('neu-flushed', done); w.close() }
    const timer = setTimeout(done, 2500)
    ipcMain.on('neu-flushed', done)
    c.send('neu-flush')
  })
  // Das Sichern hält auch das Beenden an. Unter macOS bliebe das Programm sonst nach ⌘Q ohne Fenster offen.
  w.on('closed', () => { win = undefined; if (leaving) app.quit() })
  c.on('render-process-gone', (_e, d) => { log(`Oberfläche beendet: ${d.reason}`); if (d.reason !== 'clean-exit' && !w.isDestroyed()) c.reload() })
  c.on('before-input-event', (e, k) => {
    if (k.type !== 'keyDown') return
    if (k.key === 'F12' && !app.isPackaged) { c.openDevTools({ mode: 'detach' }); return }
    if (!(k.control || k.meta)) return
    const z = k.key === '0' ? 0 : k.key === '+' || k.key === '=' ? c.getZoomLevel() + 0.5 : k.key === '-' ? c.getZoomLevel() - 0.5 : undefined
    if (z !== undefined) { e.preventDefault(); c.setZoomLevel(Math.max(-2, Math.min(4, z))) }
  })
  c.on('context-menu', (_e, p) => {
    const items: MenuItemConstructorOptions[] = p.isEditable
      ? [{ role: 'cut', label: L('Ausschneiden', 'Kes', 'Cut'), enabled: p.editFlags.canCut }, { role: 'copy', label: L('Kopieren', 'Kopyala', 'Copy'), enabled: p.editFlags.canCopy }, { role: 'paste', label: L('Einfügen', 'Yapıştır', 'Paste'), enabled: p.editFlags.canPaste }, { type: 'separator' }, { role: 'selectAll', label: L('Alles markieren', 'Tümünü seç', 'Select all') }]
      : p.selectionText.trim() ? [{ role: 'copy', label: L('Kopieren', 'Kopyala', 'Copy') }] : []
    if (items.length) Menu.buildFromTemplate(items).popup({ window: w })
  })
  void w.loadURL(`${ORIGIN}index.html`)
}
const backup = () => { try { for (const a of service?.all() ?? []) try { a.autoBackup() } catch (e) { log(e) } } catch (e) { log(e) } }
/** Vor der Sicherung: Passt die Datenbank zum letzten bekannten Stand, und stimmt die Uhr? */
const look = () => { try { for (const a of service?.all() ?? []) try { watch(a) } catch (e) { log(e) } } catch (e) { log(e) } }
/** Wöchentliche Prüfung aller Belege, eine Firma nach der anderen */
const check = async () => { try { for (const a of service?.all() ?? []) await checkAuto(a) } catch (e) { log(e) } }
const cloud = () => { try { for (const a of service?.all() ?? []) void cloudAuto(a).catch(log) } catch (e) { log(e) } }

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus() } })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
  app.on('before-quit', () => { leaving = true })
  app.on('activate', () => { if (!win && service) open() })
  app.on('will-quit', () => { try { service?.close() } catch { /* schon geschlossen */ } service = undefined; try { updater?.finish() } catch (e) { log(e) } })
  void app.whenReady().then(() => {
    // Im Store vergibt Windows die Kennung selbst.
    if (!store) app.setAppUserModelId('de.neurechnung.app')
    const validator = new ValidatorClient(pathToFileURL(join(here, 'validator.mjs')), { rulesDir: join(resources, 'rules') })
    try {
      mkdirSync(dataDir, { recursive: true })
      host.updates = updater = updates()
      service = new Companies({ dataDir, fontsDir: join(resources, 'fonts'), validate: (b, n) => validator.validate(b, n), secrets, tseUrl, devices, shops, bankUrl, elster: ericHost(ericProc), fetch: (u, i) => session.fromPartition('cloud', { cache: false }).fetch(u, i) }, host)
    } catch (e) {
      log(e)
      const newer = e instanceof AppError && e.code === 'db_newer'
      dialog.showErrorBox('Neu-Rechnung', newer
        ? 'Diese Daten stammen aus einer neueren Programmversion. Bitte installieren Sie die aktuelle Version.\n\nBu veriler daha yeni bir sürümden. Lütfen güncel sürümü kurun.'
        : `Die Daten lassen sich nicht öffnen. / Veriler açılamadı.\n\n${dataDir}\n\n${(e as Error).message}`)
      return app.quit()
    }
    rmSync(printDir(), { recursive: true, force: true })
    menu(); lockDown(); serveUi(); bridge(); open()
    // Die Regeln laden erst, wenn das Fenster steht. So öffnet das Programm schneller.
    win!.once('show', () => setTimeout(() => { validator.start(); look(); backup(); updater?.start(); setTimeout(cloud, 10_000); setTimeout(() => void check(), 60_000) }, 400))
    if (folder.late) win!.once('show', () => void dialog.showMessageBox(win!, { type: 'warning', title: 'Neu-Rechnung', message: L('Mit der bisherigen Version wurde weitergearbeitet', 'Önceki sürümle çalışmaya devam edilmiş', 'The previous version was still in use'), detail: L(
      'Was dort nach dem Umzug eingegeben wurde, fehlt hier. Arbeiten Sie nur noch mit dieser Version, sonst entstehen doppelte Rechnungsnummern. Am besten deinstallieren Sie die bisherige Version in den Windows-Einstellungen.',
      'Taşımadan sonra orada girilenler burada yok. Yalnızca bu sürümle çalışın, yoksa aynı fatura numarası iki kez verilir. En iyisi önceki sürümü Windows ayarlarından kaldırın.',
      'What was entered there after the move is missing here. Please work with this version only, otherwise invoice numbers are used twice. It is best to uninstall the previous version in the Windows settings.') }))
    setInterval(() => { look(); backup(); cloud(); void check() }, 3 * 3600_000).unref()
  })
}
