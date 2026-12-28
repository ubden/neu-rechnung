import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type RefObject } from 'react'
import { Check, ChevronDown, CircleAlert, CircleCheck, LoaderCircle, X, type LucideIcon } from 'lucide-react'
import { fmtDate, fmtEur as euro, fmtNum } from '../core/format.ts'
import { plain } from '../core/calc.ts'
import { BRAND } from '../core/about.ts'
import { CallError, onChange } from './api.ts'
import { useMay, type Call } from './may.ts'
import { isKey, useT } from './i18n/index.ts'

export const cx = (...c: (string | false | undefined | null)[]) => c.filter(Boolean).join(' ')
/** Mit geschütztem Leerzeichen: Das €-Zeichen rutscht nie allein in die nächste Zeile. */
export const fmtEur = (v: string): string => euro(v).replace(' ', '\u00a0')
export { fmtDate, fmtNum }
/** Erstattungen stehen im Beleg mit positivem Betrag, mindern in Listen aber die Summe. */
export const listAmount = (d: { kind: string; gross: string }) => d.kind === 'delivery' ? '' : fmtEur(d.kind === 'credit_note' && !d.gross.startsWith('-') ? `-${d.gross}` : d.gross)

// ---- Meldungen ----
type Toast = { id: number; text: string; bad?: boolean }
const ToastCtx = createContext<(text: string, bad?: boolean) => void>(() => undefined)
export function ToastHost({ children }: { children: ReactNode }) {
  const [list, set] = useState<Toast[]>([])
  const push = useCallback((text: string, bad?: boolean) => {
    const id = Date.now() + Math.random()
    // Eine neue Meldung ersetzt die alten: Nach "Verbindung steht" soll kein überholter Fehler stehen bleiben.
    set([{ id, text, bad }])
    setTimeout(() => set((l) => l.filter((t) => t.id !== id)), bad ? 9000 : 4500)
  }, [])
  const box = useRef<HTMLDivElement>(null)
  // Eine Meldung liegt über offenen Fenstern, verdeckt aber keine Schaltflächen am unteren Rand.
  useLayoutEffect(() => {
    const el = box.current!
    if (!list.length) return
    if (el.showPopover) {
      if (el.matches(':popover-open')) el.hidePopover()
      el.showPopover()
      // Eine gerade aufgeklappte Liste bleibt über der Meldung.
      const at = document.activeElement as HTMLElement | null
      for (const f of document.querySelectorAll<HTMLElement>('.float:popover-open')) { const y = f.scrollTop; f.hidePopover(); f.showPopover(); f.scrollTop = y }
      if (at !== document.activeElement) at?.focus()
    }
    el.style.bottom = ''
    const r = el.getBoundingClientRect()
    for (const b of document.querySelectorAll('dialog[open] footer, .ed-bar, .till-pay')) { const q = b.getBoundingClientRect(); if (q.width && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top) el.style.bottom = `${Math.max(20, window.innerHeight - q.top + 10)}px` }
  }, [list])
  return <ToastCtx.Provider value={push}>{children}
    <div ref={box} popover="manual" className="toasts" role="status" aria-live="polite">{list.map((t) => <div key={t.id} className={cx('toast', t.bad && 'bad')}>{t.bad ? <CircleAlert size={18} /> : <CircleCheck size={18} />}<span>{t.text}</span><button className="icon-btn" onClick={() => set((l) => l.filter((x) => x.id !== t.id))} aria-label="×"><X size={15} /></button></div>)}</div>
  </ToastCtx.Provider>
}
export function useToast() {
  const push = useContext(ToastCtx), { t } = useT()
  const text = (e: unknown): string => {
    const c = e instanceof CallError ? e : null, k = `e_${c?.code ?? 'unexpected'}`
    const d = c?.detail
    return t(isKey(k) ? k : 'e_unexpected', { d: String(typeof d === 'string' ? d : (e as Error).message ?? '').slice(0, 220), ...(d && typeof d === 'object' && !Array.isArray(d) ? d as Record<string, string> : {}) })
  }
  return { ok: (s: string) => push(s), fail: (e: unknown) => push(typeof e === 'string' ? e : text(e), true), text }
}

/** Lädt Daten und aktualisiert sie nach jeder Änderung. `own`: Änderungen anderer Personen berühren diese Daten nicht, etwa die Vorschau der eigenen Eingaben. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = [], own = false): { data: T | undefined; reload: () => void; error: unknown } {
  const [data, set] = useState<T>(), [error, setError] = useState<unknown>(), n = useRef(0)
  const run = useCallback(() => { const k = ++n.current; load().then((d) => { if (k === n.current) { set(d); setError(undefined) } }, (e: unknown) => { if (k === n.current) setError(e) }) }, deps)
  useEffect(() => { run(); return onChange((far) => { if (!far || !own) run() }) }, [run])
  return { data, reload: run, error }
}
export function useBusy() {
  const [busy, set] = useState(false), toast = useToast()
  const run = async (f: () => Promise<unknown>) => { if (busy) return; set(true); try { await f() } catch (e) { toast.fail(e) } finally { set(false) } }
  return { busy, run }
}

// ---- Schaltflächen ----
// `call` nennt den Aufruf dahinter. Wer ihn auf dem Server nicht machen darf, sieht die Schaltfläche nicht.
export function Button({ kind = 'plain', icon: Icon, busy, small, children, call, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { call?: Call; kind?: 'primary' | 'plain' | 'ghost' | 'danger'; icon?: LucideIcon; busy?: boolean; small?: boolean }) {
  const may = useMay(); if (call && !may(call)) return null
  return <button type="button" {...p} disabled={p.disabled || busy} className={cx('btn', kind, small && 'small', p.className)}>{busy ? <LoaderCircle size={16} className="spin" /> : Icon && <Icon size={small ? 15 : 17} aria-hidden />}{children && <span>{children}</span>}</button>
}
export function IconButton({ icon: Icon, label, call, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; call?: Call }) {
  const may = useMay(); if (call && !may(call)) return null
  return <button type="button" {...p} className={cx('icon-btn', p.className)} aria-label={label} title={label}><Icon size={17} aria-hidden /></button>
}
/** Nächster Bereich, der rollt oder abschneidet */
const frame = (e: Element): DOMRect => { for (let p = e.parentElement; p; p = p.parentElement) if (p.tagName === 'DIALOG' || getComputedStyle(p).overflowY !== 'visible') return p.getBoundingClientRect(); return document.documentElement.getBoundingClientRect() }
/** Setzt eine Liste an ihr Feld: möglichst darunter und innerhalb der eigenen Spalte, sonst dorthin, wo Platz ist. */
function place(el: HTMLElement): void {
  const a = el.parentElement!.getBoundingClientRect(), f = frame(el.parentElement!), gap = 4, rim = 8, vw = document.documentElement.clientWidth, vh = window.innerHeight
  el.style.minWidth = `min(max(var(--least, 0px), ${Math.round(a.width)}px), ${vw - 2 * rim}px)`; el.style.maxHeight = ''
  const w = el.offsetWidth, h = el.offsetHeight, below = vh - a.bottom - gap - rim, above = a.top - gap - rim, up = h > below && above > below, room = Math.max(80, up ? above : below), H = Math.min(h, room)
  el.style.maxHeight = `${room}px`
  const fits = (x: number, l: number, r: number) => x >= l && x + w <= r, start = a.left, end = a.right - w
  const x = [[start, f.left, f.right - rim], [end, f.left + rim, f.right], [start, rim, vw - rim], [end, rim, vw - rim]].find(([p, l, r]) => fits(p, l, r))?.[0] ?? Math.max(rim, Math.min(start, vw - rim - w))
  el.style.left = `${Math.round(x)}px`; el.style.top = `${Math.round(up ? a.top - gap - H : a.bottom + gap)}px`
  // Rollt das Feld aus dem Bild, verschwindet auch die Liste.
  el.style.visibility = a.bottom < f.top || a.top > f.bottom ? 'hidden' : ''
  const on = el.querySelector<HTMLElement>('.on')
  if (on && el.scrollHeight > el.clientHeight) { if (on.offsetTop < el.scrollTop) el.scrollTop = on.offsetTop - 5; else if (on.offsetTop + on.offsetHeight > el.scrollTop + el.clientHeight) el.scrollTop = on.offsetTop + on.offsetHeight - el.clientHeight + 5 }
}
/** Hält eine aufgeklappte Liste über allem anderen. Kein Bereich schneidet sie ab, und sie ragt nicht aus dem Fenster. */
export function useFloat<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (el.showPopover && !el.matches(':popover-open')) el.showPopover()
    place(el)
  })
  useEffect(() => {
    const f = (e?: Event) => { const el = ref.current; if (el && e?.target !== el) place(el) }
    document.addEventListener('scroll', f, true); window.addEventListener('resize', f)
    return () => { document.removeEventListener('scroll', f, true); window.removeEventListener('resize', f) }
  }, [])
  return ref
}
function MenuList({ children }: { children: ReactNode }) { const ref = useFloat<HTMLDivElement>(); return <div ref={ref} popover="manual" className="float menu-list" role="menu">{children}</div> }
/** Vorschläge unter einem Feld. Der Fokus bleibt im Feld, auch beim Ziehen am Rollbalken. */
export function Options({ id, children }: { id: string; children: ReactNode }) { const ref = useFloat<HTMLUListElement>(); return <ul ref={ref} popover="manual" className="float combo-list" id={id} role="listbox" onMouseDown={(e) => e.preventDefault()}>{children}</ul> }

export function Menu({ label, icon: Icon, items: all, kind = 'plain', small }: { label: string; small?: boolean; icon?: LucideIcon; kind?: 'primary' | 'plain' | 'ghost'; items: { label: string; icon?: LucideIcon; onClick: () => void; danger?: boolean; disabled?: boolean; call?: Call }[] }) {
  const [open, set] = useState(false), ref = useRef<HTMLDivElement>(null), may = useMay(), items = all.filter((i) => !i.call || may(i.call))
  useEffect(() => {
    if (!open) return
    const f = (e: Event) => {
      if (!(e instanceof KeyboardEvent)) { if (!ref.current?.contains(e.target as Node)) set(false) }
      // Esc schließt nur das Menü, nicht auch das Fenster darunter.
      else if (e.key === 'Escape') { e.preventDefault(); set(false); ref.current?.querySelector('button')?.focus() } else if (e.key === 'Tab') set(false)
    }
    document.addEventListener('mousedown', f); document.addEventListener('keydown', f)
    ref.current?.querySelector<HTMLButtonElement>('[role=menuitem]')?.focus()
    return () => { document.removeEventListener('mousedown', f); document.removeEventListener('keydown', f) }
  }, [open])
  const move = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const l = [...ref.current!.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)')], i = l.indexOf(document.activeElement as HTMLButtonElement)
    l[(i + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length]?.focus()
  }
  if (!items.length) return null
  return <div className="menu" ref={ref} onKeyDown={move}>
    <button type="button" className={cx('btn', kind, small && 'small')} aria-haspopup="menu" aria-expanded={open} onClick={() => set(!open)}>{Icon && <Icon size={17} aria-hidden />}<span>{label}</span><ChevronDown size={15} aria-hidden /></button>
    {open && <MenuList>{items.map((i) => <button key={i.label} type="button" role="menuitem" disabled={i.disabled} className={cx(i.danger && 'danger')} onClick={() => { set(false); i.onClick() }}>{i.icon && <i.icon size={16} aria-hidden />}{i.label}</button>)}</MenuList>}
  </div>
}

// ---- Felder ----
export function Field({ label, error, warn, hint, children, optional, className }: { label: string; error?: string; warn?: string; hint?: ReactNode; children: (id: string, bad: boolean) => ReactNode; optional?: boolean; className?: string }) {
  const id = useId(), { t } = useT()
  return <div className={cx('field', error && 'has-error', className)}>
    <label htmlFor={id}>{label}{optional && <em>{t('optional')}</em>}</label>{children(id, !!error)}
    {error ? <p className="msg err">{error}</p> : warn ? <p className="msg warn">{warn}</p> : hint ? <p className="msg">{hint}</p> : null}
    {(error || warn) && hint && typeof hint === 'object' && <p className="msg">{hint}</p>}
  </div>
}
type InProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & { value?: string; onChange: (v: string) => void }
export function Text({ value, onChange, ...p }: InProps) { return <input type="text" autoComplete="off" spellCheck={false} {...p} className={cx('input', p.className)} value={value ?? ''} onChange={(e) => onChange(e.target.value)} /> }
export function Area({ value, onChange, rows = 3, ...p }: { value?: string; onChange: (v: string) => void; rows?: number; id?: string; placeholder?: string; readOnly?: boolean }) { return <textarea {...p} rows={rows} className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value)} /> }
export function Select<T extends string>({ value, onChange, options, ...p }: { value: T; onChange: (v: T) => void; options: readonly { value: T; label: string }[]; id?: string; 'aria-label'?: string; className?: string; disabled?: boolean }) {
  return <select {...p} className={cx('input', p.className)} value={value} onChange={(e) => onChange(e.target.value as T)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
}
/** Liest deutsche und englische Schreibweise: "1.234,50", "1234.5", "1.234". */
export function parseNumber(s: string): string | null {
  let x = s.trim().replace(/[\s€%]/g, '').replace('\u2212', '-')
  if (!x) return ''
  if (x.includes(',')) x = x.replace(/\./g, '').replace(',', '.')
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(x)) x = x.replace(/\./g, '')
  return /^-?(\d+\.?\d*|\.\d+)$/.test(x) ? plain(x) : null
}
export function Num({ value, onChange, min = 0, max = 6, ...p }: InProps & { min?: number; max?: number }) {
  const [raw, set] = useState<string | null>(null)
  const show = value === undefined || value === '' ? '' : fmtNum(value, min as number, max as number)
  return <input type="text" inputMode="decimal" autoComplete="off" {...p} className={cx('input num', p.className)} value={raw ?? show}
    onFocus={(e) => { set(show); requestAnimationFrame(() => e.target.select()) }} onChange={(e) => { set(e.target.value); const n = parseNumber(e.target.value); if (n !== null) onChange(n) }} onBlur={() => set(null)} />
}
export function DateInput({ value, onChange, ...p }: InProps) { return <input type="date" {...p} className={cx('input', p.className)} value={value ?? ''} max="2099-12-31" onChange={(e) => onChange(e.target.value)} /> }
export function Switch({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return <label className="switch"><input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span className="track" aria-hidden /><span className="switch-text">{label}{hint && <small>{hint}</small>}</span></label>
}
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  return <div className="segmented" role="radiogroup" aria-label={label}>{options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={cx(value === o.value && 'on')} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>
}
export interface Option<T> { key: string; label: string; sub?: string; /** wird mit durchsucht, aber nicht gezeigt */ find?: string; right?: string; item: T }
/** Suchfeld mit Vorschlägen und Schnellanlage. */
export function Combo<T>({ value, onText, options, onPick, onCreate, placeholder, id, autoFocus, bad, 'aria-label': al }: { value: string; onText?: (s: string) => void; options: Option<T>[]; onPick: (x: T) => void; onCreate?: (s: string) => void; placeholder?: string; id?: string; autoFocus?: boolean; bad?: boolean; 'aria-label'?: string }) {
  const { t } = useT(), [q, setQ] = useState<string | null>(null), [open, setOpen] = useState(false), [i, setI] = useState(0), list = useId()
  const text = q ?? value, s = text.trim().toLocaleLowerCase('de')
  const hits = (s ? options.filter((o) => `${o.label} ${o.sub ?? ''} ${o.find ?? ''}`.toLocaleLowerCase('de').includes(s)) : options).slice(0, 7)
  const create = onCreate && s && !hits.some((h) => h.label.toLocaleLowerCase('de') === s)
  const n = hits.length + (create ? 1 : 0)
  const pick = (k: number) => { setOpen(false); setQ(null); if (k < hits.length) onPick(hits[k].item); else if (create) onCreate(text.trim()) }
  return <div className="combo">
    <input id={id} className={cx('input', bad && 'bad')} role="combobox" aria-expanded={open && n > 0} aria-controls={list} aria-autocomplete="list" aria-label={al} autoComplete="off" autoFocus={autoFocus} placeholder={placeholder} value={text}
      onChange={(e) => { setQ(e.target.value); onText?.(e.target.value); setOpen(true); setI(0) }} onFocus={() => setOpen(true)} onBlur={() => { setTimeout(() => { setOpen(false); setQ(null) }, 120) }}
      onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setI((i + 1) % Math.max(1, n)) } else if (e.key === 'ArrowUp') { e.preventDefault(); setI((i - 1 + n) % Math.max(1, n)) } else if (e.key === 'Enter' && open && n && (s || onCreate)) { e.preventDefault(); pick(i) } else if (e.key === 'Escape' && open && n) { e.preventDefault(); setOpen(false) } }} />
    {open && n > 0 && <Options id={list}>
      {hits.map((o, k) => <li key={o.key} role="option" aria-selected={k === i} className={cx(k === i && 'on')} onMouseDown={(e) => { e.preventDefault(); pick(k) }} onMouseEnter={() => setI(k)}><span><b>{o.label}</b>{o.sub && <small>{o.sub}</small>}</span>{o.right && <span className="num">{o.right}</span>}</li>)}
      {create && <li role="option" aria-selected={i === hits.length} className={cx('create', i === hits.length && 'on')} onMouseDown={(e) => { e.preventDefault(); pick(hits.length) }} onMouseEnter={() => setI(hits.length)}>+ {t('ed_new_named', { n: text.trim() })}</li>}
    </Options>}
  </div>
}

// ---- Flächen ----
export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), { t } = useT(), id = useId()
  useLayoutEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); const f = [...d.querySelectorAll<HTMLInputElement>('.modal-body input:not([type=checkbox]), .modal-body textarea')]; (f.slice(0, 2).find((x) => !x.value) ?? f[0] ?? d.querySelector<HTMLElement>('footer .primary') ?? d).focus(); return () => d.close() }, [])
  // Enter in einem Feld löst die Hauptaktion aus.
  const enter = (e: React.KeyboardEvent) => { const x = e.target as HTMLInputElement; if (e.key === 'Enter' && x.tagName === 'INPUT' && x.type !== 'checkbox' && !e.defaultPrevented) ref.current?.querySelector<HTMLButtonElement>('footer .primary:not(:disabled)')?.click() }
  return <dialog ref={ref} tabIndex={-1} className={cx('modal', wide && 'wide')} aria-labelledby={id} onKeyDown={enter} onCancel={(e) => { e.preventDefault(); onClose() }} onMouseDown={(e) => { if (e.target === ref.current) onClose() }}>
    <div className="modal-in"><header><h2 id={id}>{title}</h2><IconButton icon={X} label={t('close')} onClick={onClose} /></header><div className="modal-body">{children}</div>{footer && <footer>{footer}</footer>}</div>
  </dialog>
}
export function Page({ title, sub, actions, children, wide }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; wide?: boolean }) {
  return <div className={cx('page', wide && 'wide')}><header className="page-head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{actions && <div className="actions">{actions}</div>}</header>{children}</div>
}
/** `call`: Der Text sagt, was zu tun ist. Wer das nicht darf, sieht nur, dass noch nichts da ist. */
export function Empty({ title, body, children, icon: Icon, call }: { title: string; body: string; children?: ReactNode; icon?: LucideIcon; call?: Call }) { const may = useMay(); return <div className="empty">{Icon && <Icon size={30} strokeWidth={1.4} aria-hidden />}<h2>{title}</h2>{(!call || may(call)) && <p>{body}</p>}{children && <div className="actions">{children}</div>}</div> }
const TONE: Record<string, string> = { draft: 'dim', open: 'info', overdue: 'bad', partial: 'warn', paid: 'good', cancelled: 'dim', corrected: 'dim', settled: 'dim', none: 'dim', pending: 'info', in_progress: 'warn', delivered: 'info', unbilled: 'warn', declined: 'dim', new: 'info', checked: 'good', rejected: 'bad', ignored: 'dim' }
export function Badge({ status, prefix = 'st' }: { status: string; prefix?: 'st' | 'in' }) { const { t } = useT(), k = `${prefix}_${status}`; return <span className={cx('badge', TONE[status])}>{TONE[status] === 'good' && <Check size={12} strokeWidth={3} aria-hidden />}{isKey(k) ? t(k) : status}</span> }
export function Drop({ onFiles, onPick, compact, title, body, call, accept = '.xml,.pdf,.eml' }: { call?: Call; onFiles: (f: { name: string; bytes: Uint8Array }[]) => void; onPick?: () => void; compact?: boolean; title?: string; body?: string; accept?: string }) {
  const { t } = useT(), [over, set] = useState(false), input = useRef<HTMLInputElement>(null)
  const read = async (l: FileList | null) => { if (l?.length) onFiles(await Promise.all([...l].map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })))) }
  const may = useMay(); if (call && !may(call)) return null
  return <div className={cx('drop', over && 'over', compact && 'compact')} onDragOver={(e) => { e.preventDefault(); set(true) }} onDragLeave={() => set(false)} onDrop={(e) => { e.preventDefault(); set(false); void read(e.dataTransfer.files) }}>
    <div><b>{title ?? t('drop_t')}</b><span>{body ?? t('drop_b')}</span></div><Button onClick={() => (onPick ? onPick() : input.current?.click())}>{t('drop_pick')}</Button>
    <input ref={input} type="file" hidden multiple accept={accept} onChange={(e) => { void read(e.target.files); e.target.value = '' }} />
  </div>
}
export const useDebounced = <T,>(v: T, ms: number): T => { const [x, set] = useState(v); useEffect(() => { const h = setTimeout(() => set(v), ms); return () => clearTimeout(h) }, [v, ms]); return x }
export async function pickImage(maxPx = 1400): Promise<string | null> {
  const f = await new Promise<File | null>((ok) => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/png,image/jpeg'; i.onchange = () => ok(i.files?.[0] ?? null); i.oncancel = () => ok(null); i.click() })
  if (!f) return null
  const img = await createImageBitmap(f), k = Math.min(1, maxPx / Math.max(img.width, img.height)), c = document.createElement('canvas')
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
  const g = c.getContext('2d')!
  // PDF/A erlaubt keine Transparenz in JPEG, daher weißer Grund. PNG bleibt verlustfrei.
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL(f.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.92)
}
export const Powered = () => <>Powered by <b>{BRAND}</b></>
export const Logo = ({ size = 28 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden><path d="M6 2h15l6 6v20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" fill="var(--accent)" /><path d="M21 2l6 6h-4a2 2 0 0 1-2-2V2Z" fill="var(--accent-ink)" opacity=".45" /><path d="M10 23V11.5l9 11.5V11.5" fill="none" stroke="var(--accent-ink)" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" /></svg>
