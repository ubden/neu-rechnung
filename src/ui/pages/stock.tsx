import { useRef, useState } from 'react'
import { ClipboardList, FileDown, FileSpreadsheet, PackageMinus, PackagePlus, Printer, Tag, Trash2, Undo2, Warehouse } from 'lucide-react'
import type { AppState, Product, ProductRow, StockRow } from '../../service/types.ts'
import { dec, localToday, m2, plain, r2 } from '../../core/calc.ts'
import { unitLabel } from '../../core/units.ts'
import { api } from '../api.ts'
import { ProductScan, qtyOf } from '../scan.tsx'
import { Button, Combo, cx, DateInput, Empty, Field, fmtDate, fmtEur, fmtNum, IconButton, Menu, Modal, Num, Page, Segmented, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'
import { presetLabels } from './labels.tsx'
import { ProductDialog } from './masterdata.tsx'

/** Zeit und Pauschalen liegen nicht im Regal. */
const SERVICE = new Set(['HUR', 'MIN', 'DAY', 'WEE', 'MON', 'ANN', 'LS'])
type Dlg = null | 'in' | 'out' | 'count' | 'track' | { row: number }

export function StockPage({ state, go }: { state: AppState; go: Go }) {
  const { t, lang } = useT(), toast = useToast(), { run } = useBusy(), { data } = useLoad(() => api.stock()), { data: products } = useLoad(() => api.products()), [dlg, setDlg] = useState<Dlg>(null), [view, setView] = useState<'all' | 'low'>('all'), [q, setQ] = useState('')
  const s = q.trim().toLocaleLowerCase('de'), rows = (data?.rows ?? []).filter((r) => (view === 'all' || r.low) && (!s || `${r.product.name} ${r.product.articleNo ?? ''} ${r.product.gtin ?? ''} ${r.product.group ?? ''}`.toLocaleLowerCase('de').includes(s)))
  const save = (as: 'pdf' | 'csv' | 'count') => void run(async () => { const p = await api.stockExport(null, as); if (p) toast.ok(t('file_saved', { p })) })
  const shown = dlg && typeof dlg === 'object' ? data?.rows.find((r) => r.product.id === dlg.row) : undefined
  return <Page title={t('nav_stock')} actions={!!data?.rows.length && <><Menu kind="ghost" label={t('more')} items={[{ label: t('sk_out'), call: 'stockBook' as const, icon: PackageMinus, onClick: () => setDlg('out') }, { label: t('sk_list_pdf'), icon: FileDown, onClick: () => save('pdf') }, { label: t('sk_list_csv'), icon: FileSpreadsheet, onClick: () => save('csv') }, { label: t('sk_list_count'), icon: Printer, onClick: () => save('count') }, { label: t('sk_track'), call: 'stockTrack' as const, icon: Warehouse, onClick: () => setDlg('track') }]} /><Button call="stockCount" icon={ClipboardList} onClick={() => setDlg('count')}>{t('sk_count')}</Button><Button call="stockBook" kind="primary" icon={PackagePlus} onClick={() => setDlg('in')}>{t('sk_in')}</Button></>}>
    {data && !data.rows.length ? <Empty call="stockBook" icon={Warehouse} title={t('sk_empty_t')} body={t('sk_empty_b')}>{!!products?.length && <Button call="stockTrack" onClick={() => setDlg('track')}>{t('sk_track')}</Button>}<Button call="stockBook" kind="primary" icon={PackagePlus} onClick={() => setDlg('in')}>{t('sk_in')}</Button></Empty> : data && <>
      <div className="stats three"><div className="stat"><span>{t('sk_value')}</span><b>{fmtEur(data.value)}</b><span>{data.noCost ? t('sk_nocost', { n: data.noCost }) : t('sk_value_h')}</span></div><button type="button" className="stat" onClick={() => setView(view === 'low' ? 'all' : 'low')}><span>{t('sk_low')}</span><b>{data.low}</b><span>{t('sk_low_h')}</span></button><div className="stat"><span>{t('sk_items')}</span><b>{data.rows.length}</b><span>{!!data.untracked && t('sk_untracked', { n: data.untracked })}</span></div></div>
      <div className="toolbar"><Text type="search" className="search" placeholder={t('search')} aria-label={t('search')} value={q} onChange={setQ} /><Segmented label={t('sk_items')} value={view} onChange={setView} options={[{ value: 'all', label: t('all') }, { value: 'low', label: t('sk_low') }]} /></div>
      <div className="table-wrap"><table className="table"><thead><tr><th>{t('name')}</th><th className="num">{t('sk_have')}</th><th className="num">{t('sk_min')}</th><th className="num">{t('sk_cost')}</th><th className="num">{t('sk_worth')}</th><th>{t('sk_counted')}</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.product.id} className="go" tabIndex={0} onClick={() => setDlg({ row: r.product.id })} onKeyDown={(e) => { if (e.key === 'Enter') setDlg({ row: r.product.id }) }}><td><b>{r.product.name}</b>{(r.product.articleNo || r.product.gtin) && <small>{[r.product.articleNo, r.product.gtin].filter(Boolean).join(', ')}</small>}</td><td className="num tight"><span className={cx(r.low && 'badge', r.low && (dec(r.qty).lte(0) ? 'bad' : 'warn'))}>{qtyOf(r.qty, r.product.unit, lang)}</span></td><td className="num tight muted">{r.product.minStock ? fmtNum(r.product.minStock, 0, 4) : ''}</td><td className="num tight">{r.cost ? fmtEur(r.cost) : ''}</td><td className="num tight">{r.value ? fmtEur(r.value) : ''}</td><td className="tight muted">{r.counted ? fmtDate(r.counted) : ''}</td></tr>)}{!rows.length && <tr><td colSpan={6} className="muted">{t('no_match')}</td></tr>}</tbody></table></div></>}
    {(dlg === 'in' || dlg === 'out') && <BookDialog kind={dlg} products={products ?? []} state={state} go={go} onClose={() => setDlg(null)} />}
    {dlg === 'count' && <CountDialog rows={data?.rows ?? []} onClose={() => setDlg(null)} />}
    {dlg === 'track' && <TrackDialog products={products ?? []} onClose={() => setDlg(null)} />}
    {shown && <MovesDialog r={shown} state={state} go={go} onClose={() => setDlg(null)} />}
  </Page>
}

interface Row { p: ProductRow; qty: string; cost?: string }
/** Scannen oder suchen, Menge, fertig. Jeder weitere Scan desselben Artikels zählt eins dazu. */
function BookDialog({ kind, products, state, go, onClose }: { kind: 'in' | 'out'; products: ProductRow[]; state: AppState; go: Go; onClose: () => void }) {
  const { t, lang } = useT(), toast = useToast(), { busy, run } = useBusy(), scan = useRef<HTMLInputElement>(null), [rows, set] = useState<Row[]>([]), [date, setDate] = useState(localToday()), [note, setNote] = useState(''), [fresh, setFresh] = useState<Partial<Product> | null>(null)
  const add = (p: ProductRow) => set((l) => (l.some((r) => r.p.id === p.id) ? l.map((r) => (r.p.id === p.id ? { ...r, qty: plain(dec(r.qty).plus(1)) } : r)) : [{ p, qty: '1', cost: p.cost }, ...l]))
  const put = (id: number, x: Partial<Row>) => set((l) => l.map((r) => (r.p.id === id ? { ...r, ...x } : r)))
  const back = (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); scan.current?.focus() } }
  const save = (print: boolean) => run(async () => {
    await api.stockBook({ kind, date, note, items: rows.map((r) => ({ productId: r.p.id, qty: r.qty || '0', cost: kind === 'in' ? r.cost : undefined })) })
    toast.ok(t(kind === 'in' ? 'sk_in_done' : 'sk_out_done', { n: rows.length })); onClose()
    if (print) { presetLabels(rows.map((r) => ({ productId: r.p.id, copies: r.p.unit === 'C62' ? Math.ceil(Number(r.qty)) : 1 }))); go({ page: 'labels' }) }
  })
  return <><Modal wide title={t(kind === 'in' ? 'sk_in' : 'sk_out')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button>{kind === 'in' && state.prefs.modules.includes('labels') && <Button icon={Tag} busy={busy} disabled={!rows.length} onClick={() => void save(true)}>{t('sk_in_labels')}</Button>}<Button kind="primary" busy={busy} disabled={!rows.length} onClick={() => void save(false)}>{t(kind === 'in' ? 'sk_in_go' : 'sk_out_go')}</Button></>}>
    <ProductScan products={products} right="stock" inputRef={scan} autoFocus onPick={add} onUnknown={(x) => setFresh(/^\d{8,14}$/.test(x) ? { gtin: x, stock: true } : { name: x, stock: true })} />
    {rows.length ? <div className="table-wrap"><table className="table small"><thead><tr><th>{t('name')}</th><th className="num">{t('ed_qty')}</th><th />{kind === 'in' && <th className="num">{t('sk_cost')}</th>}<th /></tr></thead><tbody>{rows.map((r) => <tr key={r.p.id}><td><b>{r.p.name}</b><small>{t('sk_have')}: {qtyOf(r.p.onHand ?? '0', r.p.unit, lang)}</small></td><td style={{ width: 110 }}><Num aria-label={`${t('ed_qty')} ${r.p.name}`} max={4} value={r.qty} onChange={(v) => put(r.p.id, { qty: v })} onKeyDown={back} /></td><td className="tight">{unitLabel(r.p.unit, lang)}</td>{kind === 'in' && <td style={{ width: 130 }}><Num aria-label={`${t('sk_cost')} ${r.p.name}`} min={2} value={r.cost} onChange={(v) => put(r.p.id, { cost: v || undefined })} onKeyDown={back} /></td>}<td className="tight"><IconButton icon={Trash2} label={t('remove')} onClick={() => set((l) => l.filter((x) => x !== r))} /></td></tr>)}</tbody></table></div> : <p className="muted">{t('sk_scan_h')}</p>}
    {!!rows.length && <div className="grid g3"><Field label={t('date')}>{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field><Field label={t('note')} optional className="span2">{(id) => <Text id={id} value={note} placeholder={t(kind === 'in' ? 'sk_in_note' : 'sk_out_note')} onChange={setNote} />}</Field></div>}
  </Modal>
  {fresh && <ProductDialog initial={fresh} state={state} onClose={() => setFresh(null)} onSaved={(p) => { setFresh(null); add(p) }} />}</>
}
/** Inventur: Alle Artikel stehen schon da. Scannen zählt hoch, eintippen setzt die Menge. Leere Felder bleiben unberührt. */
function CountDialog({ rows, onClose }: { rows: StockRow[]; onClose: () => void }) {
  const { t, lang } = useT(), toast = useToast(), { busy, run } = useBusy(), [n, set] = useState<Record<number, string>>({}), [date, setDate] = useState(localToday()), [last, setLast] = useState<number>(), body = useRef<HTMLTableSectionElement>(null)
  const { data } = useLoad(() => api.stock(date), [date]), list = data?.rows ?? rows, done = Object.entries(n).filter(([, v]) => v !== '')
  const hit = (p: ProductRow) => { set((x) => ({ ...x, [p.id]: plain(dec(x[p.id]).plus(1)) })); setLast(p.id); body.current?.querySelector(`[data-id="${p.id}"]`)?.scrollIntoView({ block: 'nearest' }) }
  return <Modal wide title={t('sk_count')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={!done.length} onClick={() => void run(async () => { const d = await api.stockCount(done.map(([id, counted]) => ({ productId: Number(id), counted })), date); toast.ok(t('sk_count_done', { n: done.length, d })); onClose() })}>{t('sk_count_go', { n: done.length })}</Button></>}>
    <p>{t('sk_count_b')}</p>
    <div className="grid g3"><div className="span2"><ProductScan products={list.map((r) => r.product)} autoFocus onPick={hit} right="stock" onUnknown={(x) => toast.fail(t('sk_unknown', { d: x }))} /></div><DateInput aria-label={t('date')} value={date} onChange={setDate} /></div>
    <div className="table-wrap tall"><table className="table small"><thead><tr><th>{t('name')}</th><th className="num">{t('sk_should')}</th><th className="num">{t('sk_is')}</th><th className="num">{t('sk_diff')}</th></tr></thead><tbody ref={body}>{list.map((r) => { const v = n[r.product.id], diff = v === undefined || v === '' ? null : dec(v).minus(dec(r.qty)); return <tr key={r.product.id} data-id={r.product.id} className={cx(last === r.product.id && 'hit')}><td><b>{r.product.name}</b>{r.product.articleNo && <small>{r.product.articleNo}</small>}</td><td className="num tight">{qtyOf(r.qty, r.product.unit, lang)}</td><td style={{ width: 120 }}><Num aria-label={`${t('sk_is')} ${r.product.name}`} max={4} value={v ?? ''} onChange={(x) => set({ ...n, [r.product.id]: x })} onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); const all = [...body.current!.querySelectorAll('input')]; (all[all.indexOf(e.currentTarget) + 1] ?? all[0]).focus() }} /></td><td className={cx('num tight', diff && !diff.eq(0) && (diff.lt(0) ? 'minus' : 'plus'))}>{diff && (diff.gt(0) ? '+' : '') + fmtNum(plain(diff), 0, 4)}</td></tr> })}</tbody></table></div>
  </Modal>
}
function TrackDialog({ products, onClose }: { products: ProductRow[]; onClose: () => void }) {
  const { t, lang } = useT(), { busy, run } = useBusy(), any = products.some((p) => p.stock), [on, set] = useState(() => new Set(products.filter((p) => (any ? p.stock : !SERVICE.has(p.unit))).map((p) => p.id)))
  return <Modal title={t('sk_track')} onClose={onClose} footer={<><Button className="left" kind="ghost" onClick={() => set(on.size === products.length ? new Set() : new Set(products.map((p) => p.id)))}>{t(on.size === products.length ? 'none' : 'all')}</Button><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} onClick={() => void run(async () => { await api.stockTrack([...on]); onClose() })}>{t('save')}</Button></>}>
    <p>{t('sk_track_b')}</p>
    <div className="picks">{products.map((p) => <label key={p.id} className="pick"><input type="checkbox" checked={on.has(p.id)} onChange={(e) => { const s = new Set(on); if (e.target.checked) s.add(p.id); else s.delete(p.id); set(s) }} /><span><b>{p.name}</b>{p.articleNo && <small>{p.articleNo}</small>}</span><span className="muted">{unitLabel(p.unit, lang)}</span></label>)}</div>
  </Modal>
}
function MovesDialog({ r, state, go, onClose }: { r: StockRow; state: AppState; go: Go; onClose: () => void }) {
  const { t, lang } = useT(), toast = useToast(), { busy, run } = useBusy(), p = r.product, [edit, setEdit] = useState(false), [n, setN] = useState(''), { data } = useLoad(() => api.stockMoves(p.id), [p.id])
  const count = () => run(async () => { await api.stockCount([{ productId: p.id, counted: n }]); setN(''); toast.ok(t('saved')) })
  if (edit) return <ProductDialog initial={p} state={state} onClose={() => setEdit(false)} onSaved={() => setEdit(false)} />
  return <Modal wide title={p.name} onClose={onClose} footer={<><Button className="left" kind="ghost" onClick={() => setEdit(true)}>{t('edit')}</Button>{state.prefs.modules.includes('labels') && <Button icon={Tag} onClick={() => { presetLabels([{ productId: p.id, copies: 1 }]); go({ page: 'labels' }) }}>{t('nav_labels')}</Button>}<Button onClick={onClose}>{t('close')}</Button></>}>
    <div className="have"><b>{qtyOf(r.qty, p.unit, lang)}</b><span className="muted">{[r.value && `${t('sk_worth')} ${fmtEur(r.value)}`, p.minStock && `${t('sk_min')} ${fmtNum(p.minStock, 0, 4)}`].filter(Boolean).join(', ')}</span>
      <form onSubmit={(e) => { e.preventDefault(); if (n !== '') void count() }}><Num aria-label={t('sk_set')} placeholder={t('sk_set')} max={4} value={n} onChange={setN} /><Button type="submit" busy={busy} disabled={n === ''}>{t('sk_set_go')}</Button></form></div>
    {data && !data.length ? <p className="muted">{t('sk_no_moves')}</p> : <div className="table-wrap tall"><table className="table small"><tbody>{data?.map((m) => <tr key={m.id} className={cx((m.undone || m.undoOf !== null) && 'void')}><td className="tight">{fmtDate(m.date)}</td><td>{t(`mv_${m.kind}` as Key)}{m.undoOf !== null && `, ${t('mv_undo')}`}{m.docId !== null && <> <button type="button" className="link" onClick={() => go({ page: 'doc', id: m.docId! })}>{m.number}</button></>}{m.incomingId !== null && <> <button type="button" className="link" onClick={() => go({ page: 'inbox', id: m.incomingId! })}>{t('nav_inbox')}</button></>}{m.note && <small>{m.note}</small>}</td><td className={cx('num tight', dec(m.qty).lt(0) ? 'minus' : 'plus')}>{dec(m.qty).gt(0) && '+'}{fmtNum(m.qty, 0, 4)}</td><td className="num tight muted">{m.counted !== null ? `= ${fmtNum(m.counted, 0, 4)}` : m.cost ? fmtEur(m2(r2(dec(m.cost)))) : ''}</td><td className="tight">{m.docId === null && m.undoOf === null && !m.undone && <IconButton icon={Undo2} label={t('sk_undo')} onClick={() => void run(() => api.stockUndo(m.id))} />}</td></tr>)}</tbody></table></div>}
  </Modal>
}
/** Bucht die Ware einer Eingangsrechnung ein. Beim zweiten Mal kennt das Programm die Zuordnung schon. */
export function ArriveDialog({ incomingId, state, go, onClose }: { incomingId: number; state: AppState; go: Go; onClose: () => void }) {
  const { t, lang } = useT(), toast = useToast(), { busy, run } = useBusy(), { data } = useLoad(() => api.stockArrivals(incomingId), [incomingId]), { data: products } = useLoad(() => api.products()), [own, setOwn] = useState<Record<number, { productId?: number | null; qty?: string }>>({}), [fresh, setFresh] = useState<{ index: number; p: Partial<Product> } | null>(null)
  if (!data || !products) return null
  const rows = data.lines.map((l, index) => { const o = own[index] ?? {}, id = o.productId !== undefined ? o.productId : l.productId, product = products.find((p) => p.id === id); return { l, index, product, qty: o.qty ?? l.qty } }), take = rows.filter((r) => r.product && dec(r.qty).gt(0)), put = (i: number, x: { productId?: number | null; qty?: string }) => setOwn((o) => ({ ...o, [i]: { ...o[i], ...x } }))
  const save = (print: boolean) => run(async () => {
    await api.stockArrive(incomingId, take.map((r) => ({ index: r.index, productId: r.product!.id, qty: r.qty })))
    toast.ok(t('sk_in_done', { n: take.length })); onClose()
    if (print) { presetLabels(take.map((r) => ({ productId: r.product!.id, copies: r.product!.unit === 'C62' ? Math.ceil(Number(r.qty)) : 1 }))); go({ page: 'labels' }) }
  })
  return <><Modal wide title={t('sk_arrive')} onClose={onClose} footer={!data.booked && <><Button onClick={onClose}>{t('cancel')}</Button>{state.prefs.modules.includes('labels') && <Button icon={Tag} busy={busy} disabled={!take.length} onClick={() => void save(true)}>{t('sk_in_labels')}</Button>}<Button kind="primary" busy={busy} disabled={!take.length} onClick={() => void save(false)}>{t('sk_arrive_go', { n: take.length })}</Button></>}>
    {data.booked ? <p>{t('sk_arrive_done', { d: fmtDate(data.booked) })}</p> : <><p>{t('sk_arrive_b')}</p>
      <div className="arrive">{rows.map(({ l, index, product, qty }) => <div key={index}><div><b>{l.name}</b><small>{qtyOf(l.billed, l.unit, lang)}, {fmtEur(l.net)}</small></div>
        <Combo value={product?.name ?? ''} aria-label={`${t('sk_which')} ${l.name}`} placeholder={t('sk_which')} options={products.map((p) => ({ key: String(p.id), label: p.name, sub: p.articleNo, item: p }))} onPick={(p) => put(index, { productId: p.id })} onCreate={(name) => setFresh({ index, p: { name: name || l.name, gtin: l.gtin, unit: l.unit, stock: true, cost: dec(l.billed).gt(0) ? plain(dec(l.net).div(l.billed).round(4)) : undefined } })} />
        {product ? <span className="qty"><Num aria-label={`${t('ed_qty')} ${l.name}`} max={4} value={qty} onChange={(v) => put(index, { qty: v })} /><span>{unitLabel(product.unit, lang)}</span><IconButton icon={Trash2} label={t('sk_skip')} onClick={() => put(index, { productId: null })} /></span> : <Button small kind="ghost" onClick={() => setFresh({ index, p: { name: l.name, gtin: l.gtin, unit: l.unit, stock: true, cost: dec(l.billed).gt(0) ? plain(dec(l.net).div(l.billed).round(4)) : undefined } })}>{t('sk_as_new')}</Button>}</div>)}</div></>}
  </Modal>
  {fresh && <ProductDialog initial={fresh.p} state={state} onClose={() => setFresh(null)} onSaved={(p) => { put(fresh.index, { productId: p.id }); setFresh(null) }} />}</>
}
