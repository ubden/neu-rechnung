import { useEffect, useRef, useState } from 'react'
import { FileDown, Pencil, Plus, Printer, Trash2, TriangleAlert } from 'lucide-react'
import type { AppState, ProductRow } from '../../service/types.ts'
import type { LabelRequest } from '../../service/labels.ts'
import { copiesFor } from '../../core/goods.ts'
import { DEFAULT_CUSTOM, FORMATS, formatOf, LABEL_FIELDS, perPage, place, type CustomFormat, type LabelBox, type LabelDesign, type LabelField, type LabelFormat, type LabelPrefs } from '../../core/labels.ts'
import { api } from '../api.ts'
import { PdfView } from '../pdf.tsx'
import { usePrint } from '../print.tsx'
import { ProductScan, qtyOf } from '../scan.tsx'
import { Button, cx, Empty, Field, fmtNum, IconButton, Menu, Num, Page, Segmented, Select, Switch, Text, useBusy, useDebounced, useLoad, useToast } from '../ui.tsx'
import { useT, type Key } from '../i18n/index.ts'

interface Item { productId: number; copies: number }
let preset: Item[] = []
/** Andere Seiten geben Artikel mit, etwa der Wareneingang. */
export const presetLabels = (l: Item[]) => { preset = l.filter((x) => x.copies > 0) }

const designName = (d: LabelDesign, t: (k: Key) => string) => (d.builtin ? t(`ld_${d.id}` as Key) : d.name)
/** Ein einzelnes Etikett, aufrecht und ohne Bogen. Gedrehte Rollen sind sonst schlecht zu lesen. */
const upright = (f: LabelFormat): Pick<LabelPrefs, 'format' | 'dx' | 'dy' | 'custom'> => ({ format: 'custom', custom: { kind: 'roll', w: f.w, h: f.h, dpi: f.dpi ?? 300 }, dx: 0, dy: 0 })

export function LabelsPage({ state }: { state: AppState }) {
  const { t, lang } = useT(), toast = useToast(), { busy, run } = useBusy(), saved = state.prefs.label, stock = state.prefs.modules.includes('stock')
  const { data: products } = useLoad(() => api.products()), { data: designs } = useLoad(() => api.labelDesigns()), printer = usePrint(state.prefs.printers.labels)
  const [items, setItems] = useState<Item[]>(preset), [p, setP] = useState<LabelPrefs>(saved), [start, setStart] = useState(saved.next ?? 0), [edit, setEdit] = useState<LabelDesign | null>(null)
  useEffect(() => { preset = [] }, [])
  const f = formatOf(p), per = perPage(f), count = items.reduce((s, i) => s + i.copies, 0), first = items[0]?.productId ?? (products?.find((x) => x.gtin) ?? products?.[0])?.id, u = (x: Partial<LabelPrefs>) => { setP({ ...p, ...x }); if (x.format && x.format !== p.format) setStart(0) }
  const add = (list: ProductRow[], copies = 1) => setItems((l) => { const out = [...l]; for (const x of list) { const i = out.findIndex((o) => o.productId === x.id); if (i < 0) out.push({ productId: x.id, copies }); else if (list.length === 1) out[i] = { ...out[i], copies: out[i].copies + 1 } } return out })
  const q: LabelRequest = { ...p, items, start: Math.min(start, per - 1) }
  // Eine Rolle zeigt jedes Etikett einmal, ein Bogen das ganze Blatt.
  const shown: LabelRequest = { ...q, ...(f.kind === 'roll' ? { ...upright(f), start: 0 } : {}), items: items.some((i) => i.copies > 0) ? (f.kind === 'roll' ? items.filter((i) => i.copies > 0).map((i) => ({ ...i, copies: 1 })) : items) : first ? [{ productId: first, copies: 1 }] : [], guides: f.kind === 'sheet' }
  const key = useDebounced(JSON.stringify(shown), 180), { data: view } = useLoad(() => { const x = JSON.parse(key) as LabelRequest; return x.items.length ? api.labelPreview(x) : Promise.resolve(undefined) }, [key], true)
  const after = () => { if (f.kind === 'sheet') setStart((start + count) % per) }
  const print = (choose?: boolean) => printer.print(async (name) => { const ok = await api.labelPrint(q, name); if (ok) after(); return ok }, choose)
  const groups = [...new Set((products ?? []).map((x) => x.group).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, 'de'))
  const size = (x: { w: number; h: number }) => `${fmtNum(String(x.w), 0, 1)} × ${fmtNum(String(x.h), 0, 1)} mm`
  if (products && !products.length) return <Page title={t('nav_labels')}><Empty icon={Printer} title={t('p_empty_t')} body={t('lb_empty_b')}><Button kind="primary" onClick={() => { location.hash = '#/products' }}>{t('nav_goods')}</Button></Empty></Page>
  if (!products || !designs) return null
  if (edit) return <Designer initial={edit} f={f} productId={(products.find((x) => x.gtin && x.content) ?? products.find((x) => x.id === first))!.id} onClose={() => setEdit(null)} onSaved={(d) => { u({ design: d.id }); setEdit(null) }} onDeleted={() => { u({ design: 'price' }); setEdit(null) }} />
  const current = designs.find((d) => d.id === p.design) ?? designs[0]
  return <Page wide title={t('nav_labels')} actions={<><Menu kind="ghost" label={t('more')} items={[{ label: t('pr_other'), icon: Printer, disabled: !count, onClick: () => void print(true) }, { label: t('act_pdf'), icon: FileDown, disabled: !count, onClick: () => void run(async () => { const path = await api.labelSave(q); if (path) { toast.ok(t('file_saved', { p: path })); after() } }) }]} /><Button kind="primary" icon={Printer} busy={busy || printer.busy} disabled={!count} onClick={() => void print()}>{t('lb_print', { n: count })}</Button></>}>
    <div className="lb">
      <div className="grid" style={{ gap: 24 }}>
        <section className="ed-sec"><div className="lb-add"><ProductScan products={products} autoFocus onPick={(x) => add([x])} onUnknown={(x) => toast.fail(t('sk_unknown', { d: x }))} /><Menu label={t('lb_add')} icon={Plus} items={[{ label: t('lb_all'), onClick: () => add(products) }, ...(stock ? [{ label: t('sk_items'), onClick: () => add(products.filter((x) => x.stock)) }] : []), ...groups.map((g) => ({ label: g, onClick: () => add(products.filter((x) => x.group === g)) }))]} /></div>
          {items.length ? <div className="table-wrap tall"><table className="table small"><tbody>{items.map((i) => { const x = products.find((o) => o.id === i.productId); return x && <tr key={i.productId}><td><b>{x.name}</b>{x.onHand !== undefined && <small>{t('sk_have')}: {qtyOf(x.onHand, x.unit, lang)}</small>}</td><td style={{ width: 96 }}><Num aria-label={`${t('lb_copies')} ${x.name}`} max={0} value={String(i.copies)} onChange={(v) => setItems(items.map((o) => (o === i ? { ...i, copies: Math.max(0, Math.min(2000, Math.round(Number(v) || 0))) } : o)))} /></td><td className="tight"><IconButton icon={Trash2} label={t('remove')} onClick={() => setItems(items.filter((o) => o !== i))} /></td></tr> })}</tbody></table></div> : <p className="muted">{t('lb_scan_h')}</p>}
          {items.length > 0 && <div className="link-row">{stock && <button type="button" className="link" onClick={() => setItems(items.map((i) => { const x = products.find((o) => o.id === i.productId); return x ? { ...i, copies: copiesFor(x, x.onHand) } : i }))}>{t('lb_as_stock')}</button>}<button type="button" className="link" onClick={() => setItems([])}>{t('lb_clear')}</button></div>}
        </section>
        <section className="ed-sec"><Field label={t('lb_format')}>{(id) => <Select id={id} value={p.format} onChange={(v) => u({ format: v, ...(v === 'custom' && !p.custom ? { custom: DEFAULT_CUSTOM } : {}) })} options={[...FORMATS.map((x) => ({ value: x.id, label: (x.kind === 'sheet' ? t('lb_sheet', { n: perPage(x), d: size(x), f: x.fits ?? '' }) : t('lb_roll', { d: size(x), f: x.fits ?? '' })).replace(' ()', '') })), { value: 'custom', label: t('lb_custom') }]} />}</Field>
          {p.format === 'custom' && <CustomFields c={p.custom ?? DEFAULT_CUSTOM} set={(custom) => u({ custom })} />}
        </section>
        <section className="ed-sec"><h2>{t('lb_design')}</h2><div className="lb-designs">{designs.map((d) => <div key={d.id} className={cx('lb-design', d.id === current.id && 'on')}><button type="button" aria-pressed={d.id === current.id} onClick={() => u({ design: d.id })}><Thumb d={d} f={f} productId={first!} /><span>{designName(d, t)}</span></button><IconButton icon={Pencil} label={`${t('lb_edit')}: ${designName(d, t)}`} onClick={() => setEdit(d)} /></div>)}</div></section>
        {f.kind === 'sheet' && <details className="more" open={!!(p.dx || p.dy)}><summary>{t('lb_tune')}</summary><div className="grid g3"><Field label={t('lb_dx')}>{(id) => <Num id={id} max={1} value={String(p.dx)} onChange={(v) => u({ dx: Number(v) || 0 })} />}</Field><Field label={t('lb_dy')}>{(id) => <Num id={id} max={1} value={String(p.dy)} onChange={(v) => u({ dy: Number(v) || 0 })} />}</Field><p className="muted span3">{t('lb_tune_h')}</p></div></details>}
      </div>
      <div className="lb-view">
        {view?.hints.map((h) => <div key={h.code} className="note warn"><TriangleAlert size={17} aria-hidden /><span>{t(`lh_${h.code}` as Key)} <b>{h.names.slice(0, 3).join(', ')}{h.names.length > 3 && ' …'}</b></span></div>)}
        {f.kind === 'sheet' ? <><p className="muted">{t('lb_start')}</p><div className="lb-sheet"><PdfView bytes={view?.bytes} maxPages={3} /><div className="lb-map">{Array.from({ length: per }, (_, i) => { const at = place(f, i); return <button key={i} type="button" className={cx(i < start && 'used', i === start && 'on')} aria-label={t('lb_start_at', { n: i + 1 })} title={t('lb_start_at', { n: i + 1 })} style={{ left: `${(at.x / 210) * 100}%`, top: `${(at.y / 297) * 100}%`, width: `${(f.w / 210) * 100}%`, height: `${(f.h / 297) * 100}%` }} onClick={() => setStart(i)} /> })}</div></div>{start > 0 && <button type="button" className="link" onClick={() => setStart(0)}>{t('lb_new_sheet')}</button>}</>
          : <div className="lb-roll" style={{ maxWidth: Math.min(520, f.w * 7) }}><PdfView bytes={view?.bytes} maxPages={8} /></div>}
        {!items.length && <p className="muted">{t('lb_example')}</p>}
      </div>
    </div>
    {printer.dialog}
  </Page>
}
function Thumb({ d, f, productId }: { d: LabelDesign; f: LabelFormat; productId: number }) {
  const key = `${JSON.stringify(d.boxes)}${f.w}x${f.h}/${productId}`, { data } = useLoad(() => api.labelPreview({ ...upright(f), design: d.id, items: [{ productId, copies: 1 }] }), [key], true)
  return <div className="frame" style={{ aspectRatio: `${f.w} / ${f.h}` }}><PdfView bytes={data?.bytes} maxPages={1} /></div>
}
function CustomFields({ c, set }: { c: CustomFormat; set: (c: CustomFormat) => void }) {
  const { t } = useT(), num = (k: 'w' | 'h' | 'cols' | 'rows' | 'dx' | 'dy' | 'left' | 'top', label: Key, max = 1, free = false) => <Field label={t(label)} optional={free}>{(id) => <Num id={id} max={max} value={c[k] === undefined ? '' : String(c[k])} onChange={(v) => { if (v === '' ? free : true) set({ ...c, [k]: v === '' ? undefined : Number(v) }) }} />}</Field>
  return <div className="grid g3"><div className="span3"><Segmented label={t('lb_format')} value={c.kind} onChange={(kind) => set(kind === 'sheet' ? { ...c, kind, cols: c.cols ?? 3, rows: c.rows ?? 8, dx: c.dx ?? c.w, dy: c.dy ?? c.h } : { kind, w: c.w, h: c.h, dpi: c.dpi ?? 203 })} options={[{ value: 'roll', label: t('lb_k_roll') }, { value: 'sheet', label: t('lb_k_sheet') }]} /></div>
    {num('w', 'lb_w')}{num('h', 'lb_h')}{c.kind === 'roll' ? <><Field label={t('lb_dpi')}>{(id) => <Select id={id} value={String(c.dpi ?? 203)} onChange={(v) => set({ ...c, dpi: v === '300' ? 300 : 203 })} options={[{ value: '203', label: '203 dpi' }, { value: '300', label: '300 dpi' }]} />}</Field><div className="span3"><Switch checked={!!c.turn} onChange={(v) => set({ ...c, turn: v || undefined })} label={t('lb_turn')} hint={t('lb_turn_h')} /></div></> : <><div />{num('cols', 'lb_cols', 0)}{num('rows', 'lb_rows', 0)}<div />{num('dx', 'lb_stepx')}{num('dy', 'lb_stepy')}<div />{num('left', 'lb_left', 1, true)}{num('top', 'lb_top', 1, true)}</>}
  </div>
}

const SNAP = [0, 0.05, 0.5, 0.95, 1], clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi)), round = (v: number) => Math.round(v * 200) / 200
/** Felder ziehen, an der Ecke vergrößern, Pfeiltasten für den letzten Millimeter. Das Etikett darunter ist das echte PDF. */
function Designer({ initial, f, productId, onClose, onSaved, onDeleted }: { initial: LabelDesign; f: LabelFormat; productId: number; onClose: () => void; onSaved: (d: LabelDesign) => void; onDeleted: () => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), area = useRef<HTMLDivElement>(null), [name, setName] = useState(initial.builtin ? `${t(`ld_${initial.id}` as Key)} 2` : initial.name), [boxes, set] = useState<LabelBox[]>(initial.boxes), [sel, setSel] = useState<string | null>(null), [lines, setLines] = useState<{ x?: number; y?: number }>({})
  const drag = useRef<{ id: string; x: number; y: number; b: LabelBox; size: boolean } | null>(null), draft = { id: initial.builtin ? '' : initial.id, name, boxes }
  const key = useDebounced(JSON.stringify(boxes), 90), { data } = useLoad(() => api.labelPreview({ ...upright(f), design: '', draft: { ...draft, boxes: JSON.parse(key) as LabelBox[] }, items: [{ productId, copies: 1 }] }), [key], true)
  const put = (id: string, x: Partial<LabelBox>) => set((l) => l.map((b) => (b.id === id ? { ...b, ...x } : b))), cur = boxes.find((b) => b.id === sel), drop = (id: string) => { set((l) => l.filter((b) => b.id !== id)); setSel(null) }
  const add = (field: LabelField) => { const has = field !== 'text' && field !== 'line' && boxes.find((b) => b.field === field); if (has) return setSel(has.id); const id = `${field}${Date.now().toString(36)}`, square = field === 'qr' || field === 'logo'; set([...boxes, { id, field, x: 0.3, y: 0.4, w: square ? Math.min(0.5, (0.4 * f.h) / f.w) : 0.4, h: field === 'line' ? 0.01 : field === 'barcode' ? 0.35 : square ? 0.4 : 0.15, align: 'left', ...(field === 'text' ? { text: t('lf_text') } : {}) }]); setSel(id) }
  /** Rastet an Rändern, Mitte und anderen Feldern ein. */
  const snap = (at: number[], axis: 'x' | 'y', id: string, tol: number): { by: number; line?: number } => {
    const marks = [...SNAP, ...boxes.filter((b) => b.id !== id).flatMap((b) => (axis === 'x' ? [b.x, b.x + b.w] : [b.y, b.y + b.h]))]
    let best: { by: number; line?: number } = { by: 0 }, near = tol
    for (const a of at) for (const m of marks) if (Math.abs(m - a) < near) { near = Math.abs(m - a); best = { by: m - a, line: m } }
    return best
  }
  const move = (e: React.PointerEvent) => {
    const g = drag.current, r = area.current?.getBoundingClientRect()
    if (!g || !r) return
    const dx = (e.clientX - g.x) / r.width, dy = (e.clientY - g.y) / r.height, tx = 6 / r.width, ty = 6 / r.height, b = g.b
    if (g.size) {
      const sx = snap([b.x + b.w + dx], 'x', b.id, tx), sy = snap([b.y + b.h + dy], 'y', b.id, ty)
      put(g.id, { w: clamp(b.w + dx + sx.by, 0.03, 1 - b.x), h: clamp(b.h + dy + sy.by, b.field === 'line' ? 0.004 : 0.04, 1 - b.y) }); setLines({ x: sx.line, y: sy.line })
    } else {
      const sx = snap([b.x + dx, b.x + b.w / 2 + dx, b.x + b.w + dx], 'x', b.id, tx), sy = snap([b.y + dy, b.y + b.h / 2 + dy, b.y + b.h + dy], 'y', b.id, ty)
      put(g.id, { x: clamp(b.x + dx + sx.by, 0, 1 - b.w), y: clamp(b.y + dy + sy.by, 0, 1 - b.h) }); setLines({ x: sx.line, y: sy.line })
    }
  }
  const grab = (e: React.PointerEvent, b: LabelBox, size: boolean) => { if (e.button !== 0) return; e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drag.current = { id: b.id, x: e.clientX, y: e.clientY, b, size }; setSel(b.id) }
  const end = () => { drag.current = null; setLines({}) }
  const keys = (e: React.KeyboardEvent, b: LabelBox) => {
    const [x, y] = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key] ?? [0, 0]
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); drop(b.id) } else if (x || y) { e.preventDefault(); const s = 0.005; put(b.id, e.shiftKey ? { w: clamp(round(b.w + x * s), 0.03, 1 - b.x), h: clamp(round(b.h + y * s), b.field === 'line' ? 0.004 : 0.04, 1 - b.y) } : { x: clamp(round(b.x + x * s), 0, 1 - b.w), y: clamp(round(b.y + y * s), 0, 1 - b.h) }) }
  }
  const save = () => run(async () => { const d = await api.labelDesignSave(draft); toast.ok(t('saved')); onSaved(d) })
  return <Page wide title={t('lb_edit')} sub={t('lb_edit_b')} actions={<>{!initial.builtin && <Button kind="ghost" className="danger" onClick={() => void run(async () => { await api.labelDesignDelete(initial.id); onDeleted() })}>{t('delete')}</Button>}<Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={!boxes.length || !name.trim()} onClick={() => void save()}>{t('save')}</Button></>}>
    <div className="lb design">
      <div className="lb-desk"><div ref={area} className="lb-area" style={{ aspectRatio: `${f.w} / ${f.h}`, width: `min(100%, calc(60vh * ${f.w / f.h}))` }} onPointerDown={() => setSel(null)}>
        <PdfView bytes={data?.bytes} maxPages={1} />
        {boxes.map((b) => <div key={b.id} role="button" tabIndex={0} aria-label={t(`lf_${b.field}` as Key)} aria-pressed={b.id === sel} className={cx('lb-box', b.id === sel && 'on', b.field === 'line' && 'thin')} style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }} onFocus={() => setSel(b.id)} onKeyDown={(e) => keys(e, b)} onPointerDown={(e) => grab(e, b, false)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>{b.id === sel && <i onPointerDown={(e) => grab(e, b, true)} onPointerMove={move} onPointerUp={end} onPointerCancel={end} />}</div>)}
        {lines.x !== undefined && <span className="snap v" style={{ left: `${lines.x * 100}%` }} />}{lines.y !== undefined && <span className="snap h" style={{ top: `${lines.y * 100}%` }} />}
      </div></div>
      <div className="grid" style={{ gap: 20 }}>
        <Field label={t('name')}>{(id) => <Text id={id} value={name} onChange={setName} />}</Field>
        <section className="ed-sec"><h2>{t('lb_fields')}</h2><div className="checks">{LABEL_FIELDS.map((x) => <button key={x} type="button" className={cx('chip', boxes.some((b) => b.field === x) && 'on')} onClick={() => add(x)}>{t(`lf_${x}` as Key)}</button>)}</div></section>
        {cur ? <section className="ed-sec"><header className="lb-cur"><h2>{t(`lf_${cur.field}` as Key)}</h2><IconButton icon={Trash2} label={t('remove')} onClick={() => drop(cur.id)} /></header>
          {cur.field === 'text' && <Field label={t('lf_text')}>{(id) => <Text id={id} value={cur.text} onChange={(v) => put(cur.id, { text: v })} />}</Field>}
          {cur.field !== 'line' && <Segmented label={t('lb_align')} value={cur.align} onChange={(align) => put(cur.id, { align })} options={(['left', 'center', 'right'] as const).map((v) => ({ value: v, label: t(`al_${v}`) }))} />}
          {!['line', 'barcode', 'qr', 'logo'].includes(cur.field) && <Switch checked={!!cur.bold} onChange={(v) => put(cur.id, { bold: v || undefined })} label={t('lb_bold')} />}</section> : <p className="muted">{t('lb_pick')}</p>}
      </div>
    </div>
  </Page>
}
