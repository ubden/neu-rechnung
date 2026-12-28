/** Anmeldung, Sitzungen, Schutz vor fremden Seiten und Dateien auf dem Server */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Files } from '../src/server/files.ts'
import { closedAddress, guarded } from '../src/server/net.ts'
import { Brake, checkPassword, hashPassword, samePassword } from '../src/server/password.ts'
import { base32, codeAt, matchCode, newSecret, stepNow, unbase32 } from '../src/server/totp.ts'
import { keyFile, vault } from '../src/server/vault.ts'
import { company } from './helpers.ts'
import { PASSWORD, ready, serve, type Served } from './server-helpers.ts'
import { tempDir } from './service-helpers.ts'

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? String(e))

describe('Bausteine', () => {
  it('verschlüsselt gespeicherte Passwörter und erkennt fremde', async () => {
    const f = join(tempDir(), 'k'), v = vault(keyFile(f)), a = await v.encrypt('geheim ü'), b = await v.encrypt('geheim ü')
    expect(a).not.toBe(b); expect(a).not.toContain('geheim'); expect(await vault(keyFile(f)).decrypt(a)).toBe('geheim ü')
    await expect(vault(keyFile(join(tempDir(), 'k'))).decrypt(a)).rejects.toThrow()
    await expect(v.decrypt('enc:YQ==')).rejects.toThrow('foreign')
    const cut = Buffer.from(a.slice(5), 'base64'); cut[cut.length - 1] ^= 1; await expect(v.decrypt(`srv1:${cut.toString('base64')}`)).rejects.toThrow()
  })
  it('rechnet Codes wie im Standard', () => {
    // Prüfwerte aus RFC 6238, Anhang B
    const s = base32(Buffer.from('12345678901234567890'))
    expect(unbase32(s).toString()).toBe('12345678901234567890')
    for (const [t, c] of [[59, '287082'], [1111111109, '081804'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']] as const) expect(codeAt(s, Math.floor(t / 30))).toBe(c)
    const now = 1_800_000_000_000, step = stepNow(now)
    expect(matchCode(s, codeAt(s, step), 0, now)).toBe(step); expect(matchCode(s, codeAt(s, step - 1), 0, now)).toBe(step - 1)
    expect(matchCode(s, codeAt(s, step), step, now)).toBeNull(); expect(matchCode(s, codeAt(s, step - 3), 0, now)).toBeNull(); expect(matchCode(s, '12345', 0, now)).toBeNull()
    expect(newSecret()).toMatch(/^[A-Z2-7]{32}$/)
  })
  it('prüft Passwörter', async () => {
    const h = await hashPassword('Richtig und lang'); expect(h).toMatch(/^scrypt\$32768\$8\$3\$/)
    expect(await samePassword('Richtig und lang', h)).toBe(true); expect(await samePassword('richtig und lang', h)).toBe(false); expect(await samePassword('x', null)).toBe(false)
    const bad = (p: string) => { try { checkPassword(p, 'ina', 'Ina Haberland'); return 'ok' } catch (e) { return (e as { code: string }).code } }
    expect([bad('kurz'), bad('x'.repeat(201)), bad('aaaaaaaaaaaa'), bad('Passwort1234'), bad('Haberland12'), bad('blaue Treppe 9')]).toEqual(['pw_short', 'pw_long', 'pw_easy', 'pw_easy', 'pw_easy', 'ok'])
  })
  it('bremst Rateversuche immer stärker', () => {
    let t = 0; const b = new Brake(3, () => t)
    b.fail('a'); b.fail('a'); expect(b.wait('a')).toBe(0); b.fail('a'); expect(b.wait('a')).toBe(5); b.fail('a'); expect(b.wait('a')).toBe(10); expect(b.wait('b')).toBe(0)
    for (let i = 0; i < 20; i++) b.fail('a'); expect(b.wait('a')).toBe(900)
    t += 3_700_000; expect(b.wait('a')).toBe(0); b.fail('a'); expect(b.wait('a')).toBe(0); b.ok('a')
  })
  it('lässt niemanden über den Server nach innen greifen', async () => {
    expect(['127.0.0.1', '127.9.9.9', '::1', '::ffff:127.0.0.1', '169.254.169.254', '0.0.0.0', 'fe80::1', 'fd00:ec2::254'].filter((x) => !closedAddress(x))).toEqual([])
    expect(['8.8.8.8', '192.168.1.10', '10.0.0.5', '2a00::1'].filter(closedAddress)).toEqual([])
    let seen: RequestInit | undefined; const f = guarded((async (_u: unknown, i: RequestInit) => { seen = i; return new Response('ok') }) as typeof fetch)
    expect(await code(f('http://127.0.0.1:5432/'))).toBe('address_closed'); expect(await code(f('http://localhost/'))).toBe('address_closed'); expect(await code(f('http://[::1]/'))).toBe('address_closed'); expect(seen).toBeUndefined()
    await f('https://192.0.2.1/x', { redirect: 'follow' }); expect(seen!.redirect).toBe('error')
  })
  it('räumt abgeholte Dateien nach zehn Minuten weg', () => {
    let t = 0; const dir = tempDir(), f = new Files(dir, () => t), a = f.put('ich', '../../etc/pass<wd', new Uint8Array([1]))
    expect(a.name).toBe('pass_wd'); expect(a.path.startsWith(dir)).toBe(true); expect(f.find('du', a.token)).toBeUndefined(); expect(f.find('ich', a.token)?.name).toBe('pass_wd')
    t = 11 * 60_000; expect(f.find('ich', a.token)).toBeUndefined(); expect(readdirSync(dir)).toEqual([])
  })
})

describe('Einrichten und Anmelden', () => {
  let s: Served
  beforeAll(async () => { s = await serve() })
  afterAll(async () => { await s.stop() })
  it('legt das erste Konto nur mit dem Code aus dem Protokoll an', async () => {
    const c = s.client()
    expect(await c.auth('info')).toEqual({ setup: true, signedIn: false }); expect(await code(c.api('state'))).toBe('signed_out')
    expect(await code(c.auth('setup', { code: 'AAAA-BBBB-CCCC', name: 'Ina', login: 'ina', password: PASSWORD }))).toBe('setup_code')
    expect(await code(c.auth('setup', { code: s.staff.setupCode, name: 'Ina', login: 'ina', password: 'kurz' }))).toBe('pw_short')
    await c.auth('setup', { code: s.staff.setupCode!.toLowerCase().replaceAll('-', ' '), name: 'Ina Haber', login: 'Ina', password: PASSWORD })
    expect(await c.auth('info')).toEqual({ setup: false, signedIn: true })
    const st = await c.api<{ setup: boolean; me: { admin: boolean; role: string; login: string }; dataDir: string }>('state')
    expect(st).toMatchObject({ setup: false, dataDir: '', me: { admin: true, role: 'owner', login: 'ina' } })
    expect(await code(s.client().auth('setup', { code: s.staff.setupCode, name: 'X Y', login: 'xy', password: PASSWORD }))).toBe('setup_done')
    await c.api('companySave', company); expect(s.staff.firms()[0].name).toBe(company.name)
  })
  it('verrät nicht, ob es einen Namen gibt', async () => {
    const c = s.client(); expect(await code(c.auth('login', { login: 'ina', password: 'falsch-falsch' }))).toBe('login_wrong'); expect(await code(c.auth('login', { login: 'niemand', password: 'falsch-falsch' }))).toBe('login_wrong')
    await c.auth('login', { login: ' INA ', password: PASSWORD }); expect(c.cookie).toMatch(/^nr=[\w-]{43}$/)
  })
  it('sichert das Cookie und speichert nur dessen Prüfsumme', async () => {
    const r = await fetch(`${s.base}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: s.base }, body: JSON.stringify([{ login: 'ina', password: PASSWORD, keep: true }]) }), set = r.headers.get('set-cookie')!
    expect(set).toContain('HttpOnly'); expect(set).toContain('SameSite=Strict'); expect(set).toContain('Max-Age=2592000')
    expect(JSON.stringify(s.staff.sessions(s.staff.byLogin('ina')!.id))).not.toContain(set.slice(3, 46))
  })
  it('beendet Sitzungen beim Abmelden, aus der Ferne und beim Sperren', async () => {
    const a = s.client(), b = s.client()
    await a.auth('login', { login: 'ina', password: PASSWORD }); await b.auth('login', { login: 'ina', password: PASSWORD })
    const old = a.cookie; await a.auth('logout'); a.cookie = old; expect(await code(a.api('state'))).toBe('signed_out')
    await a.auth('login', { login: 'ina', password: PASSWORD }); const { sessions } = await a.auth<{ sessions: { id: string; current: boolean }[] }>('account')
    for (const x of sessions) if (!x.current) await a.auth('sessionEnd', x.id)
    expect(await code(b.api('state'))).toBe('signed_out'); expect(await code(a.api('state'))).toBe('ok')
    await b.auth('login', { login: 'ina', password: PASSWORD }); await a.auth('password', PASSWORD, 'noch-viel-laenger-8'); expect(await code(b.api('state'))).toBe('signed_out'); expect(await code(a.api('state'))).toBe('ok')
    expect(await code(a.auth('password', 'falsch-falsch', PASSWORD))).toBe('pw_wrong'); await a.auth('password', 'noch-viel-laenger-8', PASSWORD)
    expect(await code(a.auth('memberOff', s.staff.byLogin('ina')!.id, true))).toBe('no_right')
  })
  it('verlangt den zweiten Faktor und nimmt jeden Code nur einmal', async () => {
    const a = s.client(); await a.auth('login', { login: 'ina', password: PASSWORD })
    const { secret, qr } = await a.auth<{ secret: string; qr: string }>('totpNew'); expect(qr).toContain('<svg'); expect(await code(a.auth('totpOn', secret, '000000', PASSWORD))).toBe('code_wrong')
    // Alle Codes gehen vom selben Zeitpunkt aus. Wechselt mitten im Test die halbe Minute, wäre ein neu berechneter Code zu Recht gültig.
    const step = stepNow(), now = codeAt(secret, step), next = codeAt(secret, step + 1), codes = await a.auth<string[]>('totpOn', secret, now, PASSWORD); expect(codes).toHaveLength(8)
    const b = s.client(); expect(await code(b.auth('login', { login: 'ina', password: PASSWORD }))).toBe('login_code'); expect(await code(b.auth('login', { login: 'ina', password: PASSWORD, code: now }))).toBe('code_wrong')
    await b.auth('login', { login: 'ina', password: PASSWORD, code: next }); expect(await code(s.client().auth('login', { login: 'ina', password: PASSWORD, code: next }))).toBe('code_wrong')
    await s.client().auth('login', { login: 'ina', password: PASSWORD, code: codes[0].toLowerCase() }); expect(await code(s.client().auth('login', { login: 'ina', password: PASSWORD, code: codes[0] }))).toBe('code_wrong')
    // Der Link für ein neues Passwort umgeht den zweiten Faktor nicht.
    const c = s.client(); expect(await c.auth('linkUse', s.staff.link(s.staff.byLogin('ina')!.id), PASSWORD)).toEqual({ signedIn: false }); expect(await code(c.api('state'))).toBe('signed_out')
    const d = s.client(); await d.auth('login', { login: 'ina', password: PASSWORD, code: codes[1] }); await d.auth('totpOff', PASSWORD); await s.client().auth('login', { login: 'ina', password: PASSWORD })
  })
  it('hält viele Versuche auf, auch mit dem richtigen Passwort danach', async () => {
    const c = s.client(), r: string[] = []; for (let i = 0; i < 7; i++) r.push(await code(c.auth('login', { login: 'opfer', password: `falsch-falsch-${i}` })))
    expect(r.slice(0, 5)).toEqual(Array(5).fill('login_wrong')); expect(r[6]).toBe('login_wait'); await s.client().auth('login', { login: 'ina', password: PASSWORD })
  })
})

describe('Schutz', () => {
  let s: Awaited<ReturnType<typeof ready>>
  beforeAll(async () => { s = await ready() })
  afterAll(async () => { await s.stop() })
  const raw = (o: { path?: string; method?: string; headers?: Record<string, string>; body?: string }) => new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((ok, no) => { const r = request({ port: s.port, host: '127.0.0.1', path: o.path ?? '/', method: o.method ?? 'GET', headers: o.headers }, (x) => { let b = ''; x.on('data', (c) => { b += c }); x.on('end', () => { ok({ status: x.statusCode!, headers: x.headers, body: b }) }) }); r.on('error', no); r.end(o.body) })

  it('nimmt nichts von fremden Seiten an', async () => {
    const body = JSON.stringify([]), h = { 'content-type': 'application/json', cookie: s.owner.cookie }
    expect((await raw({ method: 'POST', path: '/api/state', headers: { ...h, origin: 'https://boese.example' }, body })).status).toBe(403); expect((await raw({ method: 'POST', path: '/api/state', headers: h, body })).status).toBe(403)
    expect((await raw({ method: 'POST', path: '/api/state', headers: { ...h, origin: s.base, 'content-type': 'text/plain' }, body })).status).toBe(404); expect((await raw({ path: '/api/state', headers: h })).status).toBe(404)
    // Ein fremder Name, der auf diesen Rechner zeigt
    expect((await raw({ headers: { host: 'boese.example' } })).status).toBe(421); expect((await raw({ method: 'POST', path: '/api/state', headers: { ...h, host: 'boese.example', origin: 'http://boese.example' }, body })).status).toBe(421)
  })
  it('liefert die Oberfläche mit strengen Regeln aus', async () => {
    const r = await raw({}); expect(r.status).toBe(200); expect(r.body).toContain('name="nr-server"'); expect(r.body).not.toContain('http-equiv')
    expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'"); expect(r.headers['x-content-type-options']).toBe('nosniff'); expect(r.headers['cache-control']).toBe('no-cache')
    expect((await raw({ path: '/assets/a-1.js' })).headers['cache-control']).toContain('immutable'); expect((await raw({ path: '/', headers: { 'if-none-match': String(r.headers.etag) } })).status).toBe(304)
    for (const p of ['/../package.json', '/..%2fpackage.json', '/assets/../../verwaltung.db', '/verwaltung.db', '/%00']) expect((await raw({ path: p })).status).toBe(404)
    expect((await raw({ path: '/gesund' })).body).toBe('ok')
  })
  it('kennt nur Aufrufe, die es gibt', async () => {
    for (const p of ['/api/__proto__', '/api/constructor', '/api/toString', '/auth/__proto__', '/auth/constructor', '/api/nichts']) expect((await s.owner.post(p, [])).status).toBe(404)
    expect((await s.owner.post('/api/state', { no: 1 } as never)).status).toBe(400); expect(await code(s.owner.api('drawerOpen'))).toBe('desktop_only'); expect(await code(s.owner.api('showData'))).toBe('desktop_only')
  })
  it('nennt bei einem Programmfehler nur eine Nummer', async () => {
    const r = await s.owner.post('/api/docSave', [{ kind: 5 }]); expect(r.error?.code).toBe('unexpected'); expect(r.error?.detail).toMatch(/^[0-9a-f]{6}$/); expect(s.logs.join('\n')).toContain(String(r.error!.detail)); expect(JSON.stringify(r)).not.toMatch(/src|\.ts|Error/)
  })
  it('gibt eine Datei nur der Sitzung, die sie erzeugt hat', async () => {
    const r = await s.owner.post('/api/archiveExport', ['2026-01-01', '2026-12-31']); expect(r.ok).toBe(true); const [f] = r.files!
    const other = s.client(); await other.auth('login', { login: 'ina', password: PASSWORD })
    expect((await other.get(f.url)).status).toBe(404); expect((await s.client().get(f.url)).status).toBe(404); const mine = await s.owner.get(f.url)
    expect(mine.status).toBe(200); expect(mine.headers.get('content-disposition')).toContain('attachment'); expect((await mine.arrayBuffer()).byteLength).toBeGreaterThan(1000)
  })
  it('sichert in den Browser und spielt von dort zurück', async () => {
    const id = (await s.owner.api<{ id: number }>('contactSave', { name: 'Vorher GmbH', street: 'Weg 1', zip: '10115', city: 'Berlin', country: 'DE' })).id
    const r = await s.owner.post('/api/backup', []); expect(r.value).toMatch(/^neu-rechnung-.*\.nrbackup$/); const bytes = new Uint8Array(await (await s.owner.get(r.files![0].url)).arrayBuffer())
    await s.owner.api('contactSave', { name: 'Nachher GmbH', street: 'Weg 2', zip: '10115', city: 'Berlin', country: 'DE' })
    const t = await s.owner.upload('sicherung.nrbackup', bytes), back = await s.owner.post('/api/restore', [], { 'x-dateien': t }); expect(back.value).toMatch(/^vor-wiederherstellung-/)
    expect((await s.owner.api<{ id: number; name: string }[]>('contacts')).map((c) => c.name)).toEqual(['Vorher GmbH']); expect(id).toBeGreaterThan(0)
    expect(await code(s.owner.api('restore'))).toBe('ok')
  })
  it('meldet Änderungen den anderen Fenstern, nicht dem eigenen', async () => {
    const other = s.client(); await other.auth('login', { login: 'ina', password: PASSWORD })
    const listen = async (c: typeof other, tab: string) => { const ac = new AbortController(), r = await fetch(`${s.base}/ereignisse?tab=${tab}`, { headers: { cookie: c.cookie }, signal: ac.signal }), rd = r.body!.getReader(); let text = ''; void (async () => { try { for (;;) { const x = await rd.read(); if (x.done) break; text += Buffer.from(x.value).toString() } } catch { /* beendet */ } })(); return { text: () => text, stop: () => { ac.abort() } } }
    // Erst die Meldungen der vorigen Tests abwarten
    await new Promise((ok) => { setTimeout(ok, 1700) })
    const a = await listen(s.owner, 'eins'), b = await listen(other, 'zwei')
    await s.owner.post('/api/contactSave', [{ name: 'Neu GmbH', street: 'Weg 3', zip: '10115', city: 'Berlin', country: 'DE' }], { 'x-tab': 'eins' }); await new Promise((ok) => { setTimeout(ok, 1900) })
    expect(b.text()).toContain('event: neu'); expect(a.text()).not.toContain('event: neu'); a.stop(); b.stop()
    expect((await s.client().get('/ereignisse')).status).toBe(401)
  })
  it('hinterlässt keine Passwörter im Klartext auf der Platte', async () => {
    await s.owner.api('mailSave', { ...(await s.owner.api<object>('mail')), smtp: { host: '192.0.2.1', port: 587, secure: false, user: 'post', from: 'a@example.com' } }, { smtp: 'Postgeheimnis-77' }).catch(() => undefined)
    const all = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(join(d, e.name)) : [join(d, e.name)]))
    for (const f of all(s.dataDir)) { const b = readFileSync(f, 'latin1'); expect(b.includes('Postgeheimnis-77') || b.includes(PASSWORD), f).toBe(false) }
    expect(existsSync(join(s.dataDir, 'schluessel.txt'))).toBe(true)
  })
  it('lehnt Mailserver ab, die auf den Server selbst zeigen', async () => {
    const m = await s.owner.api<Record<string, object>>('mail'); expect(await code(s.owner.api('mailSave', { ...m, smtp: { ...m.smtp, host: '127.0.0.1' } }, {}))).toBe('address_closed')
  })
})

it('arbeitet hinter einer öffentlichen Adresse nur unter diesem Namen', async () => {
  const s = await serve({ url: 'https://rechnung.example' })
  try {
    const go = (h: Record<string, string>, body = JSON.stringify([{ code: s.staff.setupCode, name: 'Ina Haber', login: 'ina', password: PASSWORD }])) => new Promise<{ status: number; cookie: string; hsts: string }>((ok) => { const r = request({ port: s.port, host: '127.0.0.1', path: '/auth/setup', method: 'POST', headers: { 'content-type': 'application/json', ...h } }, (x) => { x.resume(); x.on('end', () => { ok({ status: x.statusCode!, cookie: String(x.headers['set-cookie'] ?? ''), hsts: String(x.headers['strict-transport-security'] ?? '') }) }) }); r.end(body) })
    expect((await go({ host: `127.0.0.1:${s.port}`, origin: s.base })).status).toBe(421); expect((await go({ host: 'rechnung.example', origin: 'http://rechnung.example' })).status).toBe(403)
    const r = await go({ host: 'rechnung.example', origin: 'https://rechnung.example' }); expect(r.status).toBe(200); expect(r.cookie).toMatch(/^__Host-nr=.*; Secure/); expect(r.hsts).toContain('max-age')
  } finally { await s.stop() }
})
it('öffnet denselben Ordner nicht zweimal', async () => {
  if (process.env.NR_DB === 'pg') return
  const s = await serve(); try { await expect(serve({ dataDir: s.dataDir })).rejects.toThrow('locked') } finally { await s.stop() }
  const again = await serve({ dataDir: s.dataDir }); await again.stop()
})
