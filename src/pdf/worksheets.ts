import type { Company, Party } from '../core/types.ts'
import { dec } from '../core/calc.ts'
import { fmtDate, fmtNum } from '../core/format.ts'
import { billQty, digits, measure, type MeasureData, type MRow } from '../core/measure.ts'
import { unitLabel } from '../core/units.ts'
import { hm, type TimeEntry } from '../core/worktime.ts'
import { GREY, H, INK, L, R, sheet, type Col, type Sheet } from './sheet.ts'

export interface SheetHead { company: Company; partner: Pick<Party, 'name' | 'street' | 'zip' | 'city'>; /** Rechnung, zu der das Blatt gehört */ number?: string; numberDate?: string; fontsDir: string; /** Zeilen für Unterschriften */ sign?: boolean }
export interface TimeSheet extends SheetHead {
  rows: (TimeEntry & { billed: number })[]
  /** Summen je Tätigkeit, `qty` in Dezimalstunden wie in der Rechnung */
  sums: { name: string; minutes: number; qty: string }[]
}
const partyLines = (p: SheetHead['partner']) => [p.name, p.street, [p.zip, p.city].filter(Boolean).join(' ')].filter(Boolean).join('\n')
/** Kopf mit Titel, eigenem Namen und zwei Spalten mit Angaben */
function heading(s: Sheet, title: string, h: SheetHead, right: [string, string][]): void {
  s.y += s.text(title, L, { f: 'B', size: 17 }) + 3
  s.y += s.text([h.company.name, h.company.street, [h.company.zip, h.company.city].filter(Boolean).join(' '), h.company.phone].filter(Boolean).join(', '), L, { color: GREY, size: 8 }) + 14
  const top = s.y, x = L + 290
  s.y += s.text('Auftraggeber', L, { color: GREY, size: 7.5 }) + 1; s.y += s.text(partyLines(h.partner), L, { width: 270 })
  const end = s.y; s.y = top
  for (const [k, v] of right) if (v) { s.text(k, x, { color: GREY, width: 74 }); s.y += s.text(v, x + 78, { width: R - x - 78 }) + 2 }
  s.y = Math.max(end, s.y) + 16
}
/** Stundennachweis zur Rechnung oder Stundenlohnzettel zum Unterschreiben (§ 15 Abs. 3 VOB/B). Preise stehen nur in der Rechnung. */
export async function timeSheetPdf(x: TimeSheet): Promise<Uint8Array> {
  const title = x.number ? 'Stundennachweis' : 'Stundenzettel', who = x.rows.some((r) => r.person), rounded = x.rows.some((r) => r.billed !== r.minutes), clocks = x.rows.some((r) => r.start && r.end)
  const projects = [...new Set(x.rows.map((r) => r.project).filter(Boolean))], days = x.rows.map((r) => r.date).sort(), period = days.length ? (days[0] === days[days.length - 1] ? fmtDate(days[0]) : `${fmtDate(days[0])} bis ${fmtDate(days[days.length - 1])}`) : ''
  // Von rechts nach links verteilt, die Tätigkeit bekommt den Rest.
  let edge = R
  const right = (t: string, w: number, num = true): Col => { edge -= w; const k = { t, x: edge, w: w - 8, right: num }; return k }
  const cBilled = rounded ? right('Berechnet', 56) : null, cDur = right('Dauer', 46), cWho = who ? right('Wer', 84, false) : null
  let from = L + 62
  const cClock: Col | null = clocks ? { t: 'Uhrzeit', x: from, w: 78 } : null
  if (clocks) from += 86
  const cols = [{ t: 'Datum', x: L, w: 58 }, cClock, { t: 'Tätigkeit', x: from, w: edge - from - 8 }, cWho, cDur, cBilled].filter((k): k is Col => !!k)
  return sheet({ title: `${title}${x.number ? ` ${x.number}` : ''}`, author: x.company.name, footer: `${x.company.name}, ${title}${x.number ? ` zu ${x.number}` : ''}`, fontsDir: x.fontsDir }, (s) => {
    heading(s, title, x, [['Rechnung', x.number ? `${x.number}${x.numberDate ? ` vom ${fmtDate(x.numberDate)}` : ''}` : ''], ['Zeitraum', period], [projects.length > 1 ? 'Projekte' : 'Projekt', projects.join(', ')]])
    s.head(cols)
    let day = ''
    for (const r of x.rows) {
      s.need(34)
      const first = r.date !== day, sub = [projects.length > 1 && r.project, r.note.trim()].filter(Boolean).join('\n')
      const cells = [first ? fmtDate(r.date) : '', ...(clocks ? [r.start && r.end ? `${r.start} bis ${r.end}${r.pause ? `\nPause ${hm(r.pause)}` : ''}` : ''] : []), r.activity || 'Arbeitszeit', ...(who ? [r.person] : []), hm(r.minutes), ...(rounded ? [hm(r.billed)] : [])]
      let h = s.row(cols, cells)
      if (sub) { const k = cols[clocks ? 2 : 1], y = s.y; s.y += s.doc.font('R').fontSize(9).heightOfString(cells[clocks ? 2 : 1], { width: k.w, lineGap: 1.2 }); const hs = s.text(sub, k.x, { width: k.w, size: 8, color: GREY }); h = Math.max(h, s.y - y + hs); s.y = y }
      day = r.date; s.y += h + 4; s.rule(); s.y += 5
    }
    s.head(null); s.need(40 + x.sums.length * 14); s.y += 4
    const sum: Col[] = [{ t: '', x: L + 200, w: 170 }, { t: '', x: L + 372, w: 50, right: true }, { t: '', x: R - 70, w: 62, right: true }]
    if (x.sums.length > 1) for (const k of x.sums) s.y += s.row(sum, [k.name, hm(k.minutes), `${fmtNum(k.qty)} Std.`]) + 3
    s.rule(INK, L + 200); s.y += 4
    s.y += s.row(sum, ['Summe', hm(x.sums.reduce((n, k) => n + k.minutes, 0)), `${fmtNum(x.sums.reduce((n, k) => n.plus(dec(k.qty)), dec(0)).toFixed())} Std.`], { f: 'B', size: 10 }) + 6
    if (x.sign) { s.y += 6; s.y += s.text('Die aufgeführten Stunden sind geleistet und werden anerkannt.', L, { color: GREY, size: 8 }); s.sign(['Datum, Unterschrift Auftragnehmer', 'Datum, Unterschrift Auftraggeber']) }
  })
}

const PART: Record<MRow['part'], string> = { walls: 'Wände', ceiling: 'Decke', floor: 'Boden', perimeter: 'Umfang', window: 'Fenster', door: 'Tür', free: '' }
const rowText = (r: MRow): string => { const p = r.part === 'window' || r.part === 'door' ? `abzüglich ${r.n && r.n !== '1' ? `${r.n.replace('.', ',')} ` : ''}${r.part === 'door' && r.n && r.n !== '1' ? 'Türen' : PART[r.part]}` : PART[r.part]; return [r.text, p].filter(Boolean).join(': ') }
export interface MeasureSheet extends SheetHead { data: MeasureData; /** Nur diese Positionen */ only?: Set<string>; /** Leeres Blatt für die Baustelle */ blank?: boolean }
/** Aufmaßblatt mit nachrechenbaren Zeilen, wie es § 14 Abs. 1 VOB/B zur Rechnung verlangt */
export async function measurePdf(x: MeasureSheet): Promise<Uint8Array> {
  const d = x.data, src = d.source, cols: Col[] = [{ t: 'Raum, Bauteil', x: L + 22, w: 190 }, { t: 'Berechnung', x: L + 218, w: 196 }, { t: 'Ergebnis', x: R - 80, w: 80, right: true }]
  const list = d.positions.filter((p) => !x.only || x.only.has(p.id))
  return sheet({ title: `Aufmaß${x.number ? ` ${x.number}` : ''}`, author: x.company.name, footer: `${x.company.name}, Aufmaß${d.title ? ` ${d.title}` : ''}${x.number ? ` zu ${x.number}` : ''}`.slice(0, 90), fontsDir: x.fontsDir }, (s) => {
    heading(s, 'Aufmaß', x, [['Baustelle', d.title], ['Aufgemessen', x.blank ? '____________________' : fmtDate(d.date)], [src?.kind === 'quote' ? 'Angebot' : 'Auftrag', src ? `${src.number} vom ${fmtDate(src.date)}` : ''], ['Rechnung', x.number ? `${x.number}${x.numberDate ? ` vom ${fmtDate(x.numberDate)}` : ''}` : '']])
    s.head(cols)
    const empty = (n: number) => { for (let i = 0; i < n; i++) { s.need(24); s.y += 19; s.rule(undefined, L + 22) } s.y += 8 }
    list.forEach((p, i) => {
      const m = measure(p, d.rooms), q = billQty(p, m), u = unitLabel(p.unit), k = digits(p.unit), left = x.blank || q.how === 'none' ? '' : `${fmtNum(q.qty, q.how === 'measured' ? k : 0, 4)} ${u}`
      s.need(x.blank ? 120 : 52)
      s.text(String(d.positions.indexOf(p) + 1), L, { f: 'S', width: 20 }); s.text(left, R - 120, { f: 'B', width: 120, right: true }); s.y += s.text(p.name || ' ', L + 22, { f: 'S', width: 340 }) + 1
      if (p.planned) s.y += s.text(`${src?.kind === 'quote' ? 'Angeboten' : 'Beauftragt'}: ${fmtNum(p.planned, 0, 4)} ${u}${q.how === 'planned' && !x.blank ? ', unverändert berechnet' : ''}`, L + 22, { color: GREY, size: 8 }) + 1
      s.y += 4
      if (x.blank) { empty(5); return }
      for (const r of m.rows) { s.need(20); s.y += s.row(cols, [rowText(r), r.formula, r.value === null ? '?' : fmtNum(r.value, k).replace('-', '−')], { size: 8.5 }) + 3 }
      if (m.over) s.y += s.text(p.rule === 'none' ? 'Öffnungen sind nicht abgezogen.' : p.take.includes('walls') ? `Öffnungen bis ${fmtNum(p.rule)} m² Einzelgröße sind übermessen (VOB/C).` : 'Unterbrechungen bis 1 m Länge sind übermessen (VOB/C).', L + 22, { size: 7.5, color: GREY }) + 2
      s.y += 4; if (i < list.length - 1) s.rule(); s.y += 8
    })
    if (x.blank && !list.length) empty(Math.floor((H - 160 - s.y) / 19))
    if (d.note && !x.blank) { s.need(40); s.y += s.text(d.note, L, { color: GREY, size: 8.5 }) + 4 }
    s.head(null)
    if (x.sign || x.blank) s.sign(['Datum, Unterschrift Auftragnehmer', 'Datum, Unterschrift Auftraggeber'])
  })
}
