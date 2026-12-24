import type { DocKind } from '../core/types.ts'

export type FontFamily = 'inter' | 'plex-sans' | 'source-sans' | 'source-serif'
export type Block = 'intro' | 'table' | 'totals' | 'notes' | 'payment' | 'closing'

/** Belegvorlage. Reine Daten, kein Code: Vorlagen lassen sich gefahrlos importieren und teilen. */
export interface Template {
  id: string
  name: string
  builtin: boolean
  layout: 'classic' | 'modern' | 'minimal' | 'craft' | 'compact'
  accent: string
  textColor: string
  font: FontFamily
  fontSize: number
  logo: { useCompany: boolean; data?: string; position: 'left' | 'center' | 'right'; height: number }
  /** Briefpapier als Hintergrundbild (PNG oder JPG, A4) */
  letterhead?: string
  showCompanyHeader: boolean
  info: 'right' | 'row'
  columns: { pos: boolean; articleNo: boolean; unit: boolean; discount: boolean; tax: boolean }
  table: 'lines' | 'striped' | 'grid' | 'clean'
  totalsBox: boolean
  blocks: Block[]
  giro: { enabled: boolean; position: 'left' | 'right'; size: number }
  showBankBox: boolean
  footer: { enabled: boolean; columns: ('address' | 'contact' | 'bank' | 'legal')[]; text?: string }
  foldMarks: boolean
  pageNumbers: boolean
  intro: string
  closing: string
  defaultFor: DocKind[]
}

const base: Omit<Template, 'id' | 'name' | 'layout'> = {
  builtin: true, accent: '#1f3a5f', textColor: '#1a1d21', font: 'source-sans', fontSize: 9.5,
  logo: { useCompany: true, position: 'right', height: 18 }, showCompanyHeader: true, info: 'right',
  columns: { pos: true, articleNo: false, unit: true, discount: false, tax: true }, table: 'lines', totalsBox: false,
  blocks: ['intro', 'table', 'totals', 'notes', 'payment', 'closing'],
  giro: { enabled: true, position: 'right', size: 28 }, showBankBox: true,
  footer: { enabled: true, columns: ['address', 'contact', 'bank', 'legal'] }, foldMarks: true, pageNumbers: true, intro: '', closing: '', defaultFor: [],
}

export const BUILTIN_TEMPLATES: Template[] = [
  { ...base, id: 'classic', name: 'Klassisch (DIN 5008)', layout: 'classic' },
  { ...base, id: 'modern', name: 'Modern', layout: 'modern', accent: '#0b6e4f', font: 'inter', fontSize: 9, table: 'striped', totalsBox: true, logo: { ...base.logo, position: 'left', height: 16 } },
  { ...base, id: 'minimal', name: 'Minimal', layout: 'minimal', accent: '#1a1d21', font: 'plex-sans', fontSize: 9, table: 'clean', info: 'row', logo: { ...base.logo, position: 'left', height: 12 }, footer: { enabled: true, columns: ['address', 'bank', 'legal'] } },
  { ...base, id: 'craft', name: 'Handwerk und Bau', layout: 'craft', accent: '#b4530a', font: 'source-sans', table: 'grid', totalsBox: true, columns: { ...base.columns, articleNo: true } },
  { ...base, id: 'compact', name: 'Kompakt', layout: 'compact', accent: '#5b3a78', font: 'source-serif', fontSize: 8.5, info: 'row', logo: { ...base.logo, height: 13 }, giro: { ...base.giro, size: 25 }, foldMarks: false },
]

const hex = /^#[0-9a-f]{6}$/i
const img = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/
const pick = <T,>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback)
const num = (v: unknown, min: number, max: number, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fb)
const str = (v: unknown, max: number, fb = '') => (typeof v === 'string' ? v.slice(0, max) : fb)
const bool = (v: unknown, fb: boolean) => (typeof v === 'boolean' ? v : fb)

/** Bringt fremde oder ältere Vorlagen in einen sicheren, vollständigen Zustand. Pflichtblöcke lassen sich nicht entfernen. */
export function sanitizeTemplate(x: Partial<Template> & Record<string, unknown>): Template {
  const b = BUILTIN_TEMPLATES.find((t) => t.layout === x.layout) ?? BUILTIN_TEMPLATES[0]
  const all: Block[] = ['intro', 'table', 'totals', 'notes', 'payment', 'closing']
  const blocks = [...new Set((Array.isArray(x.blocks) ? x.blocks : b.blocks).filter((k): k is Block => all.includes(k as Block)))]
  for (const k of all) if (!blocks.includes(k)) blocks.push(k)
  if (blocks.indexOf('totals') < blocks.indexOf('table')) { blocks.splice(blocks.indexOf('totals'), 1); blocks.splice(blocks.indexOf('table') + 1, 0, 'totals') }
  const logo = (x.logo ?? {}) as Partial<Template['logo']>, giro = (x.giro ?? {}) as Partial<Template['giro']>, footer = (x.footer ?? {}) as Partial<Template['footer']>, col = (x.columns ?? {}) as Partial<Template['columns']>
  const cols = ['address', 'contact', 'bank', 'legal'] as const
  return {
    id: str(x.id, 80), name: str(x.name, 80, b.name) || b.name, builtin: false, layout: b.layout,
    accent: hex.test(String(x.accent)) ? String(x.accent) : b.accent, textColor: hex.test(String(x.textColor)) ? String(x.textColor) : b.textColor,
    font: pick(x.font, ['inter', 'plex-sans', 'source-sans', 'source-serif'] as const, b.font), fontSize: num(x.fontSize, 7.5, 12, b.fontSize),
    logo: { useCompany: bool(logo.useCompany, true), data: img.test(String(logo.data)) ? logo.data : undefined, position: pick(logo.position, ['left', 'center', 'right'] as const, b.logo.position), height: num(logo.height, 6, 40, b.logo.height) },
    letterhead: img.test(String(x.letterhead)) ? String(x.letterhead) : undefined, showCompanyHeader: bool(x.showCompanyHeader, b.showCompanyHeader), info: pick(x.info, ['right', 'row'] as const, b.info),
    columns: { pos: bool(col.pos, b.columns.pos), articleNo: bool(col.articleNo, b.columns.articleNo), unit: bool(col.unit, b.columns.unit), discount: bool(col.discount, b.columns.discount), tax: bool(col.tax, b.columns.tax) },
    table: pick(x.table, ['lines', 'striped', 'grid', 'clean'] as const, b.table), totalsBox: bool(x.totalsBox, b.totalsBox), blocks,
    giro: { enabled: bool(giro.enabled, b.giro.enabled), position: pick(giro.position, ['left', 'right'] as const, b.giro.position), size: num(giro.size, 20, 45, b.giro.size) },
    showBankBox: bool(x.showBankBox, b.showBankBox),
    footer: { enabled: bool(footer.enabled, b.footer.enabled), columns: Array.isArray(footer.columns) ? cols.filter((c) => footer.columns!.includes(c)) : b.footer.columns, text: str(footer.text, 400) || undefined },
    foldMarks: bool(x.foldMarks, b.foldMarks), pageNumbers: bool(x.pageNumbers, b.pageNumbers), intro: str(x.intro, 2000), closing: str(x.closing, 2000),
    defaultFor: Array.isArray(x.defaultFor) ? (x.defaultFor.filter((k) => typeof k === 'string') as DocKind[]) : [],
  }
}
