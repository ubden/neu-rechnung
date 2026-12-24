import { useEffect, useId, useRef, useState, type Ref } from 'react'
import { ScanBarcode } from 'lucide-react'
import type { ProductRow } from '../service/types.ts'
import { fmtNum } from '../core/format.ts'
import { byCode, shelf } from '../core/goods.ts'
import { unitLabel } from '../core/units.ts'
import { cx, fmtEur } from './ui.tsx'
import { useT } from './i18n/index.ts'

export const qtyOf = (q: string, unit: string, lang: 'de' | 'en' | 'tr') => `${fmtNum(q, 0, 4)} ${unitLabel(unit, lang)}`
/**
 * Fängt einen Handscanner ab, solange ein Fenster offen ist. Sonst drückt das Enter nach dem Code die Hauptaktion,
 * und ein versehentlicher Scan bestätigt eine Zahlung.
 */
export function useScanner(on: boolean, onCode: (code: string) => void): void {
  const f = useRef(onCode); f.current = onCode
  useEffect(() => {
    if (!on) return
    let s = '', at = 0
    const key = (e: KeyboardEvent) => {
      if (e.key.length === 1) { s = e.timeStamp - at < 60 ? s + e.key : e.key; at = e.timeStamp } else if (e.key === 'Enter' && s.length >= 6 && e.timeStamp - at < 120) { e.preventDefault(); e.stopImmediatePropagation(); const code = s; s = ''; f.current(code) }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [on])
}
/** Sucht Artikel nach Namen oder nimmt sie vom Handscanner entgegen. Ein Scanner tippt den Code und drückt Enter. */
export function ProductScan({ products, onPick, onUnknown, autoFocus, inputRef, big, right }: { products: readonly ProductRow[]; onPick: (p: ProductRow) => void; onUnknown?: (text: string) => void; autoFocus?: boolean; inputRef?: Ref<HTMLInputElement>; big?: boolean; right?: 'price' | 'stock' }) {
  const { t, lang } = useT(), [q, setQ] = useState(''), [open, setOpen] = useState(false), [i, setI] = useState(0), list = useId()
  const s = q.trim().toLocaleLowerCase('de'), hay = (p: ProductRow) => ` ${p.name} ${p.articleNo ?? ''} ${p.gtin ?? ''}`.toLocaleLowerCase('de')
  // Zuerst Namen, die so beginnen, dann Wortanfänge, dann der Rest.
  const rank = (p: ProductRow) => { const at = hay(p).indexOf(` ${s}`); return at === 0 ? 0 : at > 0 ? 1 : 2 }
  const hits = s ? products.filter((p) => hay(p).includes(s)).map((p) => [rank(p), p] as const).sort((a, b) => a[0] - b[0]).slice(0, 8).map((x) => x[1]) : []
  const take = (p: ProductRow) => { setQ(''); setOpen(false); setI(0); onPick(p) }
  const enter = () => {
    const exact = byCode(products, q)
    if (exact) return take(exact)
    // Ein unbekannter Strichcode darf nicht beim erstbesten ähnlichen Artikel landen.
    if (hits.length && !/^\d{8,14}$/.test(q.trim())) return take(hits[Math.min(i, hits.length - 1)])
    if (s && onUnknown) { const text = q.trim(); setQ(''); setOpen(false); onUnknown(text) }
  }
  return <div className={cx('combo scan', big && 'xl')}>
    <ScanBarcode size={big ? 20 : 17} aria-hidden />
    <input ref={inputRef} className="input" role="combobox" aria-expanded={open && hits.length > 0} aria-controls={list} aria-autocomplete="list" aria-label={t('sk_scan')} placeholder={t('sk_scan')} autoComplete="off" spellCheck={false} autoFocus={autoFocus} value={q}
      onChange={(e) => { setQ(e.target.value); setOpen(true); setI(0) }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)}
      onKeyDown={(e) => { if (e.key === 'ArrowDown' && hits.length) { e.preventDefault(); setOpen(true); setI((i + 1) % hits.length) } else if (e.key === 'ArrowUp' && hits.length) { e.preventDefault(); setI((i - 1 + hits.length) % hits.length) } else if (e.key === 'Enter') { e.preventDefault(); enter() } else if (e.key === 'Escape' && q) { e.preventDefault(); e.stopPropagation(); setQ('') } }} />
    {open && hits.length > 0 && <ul className="combo-list" id={list} role="listbox">{hits.map((p, k) => <li key={p.id} role="option" aria-selected={k === i} className={cx(k === i && 'on')} onMouseDown={(e) => { e.preventDefault(); take(p) }} onMouseEnter={() => setI(k)}><span><b>{p.name}</b>{(p.articleNo || p.gtin) && <small>{[p.articleNo, p.gtin].filter(Boolean).join(', ')}</small>}</span><span className="num">{right === 'stock' ? p.onHand !== undefined && qtyOf(p.onHand, p.unit, lang) : fmtEur(shelf(p))}</span></li>)}</ul>}
  </div>
}
