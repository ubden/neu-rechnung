import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { decryptFile, encryptFile, keyId, newKey, readKey } from '../src/cloud/crypt.ts'
import { CLOUD_PRESETS, splitKeys } from '../src/cloud/presets.ts'
import { findSyncFolders, guessRegion, readEndpoint, sign } from '../src/cloud/store.ts'
import { AppError } from '../src/core/errors.ts'
import { createApi, type Host } from '../src/service/api.ts'
import type { App } from '../src/service/app.ts'
import { cloudAuto, cloudConnect, cloudFind, cloudNotice, cloudOff, cloudRelink, cloudRestore, cloudRun, cloudState, outdated, rescueFile, rescueSaved } from '../src/service/cloud.ts'
import { fakeS3, type FakeS3 } from './fake-s3.ts'
import { newApp, tempDir } from './service-helpers.ts'

const code = async (p: Promise<unknown>) => p.then(() => 'ok', (e: AppError) => e.code)
const rescue = async (app: App) => new TextDecoder().decode((await rescueFile(app)).bytes)

describe('Unterschrift', () => {
  // Beispiele aus der Amazon-S3-Dokumentation „Signature Calculations for the Authorization Header“
  const c = { endpoint: '', region: 'us-east-1', accessKey: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' }, now = new Date('2013-05-24T00:00:00Z'), empty = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', host = 'https://examplebucket.s3.amazonaws.com'
  it.each([
    ['Datei lesen', 'GET', '/test.txt', { range: 'bytes=0-9' }, empty, 'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41'],
    ['Datei schreiben', 'PUT', '/test%24file.text', { date: 'Fri, 24 May 2013 00:00:00 GMT', 'x-amz-storage-class': 'REDUCED_REDUNDANCY' }, '44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072', '98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd'],
    ['Einstellung lesen', 'GET', '/?lifecycle', {}, empty, 'fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543'],
    ['Inhalt auflisten', 'GET', '/?max-keys=2&prefix=J', {}, empty, '34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7'],
  ])('entspricht dem Beispiel von AWS: %s', (_n, method, path, headers, hash, want) => {
    expect(sign(c, method, new URL(host + path), headers as Record<string, string>, hash, now).authorization).toContain(`Signature=${want}`)
  })
})

describe('Verschlüsselung', () => {
  it('stellt die Datei her und erkennt falschen Schlüssel, Änderung und Kürzung', async () => {
    const d = tempDir(), [a, b, x] = ['a', 'b', 'x'].map((n) => join(d, n)), key = newKey(), text = 'Müller GmbH, Rechnung RE-1 '.repeat(40_000)
    writeFileSync(a, text)
    const { size } = await encryptFile(a, b, key), sealed = readFileSync(b)
    expect(statSync(b).size).toBe(size); expect(size).toBeLessThan(text.length / 10); expect(sealed.includes('Müller')).toBe(false)
    await decryptFile(b, x, key); expect(readFileSync(x, 'utf8')).toBe(text)
    expect(await code(decryptFile(b, join(d, 'n1'), newKey()))).toBe('cloud_damaged')
    for (const at of [3, 12, 30, 60, sealed.length - 1]) { const m = Buffer.from(sealed); m[at] ^= 1; writeFileSync(b, m); expect(await code(decryptFile(b, join(d, 'n2'), key))).toBe('cloud_damaged') }
    writeFileSync(b, sealed.subarray(0, sealed.length - 20)); expect(await code(decryptFile(b, join(d, 'n3'), key))).toBe('cloud_damaged')
    writeFileSync(b, 'kurz'); expect(await code(decryptFile(b, join(d, 'n4'), key))).toBe('cloud_damaged')
    // Von misslungenen Versuchen bleibt nichts liegen.
    expect(readdirSync(d).sort()).toEqual(['a', 'b', 'x'])
  })
  it('liest einen abgetippten Schlüssel', () => {
    const k = newKey()
    expect(k).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/); expect(newKey()).not.toBe(k)
    expect(readKey(` ${k.toLowerCase().replaceAll('-', ' ')} `)).toBe(k); expect(readKey(k.replaceAll('0', 'O').replaceAll('1', 'l'))).toBe(k)
    expect(keyId(k)).toMatch(/^[0-9a-f]{12}$/); expect(() => readKey(k.slice(1))).toThrow('cloud_key_invalid'); expect(() => readKey(`${k.slice(1)}U`)).toThrow('cloud_key_invalid')
  })
})

describe('Kleinigkeiten, die Tippen sparen', () => {
  it('trennt gemeinsam eingefügte Schlüssel', () => {
    const a = 'A1B2C3D4E5F6G7H8I9J0', s = 'abcdefghij0123456789abcdefghij0123456789'
    for (const v of [`${a}\n${s}`, `Access Key: ${a}\nSecret Key: ${s}`, `${s} ${a}`, `access_key_id=${a}`.replace('access_key_id=', '') + `\t${s}`]) expect(splitKeys(v)).toEqual([a, s])
    expect(splitKeys(a)).toBeNull(); expect(splitKeys('')).toBeNull()
  })
  it('nimmt Adressen mit und ohne https, aber nichts Unverschlüsseltes', () => {
    expect(readEndpoint(' s3.example.com ')).toBe('https://s3.example.com'); expect(readEndpoint('https://s3.example.com/pfad')).toBe('https://s3.example.com')
    for (const v of ['http://s3.example.com', 'ftp://x', '', 'http://127.0.0.1.example.com']) expect(() => readEndpoint(v)).toThrow('cloud_endpoint')
    expect(guessRegion('https://s3.eu-central-003.backblazeb2.com')).toBe('eu-central-003'); expect(guessRegion('https://minio.example.com')).toBe('us-east-1')
  })
  it('führt nur Anbieter mit gesicherter Verbindung und Anleitung', () => {
    for (const p of CLOUD_PRESETS) { expect(p.help).toMatch(/^https:\/\//); expect(p.regions.length).toBeGreaterThan(0); for (const r of p.regions) expect(readEndpoint(r.endpoint)).toBe(r.endpoint) }
  })
  it('findet Ordner von Abgleichprogrammen', () => {
    const h = tempDir(), dir = (...p: string[]) => { const d = join(h, ...p); mkdirSync(d, { recursive: true }); return d }, box = dir('Anderswo', 'Dropbox')
    writeFileSync(join(dir('local', 'Dropbox'), 'info.json'), JSON.stringify({ personal: { path: box } })); dir('Nextcloud')
    const one = dir('OneDrive'), work = dir('OneDrive - Firma')
    expect(findSyncFolders(h, { OneDrive: work, OneDriveConsumer: one, OneDriveCommercial: work, LOCALAPPDATA: join(h, 'local') }).map((f) => [f.id, f.path])).toEqual([['onedrive-business', work], ['onedrive', one], ['dropbox', box], ['nextcloud', join(h, 'Nextcloud')]])
    expect(findSyncFolders(tempDir(), { OneDrive: 'C:/gibt/es/nicht' })).toEqual([])
  })
})

it('behält die fünf neuesten, 14 Tage und zwölf Monate, fremde Dateien bleiben unberührt', () => {
  const at = (d: Date, h = '08') => `k/neu-rechnung-${d.toISOString().slice(0, 10)}T${h}-00-00Z.nrcloud`, days = Array.from({ length: 500 }, (_, i) => new Date(Date.UTC(2026, 11, 24 - i)))
  const all = [...days.map((d) => at(d)), at(days[0], '17'), at(days[6], '17'), 'k/probe', 'k/urlaub.jpg'], gone = outdated(all), left = all.filter((k) => !gone.includes(k))
  for (const k of [at(days[0], '17'), at(days[0]), at(days[6], '17')]) expect(left).toContain(k); expect(left).not.toContain(at(days[6])); expect(left).toContain('k/urlaub.jpg')
  expect(left).toContain('k/neu-rechnung-2026-12-11T08-00-00Z.nrcloud'); expect(left).not.toContain('k/neu-rechnung-2026-12-10T08-00-00Z.nrcloud'); expect(left).toContain('k/neu-rechnung-2026-11-30T08-00-00Z.nrcloud'); expect(left).toContain('k/neu-rechnung-2026-01-31T08-00-00Z.nrcloud')
  expect(left.filter((k) => /nrcloud$/.test(k))).toHaveLength(14 + 1 + 11); expect(outdated(left)).toEqual([])
})

describe('Sicherung in einem S3-Speicher', () => {
  let s: FakeS3
  beforeAll(async () => { s = await fakeS3() })
  afterAll(() => s.close())
  const keys = () => ({ provider: 'other', endpoint: s.url, accessKey: s.accessKey, secret: s.secret })

  it('richtet ein, sichert verschlüsselt und stellt auf einem neuen Rechner mit einer Datei wieder her', async () => {
    const app = newApp(); app.saveContact({ name: 'Bäckerei Çelik', country: 'DE', vatId: 'DE136695976' } as never)
    expect(cloudNotice(app)).toBeNull(); expect(await cloudAuto(app)).toBe(false)
    // Der Standort war falsch geraten; der Speicher nennt den richtigen.
    const st = await cloudConnect(app, keys())
    expect(st.active).toMatchObject({ provider: 'other', rescued: false }); expect([...s.buckets.keys()]).toEqual([expect.stringMatching(/^neu-rechnung-[0-9a-f]{10}$/)]); expect([...s.buckets.values()][0].size).toBe(0)
    // Ohne Rettungsdatei läuft nichts.
    expect(await code(cloudRun(app))).toBe('cloud_rescue_first'); expect(cloudNotice(app)).toEqual({ kind: 'rescue' })
    const file = await rescue(app); rescueSaved(app)
    expect(file).toContain('Rettungsdatei'); expect(file).toContain(s.accessKey); expect(cloudNotice(app)).toBeNull()
    expect(await cloudAuto(app)).toBe(true); expect(await cloudAuto(app)).toBe(false)
    const [[, blob]] = [...s.buckets.values()][0]
    expect(blob.includes('SQLite')).toBe(false); expect(blob.includes('elik')).toBe(false); expect(blob.subarray(0, 8).toString()).toBe('NRCLOUD1')
    expect(cloudState(app).active).toMatchObject({ lastSize: blob.length, lastError: undefined })
    // Zugangsdaten stehen nur verschlüsselt in der Datenbank.
    const raw = JSON.stringify(app.db.all("SELECT value FROM settings WHERE key LIKE 'cloud%'")); expect(raw).not.toContain(s.secret); expect(raw).toContain('enc:')
    expect(readdirSync(join(app.opt.dataDir, 'backups'))).toEqual([])

    const neu = newApp({ setup: false }), list = await cloudFind(neu, { rescue: file })
    expect(list).toHaveLength(1); await cloudRestore(neu, list[0].key)
    expect(neu.state().setup).toBe(true); expect(neu.listContacts().map((c) => c.name)).toContain('Bäckerei Çelik')
    // Auf dem neuen Rechner geht es ohne weitere Eingabe weiter.
    expect(cloudState(neu).active).toMatchObject({ rescued: true }); await new Promise((ok) => setTimeout(ok, 1100)); await cloudRun(neu); expect(await cloudFind(neu, null)).toHaveLength(2)
    app.close(); neu.close()
  })
  it('findet Sicherungen auch ohne Rettungsdatei, aber nur mit dem richtigen Schlüssel', async () => {
    const app = newApp(); await cloudConnect(app, keys())
    const key = /Wiederherstellungsschlüssel: (\S+)/.exec(await rescue(app))![1]; rescueSaved(app); await cloudRun(app)
    const neu = newApp({ setup: false }), list = await cloudFind(neu, { ...keys(), key: key.toLowerCase() })
    expect(list).toHaveLength(1); expect(await code(cloudFind(neu, { ...keys(), key: newKey() }))).toBe('cloud_none')
    expect(await code(cloudRestore(neu, `${'0'.repeat(12)}/neu-rechnung-2026-01-01T00-00-00Z.nrcloud`))).toBe('cloud_none'); expect(await code(cloudRestore(newApp({ setup: false }), list[0].key))).toBe('cloud_none')
  })
  it('lässt den Stand unverändert, wenn die Sicherung beschädigt ist', async () => {
    const app = newApp(); await cloudConnect(app, keys()); rescueSaved(app); const { key } = await cloudRun(app), b = [...s.buckets.values()][0]
    app.saveContact({ name: 'Danach', country: 'DE' } as never); b.set(key, Buffer.concat([b.get(key)!.subarray(0, 200), Buffer.from('kaputt')]))
    await cloudFind(app, null); expect(await code(cloudRestore(app, key))).toBe('cloud_damaged')
    expect(app.listContacts().map((c) => c.name)).toContain('Danach'); expect(readdirSync(join(app.opt.dataDir, 'backups'))).toEqual([])
  })
  it('meldet verständlich, was fehlt', async () => {
    const app = newApp()
    expect(await code(cloudConnect(app, { ...keys(), accessKey: 'X'.repeat(20) }))).toBe('cloud_auth'); expect(await code(cloudConnect(app, { ...keys(), secret: 'x'.repeat(40) }))).toBe('cloud_auth')
    expect(await code(cloudConnect(app, { ...keys(), secret: '' }))).toBe('cloud_keys_missing'); expect(await code(cloudConnect(app, { ...keys(), endpoint: 'http://example.com' }))).toBe('cloud_endpoint')
    expect(await code(cloudConnect(app, { ...keys(), endpoint: 'http://127.0.0.1:9' }))).toBe('cloud_connect'); expect(await code(cloudConnect(app, { provider: 'onedrive' }))).toMatch(/cloud_folder_missing|ok/)
    s.listDenied = true; expect(await code(cloudConnect(app, keys()))).toBe('cloud_bucket_name')
    s.buckets.set('mein-bereich', new Map()); expect(await code(cloudConnect(app, { ...keys(), bucket: 'mein-bereich' }))).toBe('ok'); s.listDenied = false
    rescueSaved(app); s.fail = { status: 503, code: 'SlowDown' }; expect(await cloudAuto(app)).toBe(false); s.fail = undefined
    expect(cloudState(app).active!.lastError).toMatchObject({ code: 'cloud_failed' })
    // Nach drei Tagen ohne Erfolg steht es auf der Startseite.
    app.setSetting('cloud', { ...app.setting<object>('cloud'), since: new Date(Date.now() - 4 * 86_400_000).toISOString() }); expect(app.state().cloud).toEqual({ kind: 'late', days: 4 })
    expect(await cloudAuto(app)).toBe(true); expect(app.state().cloud).toBeNull(); expect(cloudState(app).active!.lastError).toBeUndefined()
  })
  it('legt den Speicherbereich so an, wie der Anbieter es verlangt', async () => {
    for (const k of ['needsLocation', 'refusesLocation'] as const) { const x = await fakeS3(); x[k] = true; expect(await code(cloudConnect(newApp(), { provider: 'other', endpoint: x.url, accessKey: x.accessKey, secret: x.secret }))).toBe('ok'); expect(x.buckets.size).toBe(1); await x.close() }
  })
  it('behält beim Wechsel des Zugangs den Schlüssel, verlangt aber eine neue Rettungsdatei', async () => {
    const app = newApp(); await cloudConnect(app, keys()); const id = app.setting<{ keyId: string }>('cloud')!.keyId; rescueSaved(app); await cloudRun(app)
    await cloudConnect(app, keys()); expect(app.setting('cloud')).toMatchObject({ keyId: id, rescued: false }); expect(cloudState(app).active!.lastOk).toBeTruthy()
    cloudOff(app); expect(cloudState(app).active).toBeNull(); expect(app.setting('cloud_secrets')).toBeUndefined(); expect([...s.buckets.values()].some((b) => [...b.keys()].some((k) => k.startsWith(id)))).toBe(true)
  })
  it('sichert und stellt nie gleichzeitig wieder her', async () => {
    const app = newApp(); await cloudConnect(app, keys()); rescueSaved(app); const { key } = await cloudRun(app); await cloudFind(app, null)
    app.saveContact({ name: 'Nach der Sicherung', country: 'DE' } as never)
    const all = await Promise.all([cloudRestore(app, key), cloudRun(app)]); expect(all[1].size).toBeGreaterThan(0)
    expect(app.listContacts().map((c) => c.name)).not.toContain('Nach der Sicherung'); expect(app.db.verify().problems ?? []).toEqual([])
  })
  it('öffnet eine alte Rettungsdatei auch, wenn der Anbieter nicht mehr in der Liste steht', async () => {
    const app = newApp(); await cloudConnect(app, keys()); const file = await rescue(app); rescueSaved(app); await cloudRun(app)
    const x = JSON.parse(Buffer.from(/NR1:(\S+)/.exec(file)![1], 'base64url').toString()), old = `NR1:${Buffer.from(JSON.stringify({ ...x, provider: 'frueher', region: s.region })).toString('base64url')}`
    expect(await cloudFind(newApp({ setup: false }), { rescue: old })).toHaveLength(1)
  })
  it('fragt nach einem Abriss der Verbindung einmal nach', async () => {
    const x = await fakeS3(), app = newApp(), to = { provider: 'other', endpoint: x.url, accessKey: x.accessKey, secret: x.secret }
    x.drop = 1; expect(await code(cloudConnect(app, to))).toBe('ok'); rescueSaved(app); x.log.length = 0; x.drop = 1; const { key } = await cloudRun(app)
    expect(x.log.filter((l) => l === 'Abriss')).toHaveLength(1); expect([...x.buckets.values()].some((b) => b.has(key))).toBe(true)
    x.log.length = 0; x.drop = 9; expect(await code(cloudRun(app))).toBe('cloud_connect'); expect(x.log).toEqual(['Abriss', 'Abriss']); await x.close()
  })
  it('verlangt nach einem Umzug nur die Rettungsdatei', async () => {
    const app = newApp(); await cloudConnect(app, keys()); const file = await rescue(app); rescueSaved(app); await cloudRun(app)
    const old = app.opt.secrets; app.opt.secrets = { ...old, decrypt: async () => { throw new Error('anderer Rechner') } }
    expect(await code(cloudRun(app))).toBe('cloud_reenter'); expect(cloudState(app).active!.lastError!.code).toBe('cloud_reenter')
    app.opt.secrets = old; app.setSetting('cloud_secrets', 'enc:kaputt')
    expect(await code(cloudRelink(app, 'irgendein Text'))).toBe('cloud_rescue_invalid'); expect(await code(cloudRelink(app, file.replace(/NR1:.{40}/, 'NR1:')))).toBe('cloud_rescue_invalid')
    await cloudRelink(app, file); expect(await code(cloudRun(app))).toBe('ok')
  })
})

describe('Sicherung im Ordner eines Abgleichprogramms', () => {
  it('braucht keine Schlüssel und legt nur Verschlüsseltes ab', async () => {
    const path = tempDir(), folders = () => [{ id: 'onedrive', label: 'OneDrive', path }], app = newApp(); app.opt.syncFolders = folders
    expect((await cloudConnect(app, { provider: 'onedrive' })).active).toMatchObject({ label: 'OneDrive', place: path }); const file = await rescue(app); rescueSaved(app); expect(file).not.toContain('Access Key')
    const { key } = await cloudRun(app), stored = readFileSync(join(path, 'Neu-Rechnung', key)); expect(stored.subarray(0, 8).toString()).toBe('NRCLOUD1')
    const neu = newApp({ setup: false }); neu.opt.syncFolders = () => []; expect(await code(cloudFind(neu, { rescue: file }))).toBe('cloud_folder_missing')
    neu.opt.syncFolders = folders; const [b] = await cloudFind(neu, { rescue: file }); await cloudRestore(neu, b.key); expect(neu.state().setup).toBe(true)
  })
  it('läuft über die Schnittstelle des Programms bis zur gespeicherten Rettungsdatei', async () => {
    const path = tempDir(), out = join(tempDir(), 'rettung.txt'), app = newApp(); app.opt.syncFolders = () => [{ id: 'dropbox', label: 'Dropbox', path }]
    let cancel = true
    const host = { saveFile: async (_n: string, b: Uint8Array) => { if (cancel) return null; writeFileSync(out, b); return out }, pickOpen: async () => [out] } as unknown as Host, api = createApi(app, host)
    await api.cloudConnect({ provider: 'dropbox' }); expect(await api.cloudRescue()).toBeNull(); expect(api.cloud().active!.rescued).toBe(false)
    cancel = false; expect(await api.cloudRescue()).toBe(out); expect(api.cloud().active!.rescued).toBe(true); await api.cloudRun(); expect(await api.cloudOpen()).toHaveLength(1)
  })
})
