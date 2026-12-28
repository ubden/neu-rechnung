import { afterEach, describe, expect, it, vi } from 'vitest'
import { bankGuess } from '../src/bank/address.ts'
import { bankFault, type BankAnswer } from '../src/bank/fints.ts'
import { flickerCode, flickerFrames } from '../src/bank/flicker.ts'
import { addDays, localToday } from '../src/core/calc.ts'
import { AppError } from '../src/core/errors.ts'
import { accounts } from '../src/service/accounts.ts'
import { bankState } from '../src/service/bank.ts'
import { fintsAccount, fintsAnswer, fintsConnect, fintsDaily, fintsFault, fintsFetch, fintsForget, fintsNumber, fintsOff, fintsOn, fintsState, fintsStop } from '../src/service/fints.ts'
import type { FintsDone, FintsStep } from '../src/service/types.ts'
import { CUST, LANDLORD, OWN, SHOP, type T } from './bank-samples.ts'
import { APP, CHIP, fakeBank, PHOTO, SMS, type FakeBank } from './fake-fints.ts'
import { doc, line, partner } from './helpers.ts'
import { local, newApp } from './service-helpers.ts'

type A = ReturnType<typeof newApp>
const today = localToday(), day = (n: number) => addDays(today, -n)
const TX: T[] = [
  { date: day(20), amount: '119.00', name: 'Käufer Test AG', iban: CUST, text: 'Rechnung RE-2026-0001', ref: 'E2E-1' },
  { date: day(12), amount: '-850.00', name: 'Hausverwaltung Süd', iban: LANDLORD, text: 'Miete Büro', ref: 'E2E-2' },
  { date: day(3), amount: '49.90', name: 'Yıldız & Söhne', iban: CUST, text: 'Danke für alles', ref: 'E2E-3' },
]
const banks: FakeBank[] = []
afterEach(async () => { vi.useRealTimers(); for (const b of banks.splice(0)) await b.stop() })
const bank = async (o: Partial<FakeBank> = {}) => { const b = await fakeBank({ accounts: [{ iban: OWN, tx: TX }], ...o }); banks.push(b); return b }
/** Wie ein Nutzer, der den Abruf einschaltet und seine Nummer einträgt */
const ready = (b: FakeBank, o: Parameters<typeof newApp>[0] = {}): A => { const app = newApp({ bankUrl: b.url, ...o }); fintsOn(app, true); fintsNumber(app, b.product); return app }
const input = (b: FakeBank, o = {}) => ({ iban: OWN, url: b.url, login: b.login, pin: b.pin, keep: false, ...o })
/** Beantwortet die Fragen der Bank bis zum Ergebnis, wie es die Oberfläche tut. */
async function through(app: A, first: FintsStep | Promise<FintsStep>, answer: (s: FintsStep) => BankAnswer = () => ({})): Promise<{ done: FintsDone; asked: string[] }> {
  let s = await first; const asked: string[] = []
  while (s.ask !== 'done') { asked.push(s.ask); const { run } = s; if (s.ask === 'app') { const { wait } = s; await new Promise((ok) => { setTimeout(ok, wait * 1000) }) } s = await fintsAnswer(app, run, answer(s)) }
  return { done: s, asked }
}
const code = async (f: () => unknown): Promise<string> => { try { await f(); return 'ok' } catch (e) { return e instanceof AppError ? e.code : `${(e as Error).name}: ${(e as Error).message}` } }
/** Bank ohne Freigabe, damit Tests, denen es darum nicht geht, schnell sind */
const calm = { login: false, statements: false }

describe('Kontoabruf einrichten', () => {
  it('ist aus und zeigt sich nirgends, bis jemand ihn einschaltet und seine Nummer einträgt', async () => {
    const b = await bank(), app = newApp({ bankUrl: b.url })
    expect(fintsState(app)).toEqual({ on: false, ready: false, number: null, links: [] })
    expect(await code(() => fintsConnect(app, input(b)))).toBe('fints_number')
    expect(fintsOn(app, true)).toMatchObject({ on: true, ready: false })
    expect(await code(() => fintsNumber(app, 'zu kurz'))).toBe('fints_number')
    expect(fintsNumber(app, ' testprodukt 0000000000001 ')).toMatchObject({ ready: true, number: '…0001' })
    expect(b.requests).toBe(0)
  })
  it('verbindet, holt die Umsätze und schlägt sie der Rechnung zu', async () => {
    const b = await bank(), app = ready(b)
    await app.finalize(app.saveDraft(doc({ eformat: 'pdf', date: day(25), serviceDate: day(25), dueDate: day(11), partner: { ...partner, isPrivate: true }, lines: [line({ qty: '1', unitPrice: '100.00' })] })))
    const { done, asked } = await through(app, fintsConnect(app, input(b)))
    expect(asked.every((x) => x === 'app') && asked.length).toBe(2)
    expect(done).toMatchObject({ bank: 'DKB', added: 3, known: 0, none: false }); expect(done.gap).toBeUndefined()
    const s = bankState(app); expect(s.rows).toHaveLength(3); expect(s.imports).toHaveLength(1)
    expect(s.imports[0].name).toBe(`FinTS 2051 ${today}.zip`)
    expect(s.rows.find((r) => r.amount === '119.00')?.suggestion).toMatchObject({ level: 'sure', why: 'number' })
    // Die Umlaute und Sonderzeichen kommen heil an, auch das PIN-Feld mit seinen Trennzeichen.
    expect(s.rows.map((r) => r.name)).toEqual(expect.arrayContaining(['Hausverwaltung Süd', 'Yıldız & Söhne']))
    expect(accounts(app)).toHaveLength(1)
    expect(fintsState(app).links).toMatchObject([{ id: 'b1', bank: 'DKB', login: b.login, saved: false, error: null, methodName: 'SecureApp plus', accounts: [{ iban: OWN, on: true }] }])
    expect(b.open).toBe(0)
  }, 20000)
  it('holt beim zweiten Mal nur, was neu ist, und meldet sich als dasselbe Programm an', async () => {
    const b = await bank({ sca: calm }), app = ready(b)
    await through(app, fintsConnect(app, input(b)))
    b.accounts[0].tx = [...TX, { date: today, amount: '-12.00', name: 'Kiosk', text: 'Wasser', ref: 'E2E-4' }]
    const n = b.requests, { done } = await through(app, fintsFetch(app, 'b1', { pin: b.pin }))
    expect(done).toMatchObject({ added: 1, known: 2 }); expect(bankState(app).rows).toHaveLength(4)
    const later = b.asked.filter((x) => x.seg === 'HKIDN').slice(1)
    expect(new Set(later.map((x) => x.system)).size).toBe(1); expect(later[0].system).toMatch(/^SYS/)
    expect(b.asked.filter((x) => x.seg === 'HKCAZ').map((x) => x.from)).toEqual([day(30).replaceAll('-', ''), day(13).replaceAll('-', '')])
    // Nichts Neues: kein leerer Eintrag in der Liste der eingelesenen Dateien
    const imports = bankState(app).imports.length
    expect((await through(app, fintsFetch(app, 'b1', { pin: b.pin }))).done.added).toBe(0); expect(bankState(app).imports).toHaveLength(imports)
    expect(b.requests - n).toBeLessThan(20)
  })
  it('lässt fremde und private Konten derselben Anmeldung aus, bis man sie einschaltet', async () => {
    const b = await bank({ sca: calm, accounts: [{ iban: OWN, tx: TX }, { iban: SHOP, name: 'Privat', tx: [{ date: day(2), amount: '-5.00', name: 'Eis', ref: 'P1' }] }, { iban: 'DE12500105170648489890', currency: 'USD', tx: [] }, { iban: CUST, name: 'Depot', can: ['HKWPD'], tx: [] }] }), app = ready(b)
    await through(app, fintsConnect(app, input(b)))
    expect(fintsState(app).links[0].accounts).toEqual([{ iban: OWN, name: 'Girokonto', on: true }, { iban: SHOP, name: 'Privat', on: false }])
    expect(bankState(app).rows).toHaveLength(3); expect(b.asked.filter((x) => x.seg === 'HKCAZ')).toHaveLength(1)
    fintsAccount(app, 'b1', SHOP, true)
    expect((await through(app, fintsFetch(app, 'b1', { pin: b.pin }))).done.added).toBe(1)
    expect(accounts(app).map((a) => a.iban)).toEqual([OWN, SHOP])
    fintsAccount(app, 'b1', OWN, false); fintsAccount(app, 'b1', SHOP, false)
    expect((await through(app, fintsFetch(app, 'b1', { pin: b.pin }))).done).toMatchObject({ added: 0, none: true })
    expect(await code(() => fintsAccount(app, 'b1', CUST, true))).toBe('not_found')
  })
  it('kommt bei strengen Banken mit einer Freigabe für alle Konten aus, auch beim ersten Mal', async () => {
    const b = await bank({ methods: [PHOTO], accounts: [{ iban: OWN, tx: TX }, { iban: SHOP, tx: TX.map((t, i) => ({ ...t, ref: `S${i}` })) }] }), app = ready(b), tan = () => ({ tan: b.tan })
    expect((await through(app, fintsConnect(app, input(b)), tan)).asked).toEqual(['tan']); fintsAccount(app, 'b1', SHOP, true)
    const n = b.dialogs, r = await through(app, fintsFetch(app, 'b1', { pin: b.pin }), tan)
    expect(r.asked).toEqual(['tan']); expect(r.done.added).toBe(3); expect(b.dialogs - n).toBe(1); expect(b.open).toBe(0)
    // Verlangt sie für jeden Auftrag eine eigene, laufen trotzdem alle im selben Gespräch.
    b.sca = { login: true, statements: true }; const m = b.dialogs; expect((await through(app, fintsFetch(app, 'b1', { pin: b.pin }), tan)).asked).toEqual(['tan', 'tan', 'tan']); expect(b.dialogs - m).toBe(1); expect(b.open).toBe(0)
  })
  it('kennt auch Banken, die das Programm erst nach einer Freigabe merken', async () => {
    const b = await bank({ methods: [PHOTO], lateSystem: true }), app = ready(b), tan = () => ({ tan: b.tan })
    expect((await through(app, fintsConnect(app, input(b)), tan)).asked).toEqual(['tan', 'tan']); expect((await through(app, fintsFetch(app, 'b1', { pin: b.pin }), tan)).asked).toEqual(['tan'])
  })
  it('nimmt nur verschlüsselte Adressen', async () => {
    const b = await bank(), app = ready(b)
    for (const url of ['http://fints.beispiel.de/', 'http://127.0.0.1:1/', 'ftp://x.de', 'https://user:pw@bank.de/', 'https://bank', 'kein plan']) expect(await code(() => fintsConnect(app, input(b, { url })))).toBe('fints_url')
    for (const [x, c] of [[{ iban: 'DE00' }, 'account_iban'], [{ iban: 'FR1420041010050500013M02606' }, 'account_iban'], [{ login: ' ' }, 'fints_fields'], [{ pin: '' }, 'fints_fields']] as const) expect(await code(() => fintsConnect(app, input(b, x)))).toBe(c)
    expect(b.requests).toBe(0)
  })
  it('kennt die Adresse einiger Banken, bei der ING sogar den Anmeldenamen', () => {
    expect(bankGuess('DE12 5001 0517 0648 4898 90')).toEqual({ blz: '50010517', name: 'ING', url: 'https://fints.ing.de/fints/', login: '0648489890' })
    expect(bankGuess(OWN)).toMatchObject({ name: 'DKB', url: 'https://fints.dkb.de/fints', login: '' })
    expect(bankGuess(SHOP)).toMatchObject({ name: 'Commerzbank', url: 'https://fints.commerzbank.de/fints' })
    expect(bankGuess(CUST).url).toBe(''); expect(bankGuess('nichts')).toEqual({ blz: '', name: '', url: '', login: '' })
  })
})

describe('Freigabe', () => {
  it('fragt nach dem Verfahren, wenn es mehrere gibt, und merkt es sich', async () => {
    const b = await bank({ methods: [PHOTO, APP, CHIP] }), app = ready(b), s = await fintsConnect(app, input(b))
    expect(s).toMatchObject({ ask: 'method', options: [{ id: 913, name: 'photoTAN', app: false }, { id: 911, name: 'chipTAN optisch' }, { id: 922, app: true }].sort((a, c) => (a.app ? -1 : 0) - (c.app ? -1 : 0)) })
    const { done, asked } = await through(app, s, (x) => (x.ask === 'method' ? { method: 913 } : { tan: ' 123 456 ' }))
    expect(asked).toEqual(['method', 'tan']); expect(done.added).toBe(3)
    expect((await through(app, fintsFetch(app, 'b1', { pin: b.pin }), () => ({ tan: b.tan }))).asked).toEqual(['tan'])
  })
  it('fragt neu, wenn das gemerkte Verfahren bei der Bank nicht mehr gilt', async () => {
    const b = await bank({ methods: [APP] }), app = ready(b); await through(app, fintsConnect(app, input(b)))
    b.methods = [PHOTO, CHIP]; const wrong = b.wrong, { asked, done } = await through(app, fintsFetch(app, 'b1', { pin: b.pin }), (x) => (x.ask === 'method' ? { method: 913 } : { tan: b.tan }))
    expect(asked).toEqual(['method', 'tan']); expect(done.known).toBeGreaterThan(0); expect(b.wrong).toBe(wrong); expect(b.open).toBe(0)
    expect(fintsState(app).links[0]).toMatchObject({ methodName: 'photoTAN', error: null })
    b.methods = [CHIP]; expect((await through(app, fintsFetch(app, 'b1', { pin: b.pin }), () => ({ tan: b.tan }))).asked).toEqual(['tan'])
    b.methods = []; expect(await code(() => fintsFetch(app, 'b1', { pin: b.pin }))).toBe('fints_method')
  })
  it('zeigt das Bild für photoTAN, den Code für chipTAN und den Text der Bank ohne HTML', async () => {
    const b = await bank({ methods: [PHOTO] }), app = ready(b), s = await fintsConnect(app, input(b))
    expect(s).toMatchObject({ ask: 'tan', name: 'photoTAN', text: 'Bitte geben Sie die TAN ein.\nPrüfen Sie die Daten.', image: { mime: 'image/png' } })
    expect(s.ask === 'tan' && Buffer.from(s.image!.bytes).equals(PHOTO.photo!)).toBe(true)
    b.methods = [CHIP]; const other = ready(b)
    const c = await fintsConnect(other, input(b)); expect(c).toMatchObject({ ask: 'tan', flicker: '1784011049063F059876543210041234567844312C303019' }); expect(c).not.toHaveProperty('image')
  })
  it('nennt der Bank das Gerät, wenn sie es verlangt', async () => {
    const b = await bank({ methods: [SMS], media: ['Handy 1', 'Handy 2'] }), app = ready(b), s = await fintsConnect(app, input(b))
    expect(s).toMatchObject({ ask: 'media', options: ['Handy 1', 'Handy 2'] })
    const { asked } = await through(app, s, (x) => (x.ask === 'media' ? { media: 'Handy 2' } : { tan: b.tan }))
    expect(asked).toEqual(['media', 'tan']); expect(b.asked.find((x) => x.media)?.media).toBe('Handy 2')
    const n = b.asked.length; expect((await through(app, fintsFetch(app, 'b1', { pin: b.pin }), () => ({ tan: b.tan }))).asked).toEqual(['tan'])
    expect(b.asked.slice(n).find((x) => x.media)?.media).toBe('Handy 2')
  })
  it('verlangt die Bank auch für die Umsätze eine Freigabe, kommt sie danach', async () => {
    const b = await bank({ methods: [PHOTO], sca: { login: true, statements: true } }), app = ready(b), { done, asked } = await through(app, fintsConnect(app, input(b)), () => ({ tan: b.tan }))
    expect(asked).toEqual(['tan', 'tan']); expect(done.added).toBe(3)
  })
  it('fragt die Bank nicht öfter, als sie es erlaubt', async () => {
    const b = await bank({ polls: Infinity }), app = ready(b)
    let s = await fintsConnect(app, input(b)); const n = b.requests
    expect(s.ask).toBe('app'); if (s.ask !== 'app') return
    // Eine zu frühe Nachfrage erreicht die Bank nicht.
    const run = s.run; s = await fintsAnswer(app, run); expect(s).toMatchObject({ ask: 'app' }); expect(b.requests).toBe(n)
    vi.useFakeTimers({ toFake: ['Date'] }); let last = ''
    for (let i = 0; i < 20 && !last; i++) { vi.setSystemTime(Date.now() + 61_000); last = await code(() => fintsAnswer(app, run)); if (last === 'ok') last = '' }
    expect(last).toBe('fints_late'); expect(b.requests - n).toBe(10)
    expect(await code(() => fintsAnswer(app, run))).toBe('fints_expired')
  })
  it('eine falsche TAN beendet den Versuch, ohne dass etwas eingelesen ist', async () => {
    const b = await bank({ methods: [PHOTO] }), app = ready(b), s = await fintsConnect(app, input(b)); if (s.ask !== 'tan') throw new Error(s.ask)
    expect(await fintsAnswer(app, s.run, { tan: '  ' })).toMatchObject({ ask: 'tan' })
    expect(await code(() => fintsAnswer(app, s.run, { tan: '000000' }))).toBe('fints_tan'); expect(fintsState(app).links).toEqual([]); expect(bankState(app).rows).toEqual([])
  })
  it('vergisst ein abgebrochenes und ein liegen gebliebenes Gespräch', async () => {
    const b = await bank(), app = ready(b), s = await fintsConnect(app, input(b)); if (s.ask !== 'app') throw new Error(s.ask)
    fintsStop(app, s.run); expect(await code(() => fintsAnswer(app, s.run))).toBe('fints_expired')
    const x = await fintsConnect(app, input(b)); if (x.ask !== 'app') throw new Error(x.ask)
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.now() + 11 * 60_000)
    expect(await code(() => fintsAnswer(app, x.run))).toBe('fints_expired')
  })
})

describe('Fehler und Schutz vor Sperren', () => {
  it('schickt eine falsche PIN genau einmal und merkt sie sich nicht', async () => {
    const b = await bank({ sca: calm }), app = ready(b)
    expect(await code(() => fintsConnect(app, input(b, { pin: 'falsch', keep: true })))).toBe('fints_pin'); expect(b.wrong).toBe(1); expect(fintsState(app).links).toEqual([])
    await through(app, fintsConnect(app, input(b, { keep: true }))); expect(fintsState(app).links[0].saved).toBe(true)
    // Die PIN wurde bei der Bank geändert: Der tägliche Abruf versucht es einmal und hört dann auf.
    b.pin = 'neu'; vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.now() + 30 * 3600_000)
    expect(await fintsDaily(app)).toBe(0); expect(b.wrong).toBe(1)
    expect(fintsState(app).links[0]).toMatchObject({ saved: false, error: { code: 'fints_pin' } }); expect(fintsFault(app)).toBe('DKB')
    const n = b.requests; vi.setSystemTime(Date.now() + 90 * 3600_000); await fintsDaily(app); await fintsDaily(app); expect(b.requests).toBe(n)
    expect(await code(() => fintsFetch(app, 'b1'))).toBe('fints_need_pin'); expect(b.requests).toBe(n)
    // Mit der neuen PIN geht es weiter, und der Hinweis ist weg.
    await through(app, fintsFetch(app, 'b1', { pin: 'neu', keep: true })); expect(fintsState(app).links[0]).toMatchObject({ saved: true, error: null }); expect(fintsFault(app)).toBeNull()
  })
  it.each([
    [{ locked: true }, 'fints_locked'], [{ product: 'ANDERESPRODUKT00000000001' }, 'fints_product'], [{ mode: 'maintenance' }, 'fints_down'], [{ mode: 'down' }, 'fints_down'], [{ mode: 'html' }, 'fints_address'], [{ mode: 'redirect' }, 'fints_address'], [{ mode: 'cut' }, 'fints_reply'], [{ mode: 'slow' }, 'fints_offline'], [{ methods: [] }, 'fints_method'], [{ accounts: [] }, 'fints_accounts'],
  ] as [Partial<FakeBank>, string][])('sagt bei %j, woran es liegt: %s', async (o, want) => {
    const b = await bank({ sca: calm }), app = ready(b); Object.assign(b, o)
    expect(await code(() => fintsConnect(app, input(b)))).toBe(want); expect(fintsState(app).links).toEqual([])
  })
  it('gibt den Text der Bank weiter, wenn der Code nichts Bekanntes ist', () => {
    const f = (l: [number, string][]) => { const e = bankFault({ bankAnswers: l.map(([c, text]) => ({ code: c, text })) }); return [e.code, e.detail] }
    expect(f([[9050, 'Die Nachricht enthält Fehler'], [9210, 'Konto <b>unbekannt</b>'], [9800, 'Dialog abgebrochen']])).toEqual(['fints_bank', 'Konto unbekannt (9050, 9210, 9800)'])
    expect(f([[9910, 'PIN ungültig']])[0]).toBe('fints_pin'); expect(f([[9910, 'Ihre PIN ist gesperrt']])[0]).toBe('fints_locked'); expect(f([[9942, 'x'], [9931, 'Teilnehmersperre']])[0]).toBe('fints_locked'); expect(f([[3010, 'nichts']])[0]).toBe('fints_reply')
  })
  it('bricht die Verbindung mitten im Abruf ab, bleibt der alte Stand und der nächste Versuch holt alles', async () => {
    const b = await bank({ sca: calm }), app = ready(b); await through(app, fintsConnect(app, input(b, { keep: true })))
    b.accounts[0].tx = [...TX, { date: today, amount: '7.00', name: 'Neu', ref: 'N1' }]; b.mode = 'slow'
    expect(await code(() => fintsFetch(app, 'b1'))).toBe('fints_offline'); expect(fintsState(app).links[0]).toMatchObject({ saved: true, error: { code: 'fints_offline' } }); expect(fintsFault(app)).toBeNull(); expect(bankState(app).rows).toHaveLength(3)
    b.mode = 'ok'; expect((await through(app, fintsFetch(app, 'b1'))).done.added).toBe(1); expect(fintsState(app).links[0].error).toBeNull()
  })
  it('lässt zwei Abrufe derselben Bank nicht zugleich laufen', async () => {
    const b = await bank({ sca: calm }), app = ready(b); await through(app, fintsConnect(app, input(b)))
    const r = await Promise.all([code(() => fintsFetch(app, 'b1', { pin: b.pin })), code(() => fintsFetch(app, 'b1', { pin: b.pin }))]); expect(r.sort()).toEqual(['fints_busy', 'ok'])
  })
  it('meldet sich neu an, wenn die Bank die Kennung des Programms vergessen hat', async () => {
    const b = await bank({ sca: calm }), app = ready(b); await through(app, fintsConnect(app, input(b)))
    b.forgetSystem = true; expect((await through(app, fintsFetch(app, 'b1', { pin: b.pin }))).done.known).toBeGreaterThan(0); expect(b.wrong).toBe(0)
  })
  it('meldet eine Lücke, wenn die Bank nicht weit genug zurückreicht', async () => {
    const b = await bank({ sca: calm, maxDays: 5 }), app = ready(b); const first = await through(app, fintsConnect(app, input(b))); expect(first.done).toMatchObject({ added: 1 }); expect(first.done.gap).toBeUndefined()
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.now() + 40 * 86400_000)
    expect((await through(app, fintsFetch(app, 'b1', { pin: b.pin }))).done.gap).toBe(addDays(localToday(), -5))
  })
  it('liest Auszüge ein, die kein Auszug sind, nicht als leer', async () => {
    const b = await bank({ sca: calm, mode: 'pdf' }), app = ready(b); expect(await code(() => fintsConnect(app, input(b)))).toBe('fints_reply'); expect(fintsState(app).links[0].error?.code).toBe('fints_reply'); expect(bankState(app).rows).toEqual([])
  })
})

describe('Formate', () => {
  it.each([['mt940', false], ['mt940', true], ['camt', true], ['both', false]] as const)('%s, auf mehrere Antworten verteilt: %s', async (format, split) => {
    const b = await bank({ sca: calm, format, split }), app = ready(b), { done } = await through(app, fintsConnect(app, input(b)))
    expect(done.added).toBe(3); expect(bankState(app).rows.map((r) => r.amount).sort()).toEqual(['-850.00', '119.00', '49.90'].sort()); expect(accounts(app).map((a) => a.iban)).toEqual([OWN])
  })
  it('kommt nach der Freigabe der Rest eines geteilten Auszugs', async () => {
    const b = await bank({ methods: [PHOTO], sca: { login: false, statements: true }, split: true }), app = ready(b)
    expect((await through(app, fintsConnect(app, input(b)), () => ({ tan: b.tan }))).done.added).toBe(3)
  })
  it('ist ein leeres Konto kein Fehler', async () => {
    const b = await bank({ sca: calm, accounts: [{ iban: OWN, tx: [] }] }), app = ready(b); expect((await through(app, fintsConnect(app, input(b)))).done).toMatchObject({ added: 0, none: false }); expect(fintsState(app).links[0].lastOk).toBeTruthy()
  })
  it('erkennt doppelte Umsätze, auch wenn sie vorher als Datei kamen', async () => {
    const { importBank } = await import('../src/service/bank.ts'), { camt } = await import('./bank-samples.ts'), b = await bank({ sca: calm }), app = ready(b)
    await importBank(app, [{ name: 'auszug.xml', bytes: camt(TX) }]); expect((await through(app, fintsConnect(app, input(b)))).done).toMatchObject({ added: 0 }); expect(bankState(app).rows).toHaveLength(3)
  })
})

describe('Täglicher Abruf', () => {
  it('läuft nur mit gespeicherter PIN und höchstens einmal am Tag', async () => {
    const b = await bank({ sca: calm }), app = ready(b); await through(app, fintsConnect(app, input(b)))
    let n = b.requests; vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.now() + 30 * 3600_000); expect(await fintsDaily(app)).toBeNull(); expect(b.requests).toBe(n)
    await through(app, fintsFetch(app, 'b1', { pin: b.pin, keep: true })); n = b.requests
    b.accounts[0].tx = [...TX, { date: today, amount: '7.00', name: 'Neu', ref: 'N1' }]
    expect(await fintsDaily(app)).toBeNull(); expect(b.requests).toBe(n)
    vi.setSystemTime(Date.now() + 21 * 3600_000); expect(await fintsDaily(app)).toBe(1); n = b.requests; await fintsDaily(app); expect(b.requests).toBe(n)
    fintsForget(app, 'b1'); vi.setSystemTime(Date.now() + 21 * 3600_000); await fintsDaily(app); expect(b.requests).toBe(n)
  })
  it('hält an, sobald die Bank eine Freigabe will, und fragt nicht jeden Tag wieder', async () => {
    const b = await bank({ sca: calm }), app = ready(b); await through(app, fintsConnect(app, input(b, { keep: true })))
    b.sca = { login: true, statements: false }; vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.now() + 30 * 3600_000)
    await fintsDaily(app); expect(fintsState(app).links[0]).toMatchObject({ saved: true, error: { code: 'fints_ask' } }); expect(fintsFault(app)).toBe('DKB')
    const n = b.requests; vi.setSystemTime(Date.now() + 30 * 3600_000); await fintsDaily(app); expect(b.requests).toBe(n)
  })
  it('sagt nach einem Umzug, dass die PIN neu eingegeben werden muss', async () => {
    const b = await bank({ sca: calm }), app = ready(b); await through(app, fintsConnect(app, input(b, { keep: true })))
    app.opt.secrets = { ...app.opt.secrets, decrypt: async () => { throw new Error('anderer Rechner') } }
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.now() + 30 * 3600_000); const n = b.requests
    await fintsDaily(app); expect(fintsState(app).links[0]).toMatchObject({ saved: false, error: { code: 'fints_reenter' } }); expect(b.requests).toBe(n)
  })
})

describe('Was gespeichert wird', () => {
  it('steht die PIN nirgends im Klartext, auch nicht im Protokoll oder im Verlauf', async () => {
    const b = await bank({ sca: calm, pin: 'GeheimePin77' }), app = ready(b); await through(app, fintsConnect(app, input(b, { keep: true }))); await through(app, fintsFetch(app, 'b1', { pin: b.pin, keep: true }))
    const all = ['settings', 'audit', 'history'].map((t) => JSON.stringify(app.db.all(`SELECT * FROM ${t}`))).join(); expect(all).not.toContain('GeheimePin77'); expect(all).toContain('fints_b1_pin')
    const log = JSON.stringify(app.db.all('SELECT * FROM audit')); expect(log).toContain('"fints"'); expect(log).not.toContain(b.product)
    expect(JSON.stringify(fintsState(app))).not.toContain(b.product); expect(app.db.verify().ok).toBe(true)
  })
  it('Trennen und Ausschalten löschen die Zugangsdaten, die Umsätze bleiben', async () => {
    const b = await bank({ sca: calm }), app = ready(b), left = () => app.db.all<{ key: string }>("SELECT key FROM settings WHERE key LIKE 'fints%'").map((r) => r.key)
    await through(app, fintsConnect(app, input(b, { keep: true }))); expect(left().sort()).toEqual(['fints', 'fints_b1_info', 'fints_b1_pin'])
    expect(fintsOff(app, 'b1').links).toEqual([]); expect(left()).toEqual(['fints']); expect(bankState(app).rows).toHaveLength(3); expect(await code(() => fintsFetch(app, 'b1', { pin: b.pin }))).toBe('fints_gone')
    await through(app, fintsConnect(app, input(b, { keep: true }))); expect(fintsOn(app, false)).toMatchObject({ on: false, ready: false, number: '…0001', links: [] }); expect(left()).toEqual(['fints'])
    expect(fintsOn(app, true).ready).toBe(true)
  })
  it('geht jede Nachricht über den Netzweg des Programms und nur an die eingetragene Adresse', async () => {
    const seen: string[] = [], b = await bank({ sca: calm }), app = ready(b, { fetch: (async (u, i) => { seen.push(String(u)); expect(i?.redirect).toBe('error'); return local(u, i) }) as typeof fetch })
    await through(app, fintsConnect(app, input(b))); expect(seen).toHaveLength(b.requests); expect(new Set(seen)).toEqual(new Set([b.url]))
  })
  it('kennt nur Aufträge, die lesen', async () => {
    const b = await bank({ sca: { login: true, statements: true }, methods: [SMS] }), app = ready(b); await through(app, fintsConnect(app, input(b)), () => ({ tan: b.tan }))
    expect([...new Set(b.asked.map((x) => x.seg))].sort()).toEqual(['HKCAZ', 'HKEND', 'HKIDN', 'HKSPA', 'HKSYN', 'HKTAB', 'HKTAN'])
  })
})

describe('Blinkcode für chipTAN', () => {
  it.each([
    ['039870110490631098765432100812345678041,00', '1784011049063F059876543210041234567844312C303019'], ['039870110418751012345678900812030000040,20', '1784011041875F051234567890041203000044302C323015'], ['0248A0120452019980812345678', '0D85012045201998041234567855'], ['0248A01204520199808123F5678', '118501204520199848313233463536373875'],
    ['CHLGUC002624088715131306389726041,00CHLGTEXT0244Text der Bank', '0F04871513130338972614312C30303B'], ['044880120932160022DE125001051706484898900041,00', '23840120932160564445313235303031303531373036343834383938393044312C303005'], ['2908881904551000000039990515,00', '1204881904550500000039991531352C30308A'],
  ])('%s', (raw, want) => { expect(flickerCode(raw)).toBe(want) })
  it('erkennt, was kein Code ist', () => { for (const x of ['', 'hallo', '\0\x09image/png', '0398701104906310987654321', '99912']) expect(flickerCode(x)).toBeNull() })
  it('macht daraus Bilder mit laufendem Takt', () => {
    const f = flickerFrames('0F'); expect(f).toHaveLength(12); expect(f.every((x, i) => x[0] === (i % 2 === 0) && x.length === 5)).toBe(true)
    // 0FFF beginnt mit F, dann 0: alle vier Balken an, dann alle aus.
    expect(f[0].slice(1)).toEqual([true, true, true, true]); expect(f[2].slice(1)).toEqual([false, false, false, false])
  })
})
