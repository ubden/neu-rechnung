/**
 * Direkt an ELSTER: die Nachricht, die ERiC prüft und sendet, und was seine Antworten bedeuten.
 * Aufbau nach den Schemas elster11 und UStVA der Steuerverwaltung. Ob etwas noch einmal gesendet werden darf, entscheidet `judge`: im Zweifel nicht.
 */
import { esc, latin9 } from './vat.ts'

export const ELSTER_KINDS = ['return', 'special', 'extension'] as const
/** Voranmeldung, Sondervorauszahlung (mit Antrag auf Dauerfristverlängerung) oder nur der Antrag */
export type ElsterKind = (typeof ELSTER_KINDS)[number]
/** Mit diesem Kennzeichen verwirft ELSTER die Daten nach der Prüfung. Sie erreichen kein Finanzamt. */
export const TEST_MARK = '700000004'
export interface ElsterSender { name: string; street: string; zip: string; city: string; phone?: string; email?: string }
export interface ElsterMessage {
  kind: ElsterKind; year: number; /** Nur bei der Voranmeldung: `2026-11` oder `2026-Q4` */ period?: string; taxNo: string
  /** Eigene Hersteller-ID aus fünf Ziffern */ maker: string; test: boolean; made: string; version: string; from: ElsterSender; corrected: boolean
  /** Kennzahlen der Voranmeldung ohne 09, 10 und 83 */ kz?: Record<string, string>; /** Kz 83 */ result?: string; /** Kz 38 in vollen Euro */ special?: string
}
const clip = (s: string | undefined, max: number): string => latin9((s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim()).slice(0, max).trim()
const el = (name: string, value: string): string => (value ? `<${name}>${esc(value)}</${name}>` : '')
const zero = (v: string): string => (/^-0(\.0+)?$/.test(v) ? v.slice(1) : v)
export const ustvaType = (year: number): string => `UStVA_${year}`
/** Nachricht für ERiC. Die Reihenfolge der Felder gibt das Schema vor. */
export function elsterXml(m: ElsterMessage): string {
  const s = m.from, name = clip(s.name, 45), street = clip(s.street, 30), zip = clip(s.zip, 12), city = clip(s.city, 30), phone = clip(s.phone, 20), email = clip(s.email, 70)
  const head = [name, street, '', '', '', zip, city, 'Deutschland', phone, email].map((x) => x.replaceAll(';', ',')).join(';')
  const tax = `<Steuernummer>${m.taxNo}</Steuernummer><Kz09>${m.maker}</Kz09>${m.corrected && m.kind !== 'extension' ? '<Kz10>1</Kz10>' : ''}`
  const figures = { ...m.kz, 83: m.result ?? '0.00' } as Record<string, string>
  const body = m.kind === 'return'
    ? `<Umsatzsteuervoranmeldung><Jahr>${m.year}</Jahr><Zeitraum>${m.period![5] === 'Q' ? `4${m.period![6]}` : m.period!.slice(5)}</Zeitraum>${tax}${Object.keys(figures).sort((a, b) => Number(a) - Number(b)).map((k) => `<Kz${k}>${zero(figures[k])}</Kz${k}>`).join('')}</Umsatzsteuervoranmeldung>`
    : m.kind === 'special' ? `<Umsatzsteuersondervorauszahlung><Jahr>${m.year}</Jahr>${tax}<Kz38>${m.special}</Kz38></Umsatzsteuersondervorauszahlung>`
      : `<Dauerfristverlaengerung><Jahr>${m.year}</Jahr>${tax}</Dauerfristverlaengerung>`
  return '<?xml version="1.0" encoding="UTF-8"?>\n<Elster xmlns="http://www.elster.de/elsterxml/schema/v11">'
    + `<TransferHeader version="11"><Verfahren>ElsterAnmeldung</Verfahren><DatenArt>UStVA</DatenArt><Vorgang>send-Auth</Vorgang>${m.test ? `<Testmerker>${TEST_MARK}</Testmerker>` : ''}<HerstellerID>${m.maker}</HerstellerID><DatenLieferant>${esc(head)}</DatenLieferant><Datei><Verschluesselung>CMSEncryptedData</Verschluesselung><Kompression>GZIP</Kompression></Datei></TransferHeader>`
    + `<DatenTeil><Nutzdatenblock><NutzdatenHeader version="11"><NutzdatenTicket>1</NutzdatenTicket><Empfaenger id="F">${m.taxNo.slice(0, 4)}</Empfaenger><Hersteller><ProduktName>Neu-Rechnung</ProduktName><ProduktVersion>${esc(m.version)}</ProduktVersion></Hersteller></NutzdatenHeader><Nutzdaten>`
    + `<Anmeldungssteuern xmlns="http://finkonsens.de/elster/elsteranmeldung/ustva/v${m.year}" version="${m.year}"><Erstellungsdatum>${m.made.replaceAll('-', '')}</Erstellungsdatum><DatenLieferant>${el('Name', name)}${el('Strasse', street)}${el('PLZ', zip)}${el('Ort', city)}${el('Telefon', phone)}${el('Email', email)}</DatenLieferant><Steuerfall>${body}</Steuerfall></Anmeldungssteuern>`
    + '</Nutzdaten></Nutzdatenblock></DatenTeil></Elster>\n'
}

// ---- Antworten lesen ----
const plain = (s: string): string => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;')).replace(/<[^>]*>/g, '').replace(/&#(x?)([0-9a-f]+);/gi, (_, x: string, n: string) => { const c = parseInt(n, x ? 16 : 10); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : '' }).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
const all = (xml: string, tag: string): string[] => [...xml.matchAll(new RegExp(`<(?:[\\w.-]+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${tag}>`, 'g'))].map((m) => m[1])
const one = (xml: string, tag: string): string => plain(all(xml, tag)[0] ?? '')
export interface ElsterNote { /** Kennzahl, wenn die Meldung zu einem Feld gehört */ kz: string | null; text: string }
/** Fehler und Hinweise der amtlichen Prüfung */
export function notesOf(xml: string): { errors: ElsterNote[]; hints: ElsterNote[] } {
  const read = (tag: string): ElsterNote[] => {
    const out: ElsterNote[] = []
    for (const x of all(xml, tag)) { const text = one(x, 'Text') || one(x, 'RegelName'), kz = /Kz(\d{2,3})/.exec(one(x, 'Feldidentifikator'))?.[1] ?? null; if (text && !out.some((o) => o.text === text)) out.push({ kz, text: text.slice(0, 600) }) }
    return out.slice(0, 30)
  }
  return { errors: read('FehlerRegelpruefung'), hints: read('Hinweis') }
}
/** `45, 2, 6, 0` wird zu `45.2.6.0` */
export function ericVersionOf(xml: string): string | null {
  const libs = all(xml, 'Bibliothek'), own = libs.find((x) => /ericapi/i.test(one(x, 'Name'))) ?? libs[0], v = own && /\d+(?:\s*[.,]\s*\d+){2,3}/.exec(one(own, 'Produktversion'))?.[0]
  return v ? v.replace(/\s*[.,]\s*/g, '.') : null
}
/** Letzter Tag, an dem das Zertifikat gilt */
export function certUntil(xml: string): string | null {
  const s = one(xml, 'GueltigBis'), de = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(s), iso = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(s)
  return de ? `${de[3]}-${de[2]}-${de[1]}` : iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : null
}

// ---- Bewerten ----
/** Antwort des ELSTER-Servers, von ERiC zerlegt */
export interface ElsterServer { ticket: string; code: string; text: string; /** Fehler einzelner Datensätze als XML */ items: string; raw: string }
/** Was der Prozess mit ERiC meldet. `at` ist der Schritt, in dem er stehen blieb. */
export interface EricAnswer { at: 'start' | 'cert' | 'check' | 'send'; code: number; text: string; result: string; version: string | null; cert?: string; server?: ElsterServer }
export type ElsterReason = 'elster_rules' | 'elster_pin' | 'elster_cert' | 'elster_maker' | 'elster_update' | 'elster_beta' | 'elster_offline' | 'elster_rejected' | 'elster_eric' | 'elster_unclear'
export interface Verdict { is: 'ok' | 'failed' | 'unknown'; reason?: ElsterReason; detail?: string; ticket?: string }
export const RULES = 610001002, HINTS = 610001003
const KNOWN: Record<number, ElsterReason> = {
  [RULES]: 'elster_rules', 610001016: 'elster_maker', 610301202: 'elster_maker', 610001019: 'elster_beta', 610001020: 'elster_beta', 610001851: 'elster_update', 610201106: 'elster_pin', 610201205: 'elster_pin',
  610101276: 'elster_offline', 610101278: 'elster_offline', 610101280: 'elster_offline', 610101282: 'elster_offline',
}
/** Steht fest, bevor ERiC eine Verbindung aufbaut */
const BEFORE = new Set([HINTS, 610001014, 610001025, 610001034, 610001035, 610001036, 610001037, 610001038, 610001039, 610001042, 610001045, 610001081, 610001082, 610001083, 610001084, 610001228, 610001229, 610001869, 610201105, 610201107, 610201111, 610201112, 610301200])
/** Der Server hat geantwortet und abgelehnt */
const REFUSED = new Set([610101210, 610101292])
const words = (a: EricAnswer): string => [plain(a.text), a.code ? `(${a.code})` : ''].filter(Boolean).join(' ').slice(0, 500)
const crypto = (code: number): boolean => code >= 610201016 && code <= 610201232
/** Fehler aus der Antwort des Servers, in seinen Worten */
function refusal(s: ElsterServer): string {
  const items = all(s.items, 'Fehler').filter((x) => !/^0+$/.test(one(x, 'Code'))).map((x) => [one(x, 'Meldung'), one(x, 'Code') && `(${one(x, 'Code')})`].filter(Boolean).join(' '))
  return [/^0+$/.test(s.code) ? '' : [plain(s.text), s.code && `(${s.code})`].filter(Boolean).join(' '), ...items].filter(Boolean).join(' ').slice(0, 500)
}
export function judge(a: EricAnswer): Verdict {
  const detail = words(a)
  if (a.at !== 'send') {
    if (!a.code) return { is: 'ok' }
    return { is: 'failed', reason: KNOWN[a.code] ?? (a.at === 'cert' || crypto(a.code) ? 'elster_cert' : 'elster_eric'), detail }
  }
  // Die Quittung des Servers zählt mehr als der Rückgabewert: Auch wenn danach das PDF misslingt, ist die Meldung angekommen.
  const s = a.server, said = s ? refusal(s) : ''
  if (s?.ticket && /^0+$/.test(s.code) && !said) return { is: 'ok', ticket: s.ticket }
  if (REFUSED.has(a.code) && s && said) return { is: 'failed', reason: 'elster_rejected', detail: said }
  if (KNOWN[a.code]) return { is: 'failed', reason: KNOWN[a.code], detail }
  if (BEFORE.has(a.code)) return { is: 'failed', reason: crypto(a.code) ? 'elster_cert' : 'elster_eric', detail }
  return { is: 'unknown', reason: 'elster_unclear', detail: said || detail }
}
