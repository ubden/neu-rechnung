import Big from 'big.js'
import type { DocLine, TaxCase } from './types.ts'
import { dec, plain } from './calc.ts'
import { fmtNum } from './format.ts'

/** Aufmaß: Räume einmal messen, jede Position nimmt sich daraus ihre Flächen. Gerechnet wird mit exakten Dezimalzahlen. */
export const TAKES = ['walls', 'ceiling', 'floor', 'perimeter'] as const
export type Take = (typeof TAKES)[number]
/** Fenster und Türen: ganz abziehen, nach VOB/C erst ab einer Einzelgröße oder gar nicht */
export const OPENING_RULES = ['all', '2.5', '0.1', 'none'] as const
export type OpeningRule = (typeof OPENING_RULES)[number]
export interface Opening { id: string; kind: 'window' | 'door'; n: string; w: string; h: string }
export interface Room { id: string; name: string; l: string; b: string; h: string; openings: Opening[] }
export interface FreeRow { id: string; text: string; formula: string }
export interface MeasurePos {
  id: string; name: string; description?: string; articleNo?: string; productId?: number; unit: string; unitPrice: string; gross?: string; discountPct?: string; taxCase: TaxCase; labor?: string
  /** Menge laut Auftrag oder Angebot und die Kennungen von dort */
  planned?: string; trace?: string[]
  /** Flächen aus allen Räumen, auch aus später hinzugefügten, außer den ausgenommenen */
  take: Take[]; skip: string[]; rule: OpeningRule; rows: FreeRow[]
}
export interface MeasureData {
  title: string; contactId?: number; customer: string; date: string; note?: string; prices?: 'gross'
  /** Auftrag oder Angebot, aus dem das Aufmaß stammt */ source?: { id: number; kind: 'order' | 'quote'; number: string; date: string }
  rooms: Room[]; positions: MeasurePos[]
}

type Tok = { n: Big; s: string } | { o: string }
const PI = new Big('3.14159265358979323846'), SCALE: Record<string, string> = { mm: '0.001', cm: '0.01', dm: '0.1' }
function tokens(raw: string): Tok[] | null {
  let s = raw.toLocaleLowerCase('de').trim().replace(/^=/, '').replace(/=.*$/, '').replace(/(\d{1,3}(?:\.\d{3})+)(?=,\d)/g, (m) => m.replace(/\./g, ''))
  s = s.replace(/[x×·⋅∙]/g, '*').replace(/[:÷]/g, '/').replace(/[–—−]/g, '-').trim()
  if (!s || s.length > 200) return null
  const re = /\s*(?:(\d+(?:[.,]\d+)?|[.,]\d+)(?:\s*(mm|cm|dm|m²|m2|m³|m3|qm|m)(?![a-zäöüß\d²³]))?|(pi|π)|([-+*/()^²³]))\s*/y, out: Tok[] = []
  while (re.lastIndex < s.length) {
    const m = re.exec(s)
    if (!m) return null
    if (m[1]) { const f = SCALE[m[2] ?? '']; out.push({ n: f ? dec(m[1]).times(f) : dec(m[1]), s: m[1].replace('.', ',').replace(/^,/, '0,') + (f ? ` ${m[2]}` : '') }) }
    else if (m[3]) out.push({ n: PI, s: 'π' })
    else out.push({ o: m[4] })
  }
  return out
}
/** Rechnet eine Formel wie "2 × (4,50 + 3,20) × 2,50" aus. `null` heißt: nicht lesbar. */
export function evaluate(raw: string): Big | null {
  const t = tokens(raw)
  if (!t?.length) return null
  let i = 0
  const op = (...o: string[]) => { const x = t[i]; return x && 'o' in x && o.includes(x.o) ? (i++, x.o) : undefined }
  const sum = (): Big => { let v = product(); for (let o = op('+', '-'); o; o = op('+', '-')) { const r = product(); v = o === '+' ? v.plus(r) : v.minus(r) } return v }
  const product = (): Big => {
    let v = sign()
    for (;;) {
      const o = op('*', '/'), x = t[i]
      if (o) { const r = sign(); if (o === '/' && r.eq(0)) throw new Error('0'); v = o === '*' ? v.times(r) : v.div(r) }
      else if (x && 'o' in x && x.o === '(') v = v.times(power())
      else return v
    }
  }
  const sign = (): Big => { const o = op('-', '+'); return o ? (o === '-' ? sign().neg() : sign()) : power() }
  const power = (): Big => {
    let v = atom()
    for (let o = op('²', '³', '^'); o; o = op('²', '³', '^')) {
      const x = o === '^' ? t[i++] : undefined, e = o === '²' ? 2 : o === '³' ? 3 : x && 'n' in x ? Number(x.n) : NaN
      if (!Number.isInteger(e) || e > 9) throw new Error('^')
      v = v.pow(e)
    }
    return v
  }
  const atom = (): Big => {
    const x = t[i++]
    if (x && 'n' in x) return x.n
    if (!x || x.o !== '(') throw new Error('?')
    const v = sum()
    if (!op(')')) throw new Error(')')
    return v
  }
  try { const v = sum(); return i === t.length ? v : null } catch { return null }
}
const SIGN: Record<string, string> = { '*': ' × ', '/': ' : ', '+': ' + ' }
/** Einheitliche Schreibweise für Bildschirm und Aufmaßblatt */
export function pretty(raw: string): string {
  const t = tokens(raw)
  if (!t) return raw.trim()
  return t.map((x, i) => { if ('n' in x) return x.s; const p = t[i - 1], unary = !p || ('o' in p && !')²³'.includes(p.o)); return x.o === '-' ? (unary ? '−' : ' − ') : x.o === '+' && unary ? '' : SIGN[x.o] ?? x.o }).join('')
}
/** Nachkommastellen je Einheit: Raummaß und Tonnen mit drei, alles andere mit zwei Stellen */
export const digits = (unit: string): number => (['MTQ', 'TNE'].includes(unit) ? 3 : 2)

export interface MRow { key: string; room?: string; part: Take | 'window' | 'door' | 'free'; n?: string; text: string; formula: string; value: string | null }
export interface Measured { rows: MRow[]; total: string; /** Räume, denen ein Maß fehlt */ missing: string[]; /** Nicht lesbare Formeln */ bad: number; /** Öffnungen, die nach der gewählten Regel übermessen wurden */ over: number }

const dim = (v: string): string | null => { const x = evaluate(v); return !x || x.lte(0) ? null : tokens(v)!.length === 1 ? fmtNum(plain(x), 2, 3) : `(${pretty(v)})` }
/** Misst eine Position: erst die Flächen aus den Räumen, dann die eigenen Zeilen. Jede Zeile wird gerundet, damit sich die Summe nachrechnen lässt. */
export function measure(pos: MeasurePos, rooms: Room[]): Measured {
  const out: Measured = { rows: [], total: '0', missing: [], bad: 0, over: 0 }, d = digits(pos.unit)
  const put = (r: Omit<MRow, 'value' | 'formula'>, formula: string) => { const v = evaluate(formula); if (!v) out.bad++; out.rows.push({ ...r, formula: pretty(formula), value: v && plain(v.round(d)) }) }
  if (pos.take.length) for (const r of rooms) {
    if (pos.skip.includes(r.id)) continue
    const l = dim(r.l), b = dim(r.b), h = dim(r.h), text = r.name.trim()
    for (const k of TAKES) {
      if (!pos.take.includes(k)) continue
      const f = k === 'walls' ? l && h && (b ? `2 × (${l} + ${b}) × ${h}` : `${l} × ${h}`) : k === 'perimeter' ? l && (b ? `2 × (${l} + ${b})` : l) : l && b && `${l} × ${b}`
      if (!f) { if (!out.missing.includes(text)) out.missing.push(text); continue }
      put({ key: `${r.id}-${k}`, room: r.id, part: k, text }, f)
      if (k !== 'walls' && k !== 'perimeter') continue
      for (const o of r.openings) {
        const w = dim(o.w), oh = dim(o.h), n = dec(o.n || '1')
        if (!w || n.lte(0) || (k === 'walls' ? !oh : o.kind !== 'door')) continue
        // VOB/C: Flächen erst über der genannten Einzelgröße abziehen, bei Längen Unterbrechungen erst über einem Meter.
        const single = k === 'walls' ? evaluate(`${w} × ${oh}`)! : evaluate(w)!
        if (pos.rule === 'none' || (pos.rule !== 'all' && single.lte(k === 'walls' ? pos.rule : '1'))) { out.over++; continue }
        put({ key: `${r.id}-${k}-${o.id}`, room: r.id, part: o.kind, n: plain(n), text }, `-${n.eq(1) ? '' : `${fmtNum(plain(n), 0, 2)} × `}${w}${k === 'walls' ? ` × ${oh}` : ''}`)
      }
    }
  }
  for (const r of pos.rows) if (r.formula.trim()) put({ key: r.id, part: 'free', text: r.text.trim() }, r.formula)
  out.total = plain(out.rows.reduce((s, r) => s.plus(dec(r.value ?? '0')), new Big(0)).round(d))
  return out
}
const SIZED = new Set(['MTR', 'MTK', 'MTQ', 'KMT', 'CMT'])
/** Menge für die Rechnung. Nicht gemessene Pauschalen und Stückzahlen zählen wie beauftragt, nicht gemessene Flächen und Längen gar nicht. */
export function billQty(pos: MeasurePos, m: Measured): { qty: string; how: 'measured' | 'planned' | 'none' } {
  if (m.rows.length) return { qty: m.total, how: 'measured' }
  return pos.planned && !SIZED.has(pos.unit) ? { qty: pos.planned, how: 'planned' } : { qty: '0', how: 'none' }
}
/** Abweichung von der beauftragten Menge in Prozent */
export const deviation = (planned: string | undefined, qty: string): string | null => (planned && !dec(planned).eq(0) ? plain(dec(qty).minus(dec(planned)).div(dec(planned)).times(100).round(1)) : null)
/** Was der Name schon verrät: "Wände streichen" nimmt die Wände, "Sockelleisten" den Umfang. Nur ein Vorschlag, jeder Knopf bleibt frei. */
export function guessTake(name: string, unit: string): Take[] {
  const s = name.toLocaleLowerCase('de').split(/[,;:(]/)[0], has = (r: RegExp) => r.test(s)
  if (unit === 'MTR') return has(/sockel|fu(ß|ss)leiste|randstreifen/) ? ['perimeter'] : []
  return unit !== 'MTK' ? [] : [...(has(/w[aä]nd/) ? ['walls' as const] : []), ...(has(/(?<!ab|be|ein|zu)decke/) ? ['ceiling' as const] : []), ...(has(/b[oö]den|parkett|laminat|estrich|vinyl|teppich/) ? ['floor' as const] : [])]
}
export const fromLine = (l: DocLine, id: string, rule: OpeningRule): MeasurePos => ({ id, name: l.name, description: l.description, articleNo: l.articleNo, productId: l.productId, unit: l.unit, unitPrice: l.unitPrice, gross: l.gross, discountPct: l.discountPct, taxCase: l.taxCase, labor: l.labor, planned: l.qty, trace: [...(l.trace ?? []), l.id], take: guessTake(l.name, l.unit), skip: [], rule, rows: [] })
