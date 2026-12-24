import type { Barcode } from './barcode.ts'

/** Etikettenbogen oder Rolle, alle Maße in Millimetern */
export interface LabelFormat {
  id: string; kind: 'sheet' | 'roll'; w: number; h: number
  /** Bogen: Anzahl, Abstand von Etikett zu Etikett und Rand. Ohne Rand liegt das Raster mittig auf A4. */
  cols?: number; rows?: number; dx?: number; dy?: number; left?: number; top?: number
  /** Rolle: Das Band ist so breit wie das Etikett hoch, deshalb wird quer gedruckt. */
  turn?: boolean
  /** Auflösung des Etikettendruckers. Balken sind immer ganze Druckpunkte breit. */
  dpi?: 203 | 300
  /** Bestellnummern gängiger Hersteller mit diesem Maß */
  fits?: string
}
export type CustomFormat = Omit<LabelFormat, 'id' | 'fits'>
export interface LabelPrefs { format: string; design: string; /** Feinabgleich für Bögen */ dx: number; dy: number; custom?: CustomFormat; /** Erstes freies Etikett auf dem angebrochenen Bogen */ next?: number }

const sheet = (w: number, h: number, cols: number, rows: number, dx: number, fits: string): LabelFormat => ({ id: `a4-${cols * rows}`, kind: 'sheet', w, h, cols, rows, dx, dy: h, fits })
const roll = (id: string, w: number, h: number, dpi: 203 | 300, fits: string, turn = false): LabelFormat => ({ id, kind: 'roll', w, h, dpi, fits, ...(turn ? { turn } : {}) })
export const FORMATS: LabelFormat[] = [
  sheet(35.6, 16.9, 5, 16, 38.1, 'L4732'), sheet(38.1, 21.2, 5, 13, 40.6, 'L7651, L7551'), sheet(45.7, 21.2, 4, 12, 48.3, 'L4736'), sheet(45.7, 25.4, 4, 10, 48.3, 'L7654, L4770'),
  sheet(70, 25, 3, 11, 70, ''), { ...sheet(70, 36, 3, 8, 70, '3475'), id: 'a4-24-36' }, sheet(70, 37, 3, 8, 70, '3474'), sheet(63.5, 38.1, 3, 7, 66.04, 'L7160'), sheet(99.1, 33.9, 2, 8, 101.6, 'L7162'), sheet(99.1, 38.1, 2, 7, 101.6, 'L7163'), sheet(105, 57, 2, 5, 105, '3425'),
  roll('dk-11209', 62, 29, 300, 'Brother DK-11209'), roll('dk-11201', 90, 29, 300, 'Brother DK-11201', true), roll('dk-11208', 90, 38, 300, 'Brother DK-11208', true),
  roll('dymo-11354', 57, 32, 300, 'Dymo 11354'), roll('dymo-11355', 51, 19, 300, 'Dymo 11355'), roll('dymo-99010', 89, 28, 300, 'Dymo 99010', true), roll('dymo-99012', 89, 36, 300, 'Dymo 99012', true),
  roll('r-40x30', 40, 30, 203, 'Zebra, Honeywell, TSC'), roll('r-50x25', 50, 25, 203, 'Zebra, Honeywell, TSC'), roll('r-50x30', 50, 30, 203, 'Zebra, Honeywell, TSC'), roll('r-57x32', 57, 32, 203, 'Zebra, Honeywell, TSC'), roll('r-100x50', 100, 50, 203, 'Zebra, Honeywell, TSC'),
]
const clamp = (v: unknown, lo: number, hi: number, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb)
export const DEFAULT_CUSTOM: CustomFormat = { kind: 'roll', w: 50, h: 30, dpi: 203 }
export function sanitizeFormat(x?: Partial<CustomFormat> | null): CustomFormat {
  const c = x ?? {}, w = clamp(c.w, 8, 210, 50), h = clamp(c.h, 8, 297, 30)
  if (c.kind !== 'sheet') return { kind: 'roll', w, h, dpi: c.dpi === 300 ? 300 : 203, ...(c.turn ? { turn: true } : {}) }
  const cols = Math.round(clamp(c.cols, 1, 20, 3)), rows = Math.round(clamp(c.rows, 1, 40, 8)), opt = (v: unknown, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, hi, 0) : undefined)
  return { kind: 'sheet', w, h, cols, rows, dx: clamp(c.dx, w, 210, w), dy: clamp(c.dy, h, 297, h), left: opt(c.left, 200), top: opt(c.top, 290) }
}
export const formatOf = (p: Pick<LabelPrefs, 'format' | 'custom'>): LabelFormat => (p.format === 'custom' ? { id: 'custom', ...sanitizeFormat(p.custom) } : FORMATS.find((f) => f.id === p.format) ?? FORMATS[1])
export const perPage = (f: LabelFormat): number => (f.kind === 'sheet' ? f.cols! * f.rows! : 1)
/** Linke obere Ecke des n-ten Etiketts auf dem Bogen */
export function place(f: LabelFormat, n: number): { x: number; y: number } {
  const cols = f.cols!, rows = f.rows!, left = f.left ?? (210 - ((cols - 1) * f.dx! + f.w)) / 2, top = f.top ?? (297 - ((rows - 1) * f.dy! + f.h)) / 2
  return { x: left + (n % cols) * f.dx!, y: top + Math.floor(n / cols) * f.dy! }
}
/** Seitengröße für den Drucker */
export const pageSize = (f: LabelFormat): { width: number; height: number } => (f.kind === 'sheet' ? { width: 210, height: 297 } : f.turn ? { width: f.h, height: f.w } : { width: f.w, height: f.h })

export const LABEL_FIELDS = ['name', 'desc', 'content', 'price', 'base', 'deposit', 'was', 'barcode', 'qr', 'sku', 'text', 'company', 'logo', 'line'] as const
export type LabelField = (typeof LABEL_FIELDS)[number]
/** Ein Feld auf dem Etikett. Lage und Größe sind Anteile der Fläche, damit ein Entwurf auf jedes Format passt. */
export interface LabelBox { id: string; field: LabelField; x: number; y: number; w: number; h: number; align: 'left' | 'center' | 'right'; bold?: boolean; text?: string }
export interface LabelDesign { id: string; name: string; builtin: boolean; boxes: LabelBox[] }

let n = 0
const b = (field: LabelField, x: number, y: number, w: number, h: number, align: LabelBox['align'] = 'left', bold = false): LabelBox => ({ id: `${field}${++n}`, field, x, y, w, h, align, ...(bold ? { bold } : {}) })
export const BUILTIN_DESIGNS: LabelDesign[] = [
  { id: 'price', name: 'Preis', builtin: true, boxes: [b('name', 0.05, 0.07, 0.9, 0.31, 'left', true), b('content', 0.05, 0.42, 0.4, 0.14), b('deposit', 0.05, 0.82, 0.42, 0.12), b('price', 0.36, 0.42, 0.59, 0.38, 'right', true), b('base', 0.36, 0.82, 0.59, 0.12, 'right')] },
  { id: 'barcode', name: 'Preis mit Strichcode', builtin: true, boxes: [b('name', 0.05, 0.06, 0.9, 0.22, 'left', true), b('content', 0.05, 0.3, 0.38, 0.11), b('base', 0.05, 0.42, 0.46, 0.1), b('price', 0.45, 0.28, 0.5, 0.25, 'right', true), b('barcode', 0.05, 0.56, 0.9, 0.38, 'center')] },
  { id: 'shelf', name: 'Regal', builtin: true, boxes: [b('name', 0.04, 0.07, 0.56, 0.3, 'left', true), b('desc', 0.04, 0.38, 0.5, 0.15), b('content', 0.04, 0.54, 0.4, 0.11), b('price', 0.5, 0.2, 0.46, 0.4, 'right', true), b('base', 0.5, 0.62, 0.46, 0.12, 'right'), b('deposit', 0.5, 0.75, 0.46, 0.1, 'right'), b('barcode', 0.02, 0.68, 0.46, 0.27), b('sku', 0.5, 0.86, 0.46, 0.09, 'right')] },
  { id: 'offer', name: 'Preis gesenkt', builtin: true, boxes: [b('name', 0.05, 0.06, 0.9, 0.27, 'left', true), b('content', 0.05, 0.36, 0.36, 0.13), b('price', 0.3, 0.34, 0.65, 0.38, 'right', true), b('base', 0.3, 0.72, 0.65, 0.1, 'right'), b('was', 0.05, 0.85, 0.9, 0.1, 'right')] },
  { id: 'stock', name: 'Lager', builtin: true, boxes: [b('name', 0.05, 0.07, 0.9, 0.3, 'left', true), b('sku', 0.05, 0.39, 0.9, 0.13), b('barcode', 0.05, 0.55, 0.9, 0.39, 'center')] },
]
/** Entwürfe sind reine Daten. Was nicht aufs Etikett gehört, fällt hier heraus. */
export function sanitizeDesign(x: Partial<LabelDesign>): LabelDesign {
  const ids = new Set<string>(), boxes: LabelBox[] = []
  for (const raw of (Array.isArray(x.boxes) ? x.boxes : []).slice(0, 40)) {
    if (!LABEL_FIELDS.includes(raw?.field)) continue
    const w = clamp(raw.w, 0.03, 1, 0.4), h = clamp(raw.h, raw.field === 'line' ? 0.004 : 0.04, 1, 0.15)
    let id = typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 40) : raw.field
    while (ids.has(id)) id += '_'
    ids.add(id)
    boxes.push({ id, field: raw.field, w, h, x: clamp(raw.x, 0, 1 - w, 0), y: clamp(raw.y, 0, 1 - h, 0), align: raw.align === 'center' || raw.align === 'right' ? raw.align : 'left', ...(raw.bold ? { bold: true } : {}), ...(raw.field === 'text' ? { text: String(raw.text ?? '').slice(0, 200) } : {}) })
  }
  return { id: typeof x.id === 'string' ? x.id.slice(0, 60) : '', name: String(x.name ?? '').trim().slice(0, 60) || 'Etikett', builtin: false, boxes }
}

/** Breite eines Moduls in Millimetern. Auf Etikettendruckern nur ganze Druckpunkte, sonst werden Balken ungleich. 0 heißt: passt nicht. */
export function moduleWidth(c: Barcode, width: number, dpi?: number): number {
  const raw = Math.min(width / (c.modules + c.quiet[0] + c.quiet[1]), 0.5)
  if (!dpi) return raw < 0.13 ? 0 : raw
  const dot = 25.4 / dpi
  return Math.floor(raw / dot + 1e-9) * dot
}
/** Darunter lesen viele Handscanner den Code nicht mehr sicher. */
export const TIGHT = 0.24
