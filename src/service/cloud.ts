/**
 * Verschlüsselte Sicherung in der Cloud. Ab Werk aus. Jede Sicherung wird auf diesem Rechner verschlüsselt.
 * Den Schlüssel bekommt der Nutzer in einer Rettungsdatei; ohne sie wäre die Sicherung nach einem Defekt wertlos.
 */
import { randomBytes } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decryptFile, encryptFile, keyId, newKey, readKey } from '../cloud/crypt.ts'
import { CLOUD_PRESETS, OTHER } from '../cloud/presets.ts'
import { findSyncFolders, folderStore, guessRegion, readEndpoint, S3, SYNC_LABELS, type Store, type SyncFolder } from '../cloud/store.ts'
import { localToday } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import type { App } from './app.ts'
import { safeName } from './zip.ts'

export interface CloudInput { provider: string; region?: string | null; endpoint?: string | null; bucket?: string | null; accessKey?: string | null; secret?: string | null }
interface Target { provider: string; region?: string; endpoint?: string; bucket?: string; accessKey?: string }
interface Access extends Target { secret?: string; key: string }
interface Config extends Target { keyId: string; rescued: boolean; since: string; lastOk?: string; lastSize?: number; lastError?: { code: string; detail?: string } }
export interface CloudBackup { key: string; at: string; size: number }
export interface CloudState {
  providers: { id: string; label: string; help?: string; regions: { id: string; label: string }[] }[]
  folders: SyncFolder[]
  active: (Pick<Config, 'rescued' | 'lastOk' | 'lastSize' | 'lastError'> & { provider: string; label: string; place: string }) | null
}
/** Für den Hinweis auf der Startseite */
export type CloudNotice = { kind: 'rescue' } | { kind: 'late'; days: number } | null

const FILE = /^neu-rechnung-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)Z\.nrcloud$/, DAY = 86_400_000
const found = new WeakMap<App, Access>(), running = new WeakMap<App, Promise<unknown>>()
const folders = (app: App) => app.opt.syncFolders?.() ?? findSyncFolders()
const config = (app: App) => app.setting<Config>('cloud')
const text = (v: string | null | undefined) => v?.trim() || undefined
/** Zeitpunkt einer Sicherung aus ihrem Namen; fremde Dateien ergeben null. */
const stamp = (key: string) => { const m = FILE.exec(key.split('/').pop()!); return m ? `${m[1]}T${m[2]}:${m[3]}:${m[4]}Z` : null }

function target(app: App, i: CloudInput): Target {
  if (folders(app).some((f) => f.id === i.provider)) return { provider: i.provider }
  const p = CLOUD_PRESETS.find((x) => x.id === i.provider), accessKey = text(i.accessKey), bucket = text(i.bucket)
  if (p) { const r = p.regions.find((x) => x.id === i.region) ?? p.regions[0]; return { provider: p.id, region: r.id, endpoint: r.endpoint, bucket, accessKey } }
  if (i.provider !== OTHER) throw new AppError('cloud_folder_missing', SYNC_LABELS[i.provider.replace(/-\d+$/, '')] ?? i.provider)
  const endpoint = readEndpoint(i.endpoint ?? '')
  return { provider: OTHER, region: text(i.region) ?? guessRegion(endpoint), endpoint, bucket, accessKey }
}
function s3(app: App, a: Target & { secret?: string }): S3 {
  if (!a.accessKey || !a.secret) throw new AppError('cloud_keys_missing')
  return new S3({ endpoint: a.endpoint!, region: a.region!, accessKey: a.accessKey, secret: a.secret, constraint: CLOUD_PRESETS.find((p) => p.id === a.provider)?.constraint }, app.opt.fetch ?? ((u, i) => fetch(u, i)))
}
const folderDir = (app: App, id: string) => { const f = folders(app).find((x) => x.id === id); if (!f) throw new AppError('cloud_folder_missing', SYNC_LABELS[id.replace(/-\d+$/, '')] ?? id); return join(f.path, 'Neu-Rechnung') }
const store = (app: App, a: Target & { secret?: string }): Store => (a.endpoint ? s3(app, a).bucket(a.bucket!) : folderStore(folderDir(app, a.provider)))
async function access(app: App): Promise<Access> {
  const c = config(app), e = app.setting<string>('cloud_secrets')
  if (!c || !e) throw new AppError('cloud_off')
  // Nach einer Wiederherstellung auf einem anderen Rechner gilt der Schlüsselspeicher nicht mehr.
  try { return { ...c, ...(JSON.parse(await app.opt.secrets.decrypt(e)) as { secret?: string; key: string }) } } catch { throw new AppError('cloud_reenter') }
}
function save(app: App, a: Access, sealed: string, more: Partial<Config>): void {
  const { secret: _s, key, provider, region, endpoint, bucket, accessKey } = a
  app.db.tx(() => {
    app.setSetting('cloud', { provider, region, endpoint, bucket, accessKey, keyId: keyId(key), rescued: false, since: new Date().toISOString(), ...more } satisfies Config)
    app.setSetting('cloud_secrets', sealed); app.db.audit('update', 'cloud', null, { provider, bucket })
  })
}
const seal = (app: App, a: Access) => app.opt.secrets.encrypt(JSON.stringify({ secret: a.secret, key: a.key }))

export function cloudState(app: App): CloudState {
  const c = config(app), f = folders(app), p = c && CLOUD_PRESETS.find((x) => x.id === c.provider)
  return {
    providers: CLOUD_PRESETS.map(({ id, label, help, regions }) => ({ id, label, help, regions: regions.map(({ id: r, label: l }) => ({ id: r, label: l })) })), folders: f,
    active: c ? { provider: c.provider, rescued: c.rescued, lastOk: c.lastOk, lastSize: c.lastSize, lastError: c.lastError, label: p?.label ?? f.find((x) => x.id === c.provider)?.label ?? (c.endpoint ? new URL(c.endpoint).hostname : c.provider), place: p ? p.regions.find((r) => r.id === c.region)?.label ?? '' : f.find((x) => x.id === c.provider)?.path ?? '' } : null,
  }
}
export function cloudNotice(app: App): CloudNotice {
  const c = config(app)
  if (!c) return null
  if (!c.rescued) return { kind: 'rescue' }
  const days = Math.floor((Date.now() - Date.parse(c.lastOk ?? c.since)) / DAY)
  return days >= 3 ? { kind: 'late', days } : null
}

/** Prüft den Zugang, legt bei Bedarf den Speicherbereich an und merkt sich alles. Gesichert wird erst mit Rettungsdatei. */
export async function cloudConnect(app: App, i: CloudInput): Promise<CloudState> {
  const t = target(app, i), old = await access(app).catch(() => undefined), a: Access = { ...t, secret: t.endpoint ? text(i.secret) : undefined, key: old?.key ?? newKey() }, id = keyId(a.key)
  if (a.endpoint) {
    const c = s3(app, a)
    if (a.bucket) { try { await c.bucket(a.bucket).list(`${id}/`) } catch (e) { if ((e as AppError).code !== 'cloud_no_bucket') throw e; await c.create(a.bucket) } }
    else {
      const all = await c.buckets().catch((e: AppError) => { throw e.code === 'cloud_denied' ? new AppError('cloud_bucket_name') : e })
      // Einen eigenen, erreichbaren Speicherbereich weiterverwenden, sonst einen anlegen.
      for (const b of all.filter((x) => /^neu-rechnung-[0-9a-f]{10}$/.test(x))) if (await c.bucket(b).list(`${id}/`).then(() => true, () => false)) { a.bucket = b; break }
      if (!a.bucket) { const b = `neu-rechnung-${randomBytes(5).toString('hex')}`; await c.create(b).catch((e: AppError) => { throw e.code === 'cloud_denied' ? new AppError('cloud_bucket_name') : e }); a.bucket = b }
    }
    a.region = c.cfg.region
  }
  // Schreiben, Lesen und Löschen gleich jetzt probieren, nicht erst bei der ersten Sicherung.
  const at = store(app, a), tmp = work(app, 'probe')
  try {
    writeFileSync(tmp, 'ok')
    await at.put(`${id}/probe`, { file: tmp, size: 2, sha256: '2689367b205c16ce32ed4200942b8b8b1e262dfc70d9bc9fbc77c49699a4f1df' }); await at.get(`${id}/probe`, tmp); await at.del(`${id}/probe`)
  } finally { rmSync(tmp, { force: true }) }
  save(app, a, await seal(app, a), { rescued: false, ...(old ? { lastOk: config(app)?.lastOk, lastSize: config(app)?.lastSize } : {}) })
  return cloudState(app)
}
export function cloudOff(app: App): void { app.db.tx(() => { app.db.run("DELETE FROM settings WHERE key IN ('cloud', 'cloud_secrets')"); app.db.audit('delete', 'cloud', null, {}) }) }

// ---- Rettungsdatei ----
const RESCUE = {
  de: { t: 'Neu-Rechnung: Rettungsdatei für die Cloud-Sicherung', d: 'Erstellt am {d} für {c}', b: ['So holen Sie Ihre Daten auf einen neuen Rechner:', '1. Neu-Rechnung installieren und öffnen.', '2. Auf „Ich habe eine Sicherung“ und dann auf „Aus der Cloud“ klicken.', '3. Diese Datei auswählen.'], w: ['WICHTIG: Wer diese Datei hat, kann Ihre Daten lesen. Ohne sie kann niemand die Sicherung öffnen, auch der Anbieter nicht.', 'Bewahren Sie sie getrennt vom Rechner auf, zum Beispiel auf einem USB-Stick oder ausgedruckt.'], f: ['Anbieter', 'Speicherbereich (Bucket)', 'Zugangsschlüssel (Access Key)', 'Wiederherstellungsschlüssel'], m: 'Für das Programm, bitte nicht ändern:' },
  tr: { t: 'Neu-Rechnung: Bulut yedeği için kurtarma dosyası', d: '{c} için {d} tarihinde oluşturuldu', b: ['Verilerinizi yeni bir bilgisayara şöyle alırsınız:', '1. Neu-Rechnung programını kurup açın.', '2. „Yedeğim var“, ardından „Buluttan“ seçeneğine tıklayın.', '3. Bu dosyayı seçin.'], w: ['ÖNEMLİ: Bu dosya kimdeyse verilerinizi okuyabilir. Dosya olmadan yedeği kimse açamaz, sağlayıcı da açamaz.', 'Bilgisayardan ayrı bir yerde saklayın, örneğin USB bellekte veya kâğıda basılı olarak.'], f: ['Sağlayıcı', 'Depolama alanı (Bucket)', 'Erişim anahtarı (Access Key)', 'Kurtarma anahtarı'], m: 'Program için, lütfen değiştirmeyin:' },
  en: { t: 'Neu-Rechnung: recovery file for the cloud backup', d: 'Created on {d} for {c}', b: ['How to get your data onto a new computer:', '1. Install and open Neu-Rechnung.', '2. Click “I have a backup”, then “From the cloud”.', '3. Choose this file.'], w: ['IMPORTANT: Anyone who has this file can read your data. Without it nobody can open the backup, not even the provider.', 'Keep it away from this computer, for example on a USB stick or printed out.'], f: ['Provider', 'Bucket', 'Access key', 'Recovery key'], m: 'For the program, please do not change:' },
}
export async function rescueFile(app: App): Promise<{ name: string; bytes: Uint8Array }> {
  const a = await access(app), s = cloudState(app).active!, l = app.prefs().uiLanguage, x = RESCUE[l], day = new Intl.DateTimeFormat({ de: 'de-DE', tr: 'tr-TR', en: 'en-GB' }[l], { dateStyle: 'long' }).format(new Date())
  const rows = [[x.f[0], [s.label, s.place].filter(Boolean).join(', ')], ...(a.endpoint ? [[x.f[1], a.bucket!], [x.f[2], a.accessKey!]] : []), [x.f[3], a.key]]
  const code = Buffer.from(JSON.stringify({ v: 1, provider: a.provider, region: a.region, endpoint: a.endpoint, bucket: a.bucket, accessKey: a.accessKey, secret: a.secret, key: a.key })).toString('base64url')
  const lines = [x.t, x.d.replace('{d}', day).replace('{c}', app.company().name), '', ...x.b, '', ...x.w, '', ...rows.map(([k, v]) => `${k}: ${v}`), '', x.m, `NR1:${code}`, '']
  const own = app.opt.tag ? ` ${safeName(app.company().name)}` : ''
  return { name: { de: `Neu-Rechnung Rettungsdatei${own}.txt`, tr: `Neu-Rechnung kurtarma dosyası${own}.txt`, en: `Neu-Rechnung recovery file${own}.txt` }[l], bytes: new TextEncoder().encode(lines.join('\r\n')) }
}
export function rescueSaved(app: App): void { const c = config(app); if (c) app.setSetting('cloud', { ...c, rescued: true } satisfies Config) }
function readRescue(app: App, s: string): Access {
  try {
    const x = JSON.parse(Buffer.from(/NR1:([\w-]+)/.exec(s)![1], 'base64url').toString()) as Access & { v: number }
    if (x.v !== 1 || typeof x.provider !== 'string') throw new Error()
    // Führt eine neuere Programmversion den Standort nicht mehr, gilt die Adresse aus der Datei. Sie wird wie eine Eingabe geprüft.
    const listed = !x.endpoint || CLOUD_PRESETS.some((p) => p.id === x.provider && p.regions.some((q) => q.endpoint === x.endpoint))
    return { ...target(app, listed ? x : { ...x, provider: OTHER }), region: x.region, secret: x.secret, key: readKey(x.key) }
  } catch (e) { throw e instanceof AppError && e.code !== 'cloud_key_invalid' ? e : new AppError('cloud_rescue_invalid') }
}

// ---- Sichern ----
const work = (app: App, name: string) => { const d = join(app.opt.dataDir, 'backups'); mkdirSync(d, { recursive: true }); return join(d, `cloud-${name}.tmp`) }
/** Behält die fünf neuesten Stände, je Tag den letzten der jüngsten 14 Tage und je Monat den letzten von zwölf Monaten. */
export function outdated(keys: string[]): string[] {
  const own = keys.filter(stamp).sort().reverse(), days = new Map<string, string>(), months = new Map<string, string>()
  for (const k of own) { const at = stamp(k)!; if (!days.has(at.slice(0, 10))) days.set(at.slice(0, 10), k); if (!months.has(at.slice(0, 7))) months.set(at.slice(0, 7), k) }
  const keep = new Set([...own.slice(0, 5), ...[...days.values()].slice(0, 14), ...[...months.values()].slice(0, 12)])
  return own.filter((k) => !keep.has(k))
}
/** Sichern und Wiederherstellen laufen nacheinander, nie gleichzeitig. */
function queue<T>(app: App, job: () => Promise<T>): Promise<T> {
  const run = (running.get(app) ?? Promise.resolve()).then(job, job)
  running.set(app, run.catch(() => undefined))
  return run
}
export const cloudRun = (app: App): Promise<CloudBackup> => queue(app, () => backup(app))
async function backup(app: App): Promise<CloudBackup> {
  const c = config(app), plain = work(app, 'stand'), sealed = work(app, 'paket')
  if (!c) throw new AppError('cloud_off')
  if (!c.rescued) throw new AppError('cloud_rescue_first')
  const note = (x: Partial<Config>) => { const n = config(app); if (n) app.setSetting('cloud', { ...n, ...x } satisfies Config) }
  try {
    const a = await access(app), at = store(app, a), prefix = `${keyId(a.key)}/`, time = new Date().toISOString().slice(0, 19), key = `${prefix}neu-rechnung-${time.replaceAll(':', '-')}Z.nrcloud`
    await app.copySoon(plain)
    const u = await encryptFile(plain, sealed, a.key)
    await at.put(key, { file: sealed, ...u })
    const all = await at.list(prefix), mine = all.find((x) => x.key === key)
    if (mine?.size !== u.size) throw new AppError('cloud_failed', 'size')
    app.db.tx(() => { note({ lastOk: `${time}Z`, lastSize: u.size, lastError: undefined }); app.db.audit('backup', 'database', null, { cloud: a.provider }) })
    // Aufräumen ist Beiwerk: Klappt es nicht, ist die Sicherung trotzdem da.
    for (const old of outdated(all.map((x) => x.key))) await at.del(old).catch(() => undefined)
    return { key, at: `${time}Z`, size: u.size }
  } catch (e) {
    note({ lastError: e instanceof AppError ? { code: e.code, detail: typeof e.detail === 'string' ? e.detail : undefined } : { code: 'cloud_failed', detail: (e as Error).message } })
    throw e
  } finally { for (const f of [plain, sealed]) rmSync(f, { force: true }) }
}
/** Einmal am Tag, solange das Programm läuft. Fehler stehen in den Einstellungen und nach drei Tagen auf der Startseite. */
export async function cloudAuto(app: App): Promise<boolean> {
  const c = config(app)
  if (!c?.rescued || (c.lastOk && localToday(new Date(c.lastOk)) === localToday())) return false
  try { await cloudRun(app); return true } catch (e) { if (e instanceof AppError) return false; throw e }
}

// ---- Wiederherstellen ----
/** Sucht Sicherungen, entweder mit der Rettungsdatei oder mit Zugang und Wiederherstellungsschlüssel. */
export async function cloudFind(app: App, from: { rescue: string } | (CloudInput & { key: string }) | null): Promise<CloudBackup[]> {
  const a: Access = !from ? await access(app) : 'rescue' in from ? readRescue(app, from.rescue) : { ...target(app, from), secret: text(from.secret), key: readKey(from.key) }
  const prefix = `${keyId(a.key)}/`
  let list: { key: string; size: number }[] = []
  if (a.endpoint && !a.bucket) {
    const c = s3(app, a), all = await c.buckets().catch((e: AppError) => { throw e.code === 'cloud_denied' ? new AppError('cloud_bucket_name') : e })
    for (const b of all.filter((x) => x.startsWith('neu-rechnung-'))) { list = await c.bucket(b).list(prefix).catch(() => []); if (list.length) { a.bucket = b; break } }
  } else list = await store(app, a).list(prefix)
  const out = list.flatMap((x) => { const at = stamp(x.key); return at ? [{ key: x.key, at, size: x.size }] : [] }).sort((x, y) => (x.at < y.at ? 1 : -1))
  if (!out.length) throw new AppError('cloud_none')
  found.set(app, a)
  return out
}
export const cloudRestore = (app: App, key: string): Promise<string> => queue(app, () => restore(app, key))
async function restore(app: App, key: string): Promise<string> {
  const a = found.get(app)
  if (!a || !stamp(key) || !key.startsWith(`${keyId(a.key)}/`)) throw new AppError('cloud_none')
  const sealed = work(app, 'paket'), plain = work(app, 'stand')
  try {
    await store(app, a).get(key, sealed)
    await decryptFile(sealed, plain, a.key)
    // Ohne Schlüsselspeicher (manche Linux-Rechner) bleibt die Cloud-Sicherung danach aus.
    const keep = await seal(app, a).catch(() => undefined), safety = (await app.opt.heavy?.idle(), app.restore(plain))
    if (keep) save(app, a, keep, { rescued: true, lastOk: stamp(key)! }); else cloudOff(app)
    return safety
  } finally { for (const f of [plain, sealed]) rmSync(f, { force: true }) }
}
/** Nach dem Umzug auf einen anderen Rechner: Zugang aus der Rettungsdatei neu hinterlegen. */
export async function cloudRelink(app: App, rescue: string): Promise<CloudState> {
  const a = readRescue(app, rescue)
  await store(app, a).list(`${keyId(a.key)}/`)
  save(app, a, await seal(app, a), { rescued: true, lastOk: config(app)?.lastOk, lastSize: config(app)?.lastSize })
  return cloudState(app)
}
