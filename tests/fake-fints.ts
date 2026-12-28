/**
 * Nachgebaute Bank für den Kontoabruf (FinTS 3.0, PIN/TAN), nur auf diesem Rechner. Sie liest die Nachrichten selbst, ohne die Bibliothek des Programms,
 * und besteht auf dem, worauf auch Banken bestehen: Produktnummer, PIN, Verfahren, laufende Nummern und Dialogkennung.
 */
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { camt, mt940, type T } from './bank-samples.ts'
import { PATIENT } from './fake-http.ts'

export interface FakeAccount { iban: string; name?: string; holder?: string; currency?: string; /** Aufträge, die für dieses Konto erlaubt sind */ can?: string[]; tx: T[] }
export interface Method { id: number; name: string; /** Freigabe in der App statt TAN */ app?: boolean; /** Bezeichnung des Geräts ist Pflicht */ media?: boolean; /** Was der Kunde sieht: Startcode zum Blinken oder ein Bild */ flicker?: string; photo?: Buffer }
export interface FakeBank {
  url: string; blz: string; login: string; pin: string; tan: string; product: string; name: string; accounts: FakeAccount[]; methods: Method[]; media: string[]
  /** Wofür die Bank eine Freigabe will */ sca: { login: boolean; statements: boolean }; /** So viele Nachfragen, bis die Freigabe in der App da ist. `Infinity`: nie */ polls: number; format: 'camt' | 'mt940' | 'both'; maxDays: number
  mode: 'ok' | 'down' | 'html' | 'cut' | 'redirect' | 'maintenance' | 'slow' | 'pdf'; /** Auszüge auf mehrere Antworten verteilen */ split: boolean; /** Vergessene Kennungen dieses Programms */ forgetSystem: boolean; /** Kennung erst nach einer Freigabe vergeben */ lateSystem: boolean; locked: boolean; wrong: number
  /** Was angekommen ist: Auftrag, Verfahren, Zeitraum */ asked: { seg: string; method: number; from?: string; system: string; product: string; dialog: string; media?: string }[]; requests: number; dialogs: number; open: number; stop(): Promise<void>
}

// ---- Das Drahtformat ----
/** Teilt an einem Trenner, der nicht mit ? geschützt ist und nicht in Binärdaten steht. */
function cut(s: string, sep: string): string[] {
  const out: string[] = []
  let at = 0
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '?') { i++; continue }
    if (s[i] === '@') { const m = /^@(\d+)@/.exec(s.slice(i, i + 12)); if (m) i += m[0].length + Number(m[1]) - 1; continue }
    if (s[i] === sep) { out.push(s.slice(at, i)); at = i + 1 }
  }
  out.push(s.slice(at)); return out
}
const plain = (s = '') => (/^@\d+@/.test(s) ? s.replace(/^@\d+@/, '') : s.replace(/\?(.)/g, '$1')), esc = (s: string) => s.replace(/[?+:'@]/g, '?$&'), bin = (b: Uint8Array | string) => { const s = typeof b === 'string' ? b : Buffer.from(b).toString('latin1'); return `@${s.length}@${s}` }
interface Seg { id: string; version: number; el: string[][] }
const segments = (text: string): Seg[] => cut(text, "'").filter(Boolean).map((s) => { const [head, ...rest] = cut(s, '+'), h = cut(head, ':'); return { id: h[0], version: Number(h[2]), el: rest.map((e) => cut(e, ':')) } })

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FAAhKDveksOjmAAAAAElFTkSuQmCC', 'base64')
export const PHOTO: Method = { id: 913, name: 'photoTAN', photo: PNG }, APP: Method = { id: 922, name: 'SecureApp plus', app: true }, CHIP: Method = { id: 911, name: 'chipTAN optisch', flicker: '039870110490631098765432100812345678041,00' }, SMS: Method = { id: 920, name: 'smsTAN', media: true }

export async function fakeBank(o: Partial<FakeBank> = {}, port = 0): Promise<FakeBank> {
  interface Dialog { id: string; msg: number; method: number; user: boolean; ref?: string; what?: 'login' | 'order'; order?: Seg; polls: number; page: number; system: string; product: string; sync: boolean }
  const dialogs = new Map<string, Dialog>(), systems = new Set<string>(), number = (iban: string) => String(Number(iban.slice(12)))
  const server = createServer(PATIENT, async (q, r) => {
    const parts: Buffer[] = []; for await (const b of q) parts.push(b as Buffer)
    out.requests++
    if (out.mode === 'down') return void r.writeHead(503).end()
    if (out.mode === 'slow') return void setTimeout(() => { r.destroy() }, 50)
    if (out.mode === 'redirect') return void r.writeHead(307, { location: '/anderswo' }).end()
    if (out.mode === 'html') return void r.writeHead(200, { 'content-type': 'text/html' }).end('<!DOCTYPE html><title>Wartung</title>')
    const text = Buffer.from(Buffer.concat(parts).toString('ascii'), 'base64').toString('latin1')
    const send = (x: string) => { const b = Buffer.from(x, 'latin1').toString('base64'); r.writeHead(200, { 'content-type': 'text/plain' }).end(out.mode === 'cut' ? Buffer.from(x.slice(0, 40), 'latin1').toString('base64') : b) }
    send(answer(text))
  })
  const answer = (text: string): string => {
    const outer = segments(text), head = outer[0], dlg = plain(head.el[2][0]), no = Number(head.el[3][0]), box = outer.find((s) => s.id === 'HNVSD')
    if (head.id !== 'HNHBK' || Number(head.el[0][0]) !== text.length || !box) return reply('0', no, [], [['9000', 'Nachricht nicht lesbar']])
    const inner = segments(plain(box.el[0][0])), get = (id: string) => inner.find((s) => s.id === id), sig = get('HNSHK')!, sha = get('HNSHA')!
    const method = Number(sig.el[1][0]), pin = plain(sha.el[2]?.[0]), tan = plain(sha.el[2]?.[1]), idn = get('HKIDN'), vvb = get('HKVVB'), hktan = get('HKTAN'), user = plain(sig.el[10][2])
    let d = dialogs.get(dlg)
    if (!d) {
      if (dlg !== '0' || !idn || !vvb) return reply(dlg, no, [], [['9010', 'Dialogkennung unbekannt'], ['9800', 'Dialog abgebrochen']])
      d = { id: randomBytes(8).toString('hex'), msg: 0, method, user: false, polls: 0, page: 0, system: plain(idn.el[2][0]), product: plain(vvb.el[3][0]), sync: !!get('HKSYN') }
      dialogs.set(d.id, d); out.dialogs++; out.open++
    }
    const end = () => { if (dialogs.delete(d.id)) out.open-- }, refuse = (...c: [string, string][]) => { end(); return reply(d.id, no, [], [['9050', 'Die Nachricht enthält Fehler'], ...c, ['9800', 'Dialog abgebrochen']]) }
    if (no !== ++d.msg) return refuse(['9120', 'Nachrichtennummer falsch'])
    for (const s of inner) if (/^HK/.test(s.id) && s.id !== 'HKVVB') out.asked.push({ seg: s.id, method, system: d.system, product: d.product, dialog: d.id, ...(s.id === 'HKCAZ' || s.id === 'HKKAZ' ? { from: plain(s.el[3 - (s.id === 'HKKAZ' ? 1 : 0)]?.[0]) } : {}), ...(s.id === 'HKTAN' && s.el[10]?.[0] ? { media: plain(s.el[10][0]) } : {}) })
    // Falsche PIN: dreimal, dann ist der Zugang zu. Genau davor soll das Programm seinen Nutzer schützen.
    if (out.locked) return refuse(['9931', 'Ihr Zugang ist gesperrt'])
    if (user !== out.login || pin !== out.pin) { out.wrong++; if (out.wrong >= 3) out.locked = true; return refuse(['9942', 'PIN ungültig']) }
    out.wrong = 0
    if (out.mode === 'maintenance') return refuse(['9997', 'Wartungsarbeiten bis 6 Uhr'])
    if (d.product !== out.product) return refuse(['9078', 'Produkt nicht registriert'])
    if (method !== 999 && !out.methods.some((m) => m.id === method)) return refuse(['9380', 'Verfahren nicht zugelassen'])
    if (method !== d.method) return refuse(['9010', 'Verfahren gewechselt'])
    const m = out.methods.find((x) => x.id === method), allowed = ['3920', 'Zugelassene Zwei-Schritt-Verfahren für den Benutzer.', ...out.methods.map((x) => String(x.id))]
    const approval = (what: Dialog['what'], extra: string[] = []) => {
      d.ref = `R${randomBytes(6).toString('hex')}`; d.what = what; d.polls = 0
      const uc = m!.photo ? `\0\x09image/png${String.fromCharCode(m!.photo.length >> 8, m!.photo.length & 255)}${m!.photo.toString('latin1')}` : m!.flicker ?? ''
      return reply(d.id, no, [...extra, `HITAN:$:${hktan?.version ?? 7}:4+4++${d.ref}+${esc(m!.app ? 'Bitte geben Sie den Vorgang in Ihrer App frei.' : 'Bitte geben Sie die TAN ein.<br><b>Prüfen</b> Sie die Daten.')}+${uc ? bin(uc) : ''}++${esc(out.media[0] ?? '')}`], [['0010', 'Nachricht entgegengenommen']], [m!.app ? ['3955', 'Sicherheitsfreigabe erfolgt über anderen Kanal'] : ['0030', 'Auftrag empfangen - Sicherheitsfreigabe erforderlich']])
    }
    const welcome = (): string[] => {
      const sets = (v: number) => out.methods.filter((x) => (v === 7) === !!x.app).map((x) => `${x.id}:2:${x.name.replace(/\W/g, '').toUpperCase()}:${x.app ? 'Decoupled' : 'HHD'}::${esc(x.name)}:6:1:TAN:2048:J:1:N:0:0:N:N:00:${x.media ? 2 : 0}:N:${x.media ? out.media.length : 1}${x.app ? ':10:1:1:N:J' : ''}`).join(':')
      const can = [...(out.format !== 'mt940' ? ['HKCAZ'] : []), ...(out.format !== 'camt' ? ['HKKAZ'] : [])]
      return [
        `HIBPA:$:3:4+77+280:${out.blz}+${esc(out.name)}+1+1+300+500`,
        ...(sets(6) ? [`HITANS:$:6:4+1+1+0+N:N:0:${sets(6)}`] : []), ...(sets(7) ? [`HITANS:$:7:4+1+1+0+N:N:0:${sets(7)}`] : []),
        `HIPINS:$:1:4+1+1+0+5:20:6:Anmeldename:Kundennummer:${[...can, 'HKSPA', 'HKTAB', 'HKTAN', 'HKSAL'].map((s) => `${s}:${/CAZ|KAZ/.test(s) ? 'J' : 'N'}`).join(':')}`,
        ...(can.includes('HKCAZ') ? [`HICAZS:$:1:4+1+1+0+${out.maxDays}:N:N:${esc('urn:iso:std:iso:20022:tech:xsd:camt.052.001.08')}`] : []), ...(can.includes('HKKAZ') ? [`HIKAZS:$:6:4+1+1+0+${out.maxDays}:N:N`] : []),
        'HISPAS:$:1:4+1+1+0+J:N:N', 'HITABS:$:5:4+1+1+0', 'HIKIM:$:2:4+Hinweis+Ihre Bank gruesst Sie.',
        ...(d.sync && (m || !out.lateSystem) ? [`HISYN:$:4:5+${(() => { const s = `SYS${randomBytes(5).toString('hex')}`; systems.add(s); return s })()}`] : []),
        // Wer noch kein Verfahren gewählt hat, erfährt nichts über Konten.
        ...(m ? [`HIUPA:$:4:4+${esc(out.login)}+3+0`] : []),
        ...(m ? out.accounts : []).map((a) => `HIUPD:$:6:4+${number(a.iban)}::280:${out.blz}+${a.iban}+${esc(out.login)}+1+${a.currency ?? 'EUR'}+${esc(a.holder ?? 'Max Muster')}++${esc(a.name ?? 'Girokonto')}++${(a.can ?? can).map((s) => `${s}:1`).join('+')}`),
      ]
    }
    const data = (s: Seg): string => {
      const iban = plain(s.el[0][0]).startsWith('DE') ? plain(s.el[0][0]) : out.accounts.find((a) => number(a.iban) === plain(s.el[0][0]))?.iban, a = out.accounts.find((x) => x.iban === iban), from = plain(s.el[s.id === 'HKCAZ' ? 3 : 2]?.[0]), tx = (a?.tx ?? []).filter((t) => t.date.replaceAll('-', '') >= from)
      if (!a) return reply(d.id, no, [], [['9050', 'Fehler']], [['9210', 'Konto unbekannt']])
      if (!tx.length) return reply(d.id, no, [], [['0010', 'Nachricht entgegengenommen']], [['3010', 'Es liegen keine Umsätze vor']])
      const pages = out.split && tx.length > 1 ? [tx.slice(0, Math.ceil(tx.length / 2)), tx.slice(Math.ceil(tx.length / 2))] : [tx], mark = plain(s.el[s.id === 'HKCAZ' ? 6 : 5]?.[0]), page = mark ? Number(mark.slice(1)) : 0, list = pages[page], more = page + 1 < pages.length
      // Banken schicken je Buchungstag ein eigenes Dokument.
      const days = [...new Set(list.map((t) => t.date))], body = s.id === 'HKCAZ' ? `HICAZ:$:1:4+${iban}:COBADEFFXXX+${esc('urn:iso:std:iso:20022:tech:xsd:camt.052.001.08')}+${out.mode === 'pdf' ? bin('%PDF-1.4 kein Auszug') : days.map((x) => bin(camt(list.filter((t) => t.date === x), { version: '08', kind: '052', account: iban }))).join(':')}` : `HIKAZ:$:${s.version}:4+${bin(Buffer.from(mt940(list)).toString('latin1').replace(':25:12030000/0000202051', `:25:${out.blz}/${number(a.iban)}`))}`
      return reply(d.id, no, [body], [['0010', 'Nachricht entgegengenommen']], [more ? ['3040', 'Es liegen weitere Informationen vor', `P${page + 1}`] : ['0020', 'Auftrag ausgeführt']])
    }
    // Antwort auf eine Freigabe: TAN oder Nachfrage nach der App
    if (hktan && (plain(hktan.el[0][0]) === '2' || plain(hktan.el[0][0]) === 'S')) {
      if (plain(hktan.el[4]?.[0]) !== d.ref) return refuse(['9210', 'Auftragsreferenz unbekannt'])
      if (m!.app) {
        if (++d.polls < out.polls) return reply(d.id, no, [`HITAN:$:7:4+S++${d.ref}`], [['0010', 'Nachricht entgegengenommen']], [['3956', 'Starke Kundenauthentifizierung noch ausstehend']])
      } else if (tan !== out.tan) return refuse(['9941', 'TAN ungültig'])
      const what = d.what, order = d.order; d.ref = d.what = undefined
      if (what === 'login') { d.user = true; return reply(d.id, no, welcome(), [['0010', 'Nachricht entgegengenommen']], [['0020', 'Auftrag ausgeführt'], allowed]) }
      return data(order!)
    }
    if (idn) {
      if (d.system !== '0' && (out.forgetSystem || !systems.has(d.system))) { out.forgetSystem = false; return refuse(['9391', 'Kundensystem-ID unbekannt']) }
      if (m && !hktan) return refuse(['9075', 'Starke Kundenauthentifizierung notwendig'])
      // Eine Anfrage nur nach den Geräten braucht noch keine Freigabe.
      if (m && out.sca.login && plain(hktan!.el[1]?.[0]) !== 'HKTAB') { if (m.media && !out.media.includes(plain(hktan!.el[10]?.[0]))) return refuse(['9955', 'TAN-Medium unbekannt']); return approval('login') }
      d.user = true
      return reply(d.id, no, welcome(), [['0010', 'Nachricht entgegengenommen']], [['0020', 'Auftrag ausgeführt'], allowed, ...(m ? [['3076', 'Starke Kundenauthentifizierung nicht notwendig.']] : [])])
    }
    if (!d.user) return refuse(['9340', 'Keine Anmeldung'])
    if (get('HKEND')) { end(); return reply(d.id, no, [], [['0010', 'Nachricht entgegengenommen'], ['0100', 'Dialog beendet']]) }
    if (get('HKTAB')) return reply(d.id, no, [`HITAB:$:5:4+0${out.media.map((x) => `+M:1${':'.repeat(12)}${esc(x)}`).join('')}`], [['0010', 'Nachricht entgegengenommen']], [['0020', 'Auftrag ausgeführt']])
    if (get('HKSPA')) return reply(d.id, no, [`HISPA:$:1:4+${out.accounts.map((a) => `J:${a.iban}:COBADEFFXXX:${number(a.iban)}::280:${out.blz}`).join('+')}`], [['0010', 'Nachricht entgegengenommen']], [['0020', 'Auftrag ausgeführt']])
    const order = get('HKCAZ') ?? get('HKKAZ')
    if (!order) return refuse(['9130', 'Auftrag unbekannt'])
    if (m && out.sca.statements && !plain(order.el[order.id === 'HKCAZ' ? 6 : 5]?.[0])) { d.order = order; return approval('order') }
    return data(order)
  }
  const reply = (dialog: string, no: number, segs: string[], global: string[][], detail: string[][] = []): string => {
    const line = (l: string[][]) => l.map(([c, t, ...p]) => `${c}::${esc(t)}${p.map((x) => `:${esc(x)}`).join('')}`).join('+')
    const inner = [`HIRMG:$:2+${line(global)}`, ...(detail.length ? [`HIRMS:$:2:4+${line(detail)}`] : []), ...segs].map((s, i) => s.replace('$', String(i + 2))).join("'") + "'"
    const tail = `HNVSK:998:3+PIN:1+998+1+2::${'0'}+1:20261228:120000+2:2:13:@8@\0\0\0\0\0\0\0\0:5:1+280:${out.blz}:${esc(out.login)}:V:0:0+0'HNVSD:999:1+${bin(inner)}'HNHBS:99:1+${no}'`, start = `HNHBK:1:3+`, rest = `+300+${dialog}+${no}+${dialog}:${no}'`
    return `${start}${String(start.length + 12 + rest.length + tail.length).padStart(12, '0')}${rest}${tail}`
  }
  const out: FakeBank = {
    url: '', blz: '12030000', login: 'muster01', pin: 'Test-Pin?+:1', tan: '123456', product: 'TESTPRODUKT0000000000001', name: 'Testbank', accounts: [], methods: [APP], media: ['Mein Handy'], sca: { login: true, statements: false }, polls: 2, format: 'camt', maxDays: 90, mode: 'ok', split: false, forgetSystem: false, lateSystem: false, locked: false, wrong: 0,
    asked: [], requests: 0, dialogs: 0, open: 0, stop: () => new Promise((ok) => { server.closeAllConnections(); server.close(() => ok()) }), ...o,
  }
  await new Promise<void>((ok) => { server.listen(port, '127.0.0.1', ok) })
  out.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/fints`
  return out
}
