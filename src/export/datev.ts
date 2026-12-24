/** DATEV-Format (EXTF 700, Kategorie 21, Buchungsstapel Version 13) nach developer.datev.de, Stand Dezember 2026. */
import { dec } from '../core/calc.ts'
export interface Booking {
  /** Betrag mit Vorzeichen, "119.00". Negative Beträge drehen Soll und Haben. */
  amount: string; account: string; contra: string; date: string; ref: string; ref2?: string; text: string; serviceDate?: string; euVatId?: string; dueDate?: string
  /** Steuerschlüssel. Für Fernverkäufe über OSS 240, dann nennt `euVatId` nur das Land und `euRate` dessen Satz (DATEV-Dokument 1020263). */ key?: string; euRate?: string
}
export interface DatevHeader { consultant: string; client: string; fiscalYearStart: string; accountLength: number; from: string; to: string; chart: 'SKR03' | 'SKR04'; label: string; createdAt: Date }

const seq = (n: number, f: (i: number) => string[]) => Array.from({ length: n }, (_, i) => f(i + 1)).flat()
export const COLUMNS: string[] = [
  'Umsatz (ohne Soll/Haben-Kz)', 'Soll/Haben-Kennzeichen', 'WKZ Umsatz', 'Kurs', 'Basis-Umsatz', 'WKZ Basis-Umsatz', 'Konto', 'Gegenkonto (ohne BU-Schlüssel)', 'BU-Schlüssel', 'Belegdatum', 'Belegfeld 1', 'Belegfeld 2', 'Skonto', 'Buchungstext', 'Postensperre',
  'Diverse Adressnummer', 'Geschäftspartnerbank', 'Sachverhalt', 'Zinssperre', 'Beleglink', ...seq(8, (i) => [`Beleginfo - Art ${i}`, `Beleginfo - Inhalt ${i}`]), 'KOST1 - Kostenstelle', 'KOST2 - Kostenstelle', 'Kost-Menge', 'EU-Land u. UStID (Bestimmung)', 'EU-Steuersatz (Bestimmung)',
  'Abw. Versteuerungsart', 'Sachverhalt L+L', 'Funktionsergänzung L+L', 'BU 49 Hauptfunktionstyp', 'BU 49 Hauptfunktionsnummer', 'BU 49 Funktionsergänzung', ...seq(20, (i) => [`Zusatzinformation - Art ${i}`, `Zusatzinformation- Inhalt ${i}`]), 'Stück', 'Gewicht', 'Zahlweise', 'Forderungsart',
  'Veranlagungsjahr', 'Zugeordnete Fälligkeit', 'Skontotyp', 'Auftragsnummer', 'Buchungstyp', 'USt-Schlüssel (Anzahlungen)', 'EU-Land (Anzahlungen)', 'Sachverhalt L+L (Anzahlungen)', 'EU-Steuersatz (Anzahlungen)', 'Erlöskonto (Anzahlungen)', 'Herkunft-Kz', 'Buchungs GUID', 'KOST-Datum', 'SEPA-Mandatsreferenz',
  'Skontosperre', 'Gesellschaftername', 'Beteiligtennummer', 'Identifikationsnummer', 'Zeichnernummer', 'Postensperre bis', 'Bezeichnung SoBil-Sachverhalt', 'Kennzeichen SoBil-Buchung', 'Festschreibung', 'Leistungsdatum', 'Datum Zuord. Steuerperiode', 'Fälligkeit', 'Generalumkehr (GU)', 'Steuersatz', 'Land',
  'Abrechnungsreferenz', 'BVV-Position', 'EU-Land u. UStID (Ursprung)', 'EU-Steuersatz (Ursprung)', 'Abw. Skontokonto',
]
const at = (name: string) => COLUMNS.indexOf(name)
const span = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i)
/** Textfelder (Zählung ab 1). Auch leer stehen sie in Anführungszeichen, sonst warnt das DATEV-Format-Prüfprogramm. */
const TEXT = new Set([2, 3, 6, 9, 11, 12, 14, 16, ...span(20, 38), 40, 42, ...span(48, 87), 91, 95, 96, 98, 102, 103, 105, 107, 109, 110, 112, 118, 120, 121, 123])

const HIGH = '\u20ac\0\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\0\u017d\0\0\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\0\u017e\u0178'
const TRANSLIT: Record<string, string> = { ş: 's', Ş: 'S', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ł: 'l', Ł: 'L', đ: 'd', Đ: 'D' }
/** Windows-1252. Türkische und andere fehlende Zeichen werden lesbar umgeschrieben statt ersetzt. */
export function cp1252(s: string): Uint8Array {
  const out: number[] = []
  const put = (c: string): boolean => {
    const n = c.codePointAt(0)!
    if (n < 0x80 || (n >= 0xa0 && n <= 0xff)) { out.push(n); return true }
    const i = HIGH.indexOf(c); if (i >= 0 && c !== '\0') { out.push(0x80 + i); return true }
    return false
  }
  for (const c of s) if (!put(c)) for (const x of TRANSLIT[c] ?? c.normalize('NFD').replace(/\p{M}/gu, '')) if (!put(x)) out.push(0x3f)
  return new Uint8Array(out)
}
const q = (s: string) => `"${s.replace(/[\u0000-\u001f]+/g, ' ').replace(/"/g, '""')}"`
const ymd = (iso: string) => iso.replaceAll('-', '')
const dmy = (iso: string) => `${iso.slice(8, 10)}${iso.slice(5, 7)}${iso.slice(0, 4)}`
/** Belegfeld 1 erlaubt nur Buchstaben, Ziffern und $ & % * + - / _ */
export const belegfeld = (s: string, max = 36) => s.replace(/[^A-Za-z0-9_$&%*+\-/]/g, '').slice(0, max)

export function bookingBatch(h: DatevHeader, bookings: Booking[]): Uint8Array {
  const p = (n: number, l = 2) => String(n).padStart(l, '0'), t = h.createdAt
  const stamp = `${t.getFullYear()}${p(t.getMonth() + 1)}${p(t.getDate())}${p(t.getHours())}${p(t.getMinutes())}${p(t.getSeconds())}${p(t.getMilliseconds(), 3)}`
  const header = ['"EXTF"', '700', '21', '"Buchungsstapel"', '13', stamp, '', '"RE"', '""', '""', h.consultant, h.client, ymd(h.fiscalYearStart), String(h.accountLength), ymd(h.from), ymd(h.to), q(h.label.replace(/[^\w.\-/ ]/g, '').slice(0, 30)), '""', '1', '0', '0', '"EUR"', '', '""', '', '', q(h.chart.slice(3)), '', '', '""', '"Neu-Rechnung"']
  const rows = bookings.map((b) => {
    const r = COLUMNS.map((_, i): string => (TEXT.has(i + 1) ? '""' : '')), negative = b.amount.startsWith('-'), set = (n: string, v: string) => { r[at(n)] = v }
    set('Umsatz (ohne Soll/Haben-Kz)', b.amount.replace('-', '').replace('.', ',')); set('Soll/Haben-Kennzeichen', negative ? '"H"' : '"S"'); set('WKZ Umsatz', '"EUR"')
    set('Konto', b.account); set('Gegenkonto (ohne BU-Schlüssel)', b.contra); set('Belegdatum', `${b.date.slice(8, 10)}${b.date.slice(5, 7)}`)
    set('Belegfeld 1', q(belegfeld(b.ref))); set('Belegfeld 2', q(belegfeld(b.ref2 ?? '', 12))); set('Buchungstext', q(b.text.slice(0, 60)))
    if (b.euVatId) set('EU-Land u. UStID (Bestimmung)', q(b.euVatId.slice(0, 15)))
    if (b.key) set('BU-Schlüssel', q(b.key.padStart(4, '0')))
    if (b.euRate) set('EU-Steuersatz (Bestimmung)', dec(b.euRate).toFixed(2).replace('.', ',').padStart(5, '0'))
    if (b.dueDate) set('Fälligkeit', dmy(b.dueDate))
    if (b.serviceDate) { set('Leistungsdatum', dmy(b.serviceDate)); set('Datum Zuord. Steuerperiode', dmy(b.serviceDate)) }
    set('Festschreibung', '0')
    return r.join(';')
  })
  return cp1252([header.join(';'), COLUMNS.join(';'), ...rows].join('\r\n') + '\r\n')
}
