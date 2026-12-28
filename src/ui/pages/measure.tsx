import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, DoorOpen, FileCheck2, FileText, Plus, Printer, RectangleVertical, Ruler, Trash2, TriangleAlert, X } from 'lucide-react'
import type { AppState, MeasureBill, MeasureDetail, ProductRow } from '../../service/types.ts'
import type { MeasureInvoice } from '../../service/measures.ts'
import { dec, m2, r2 } from '../../core/calc.ts'
import { kindOn } from '../../core/modules.ts'
import { billQty, deviation, digits, evaluate, guessTake, measure, OPENING_RULES, pretty, type MeasureData, type MeasurePos, type Measured, type Opening, type OpeningRule, type Room, type Take } from '../../core/measure.ts'
import { UNITS, unitLabel } from '../../core/units.ts'
import { api, CallError, pendingSaves } from '../api.ts'
import { Area, Badge, Button, Combo, cx, DateInput, Empty, Field, fmtDate, fmtEur, fmtNum, IconButton, Menu, Modal, Num, Page, Segmented, Select, Switch, Text, useBusy, useDebounced, useLoad, useToast } from '../ui.tsx'
import { useMay } from '../may.ts'
import { PdfView } from '../pdf.tsx'
import { usePrint } from '../print.tsx'
import { useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'
import { ContactDialog } from './masterdata.tsx'

const uid = () => Math.random().toString(36).slice(2, 10)
/** Das Blatt ist deutsch, daher auch die Vorschläge. */
const ROOMS = ['Wohnzimmer', 'Schlafzimmer', 'Kinderzimmer', 'Küche', 'Bad', 'Gäste-WC', 'Flur', 'Treppenhaus', 'Büro', 'Keller', 'Dachgeschoss', 'Garage', 'Fassade']
const TAKE_FOR: Record<string, Take[]> = { MTK: ['walls', 'ceiling', 'floor'], MTR: ['perimeter'] }
const worth = (p: MeasurePos, d: MeasureData, m: Measured) => m2(r2(dec(billQty(p, m).qty).times(dec(d.prices === 'gross' && p.gross ? p.gross : p.unitPrice)).times(dec(100).minus(dec(p.discountPct)).div(100))))

export function MeasurePage({ state, go, id }: { state: AppState; go: Go; id?: number }) {
  const { t } = useT(), { data, error } = useLoad(() => (id === undefined ? Promise.resolve(undefined) : api.measure(id)), [id])
  if (id === undefined) return <MeasureList state={state} go={go} />
  if (error) return <div className="page"><Empty icon={Ruler} title={t('e_not_found')} body={t('ms_gone')}><Button onClick={() => go({ page: 'measure' })}>{t('nav_measure')}</Button></Empty></div>
  return data ? <MeasureEditor key={id} x={data} state={state} go={go} /> : null
}
function MeasureList({ state, go }: { state: AppState; go: Go }) {
  const { t } = useT(), may = useMay(), whole = may('measures', true), { busy, run } = useBusy(), { data } = useLoad(() => api.measures()), { data: docs } = useLoad(() => (whole && may('docs') ? api.docs({ kinds: ['order', 'quote'] }) : Promise.resolve([])), [whole]), [pick, setPick] = useState(false), [q, setQ] = useState('')
  const open = (docs ?? []).filter((d) => d.status === 'final' && !['settled', 'declined', 'cancelled'].includes(d.payStatus)), s = q.trim().toLocaleLowerCase('de'), rows = (data ?? []).filter((r) => !s || `${r.title} ${r.customer} ${r.source ?? ''} ${r.number ?? ''}`.toLocaleLowerCase('de').includes(s))
  const start = (doc?: number) => void run(async () => { const id = await api.measureNew(doc); setPick(false); go({ page: 'measure', id }) }), create = () => (open.length ? setPick(true) : start())
  const make = <Button kind="primary" icon={Plus} busy={busy} onClick={create}>{t('ms_new')}</Button>
  return <Page title={t('nav_measure')} actions={!!data?.length && make}>
    {data && !data.length ? <Empty icon={Ruler} title={t('ms_empty_t')} body={t('ms_empty_b')}>{make}</Empty> : data && <>
      <div className="toolbar"><Text type="search" className="search" placeholder={t('search')} aria-label={t('search')} value={q} onChange={setQ} /></div>
      <div className="table-wrap"><table className="table"><thead><tr><th>{t('ms_site')}</th><th>{t('date')}</th><th>{t('ms_source')}</th>{whole && <th className="num">{t('net')}</th>}<th /></tr></thead><tbody>{rows.map((r) => <tr key={r.id} className="go" tabIndex={0} onClick={() => go({ page: 'measure', id: r.id })} onKeyDown={(e) => { if (e.key === 'Enter') go({ page: 'measure', id: r.id }) }}><td><b>{r.title || r.customer || t('ms_untitled')}</b>{r.title && <small>{r.customer}</small>}</td><td className="tight">{fmtDate(r.date)}</td><td className="tight">{r.source}</td>{whole && <td className="num tight">{fmtEur(r.net)}</td>}<td className="tight">{r.state === 'open' ? null : r.state === 'draft' ? <Badge status="draft" /> : <span className={cx('badge', r.state === 'billed' ? 'good' : 'warn')}>{r.state === 'billed' ? r.number ?? t('tm_f_billed') : t('ms_partial')}</span>}</td></tr>)}{!rows.length && <tr><td colSpan={5} className="muted">{t('no_match')}</td></tr>}</tbody></table></div></>}
    {pick && <Modal title={t('ms_new')} onClose={() => setPick(false)}><p>{t('ms_pick')}</p><div className="picks">{open.map((d) => <button key={d.id} type="button" disabled={busy} onClick={() => start(d.id)}><span><b>{d.partner}</b><small className="muted"> {t(`k_${d.kind}` as Key)} {d.number}, {fmtDate(d.date)}</small></span><span className="num">{fmtEur(d.net)}</span></button>)}</div><div><Button icon={Plus} busy={busy} onClick={() => start()}>{t('ms_blank')}</Button></div></Modal>}
  </Page>
}

const code = (e: unknown): string => (e instanceof CallError ? e.code : '')
function MeasureEditor({ x, state, go }: { x: MeasureDetail; state: AppState; go: Go }) {
  const { t } = useT(), may = useMay(), whole = may('measures', true), toast = useToast(), { busy, run } = useBusy(), printer = usePrint(state.prefs.printers.documents), [d, set] = useState(x.data), [dirty, setDirty] = useState(false), [bill, setBill] = useState(false), [fresh, setFresh] = useState<string | null>(null), form = useRef<HTMLDivElement>(null)
  const { data: products } = useLoad(() => api.products()), { data: contacts } = useLoad(() => api.contacts()), small = state.company!.smallBusiness, id = x.id
  const u = (p: Partial<MeasureData>) => { set((o) => ({ ...o, ...p })); setDirty(true) }
  const setRoom = (k: string, p: Partial<Room>) => u({ rooms: d.rooms.map((r) => (r.id === k ? { ...r, ...p } : r)) }), setPos = (k: string, p: Partial<MeasurePos>) => u({ positions: d.positions.map((r) => (r.id === k ? { ...r, ...p } : r)) })
  const latest = useRef(d), dirtyRef = useRef(false); latest.current = d; dirtyRef.current = dirty
  // Auf dem Server können zwei Personen dasselbe Aufmaß offen haben. Wer später sichert, überschreibt dann nichts.
  const at = useRef(x.at), queue = useRef<Promise<unknown>>(Promise.resolve()), [clash, setClash] = useState(false), many = !!state.me
  const store = (v: MeasureData): Promise<void> => { const p = queue.current.then(async () => { at.current = await api.measureSave(id, v, many ? at.current : undefined) }); queue.current = p.catch(() => undefined); return p }
  const save = async () => { if (!dirtyRef.current) return; const v = latest.current; try { await store(v) } catch (e) { if (code(e) === 'draft_changed') setClash(true); throw e } if (latest.current === v) { dirtyRef.current = false; setDirty(false) } }
  const copy = async () => { const n = await api.measureNew(); await api.measureSave(n, latest.current); dirtyRef.current = false; setDirty(false); return n }, load = (n: MeasureDetail) => { at.current = n.at; dirtyRef.current = false; set(n.data); setDirty(false) }
  const leave = async () => { if (!dirtyRef.current) return; const v = latest.current; dirtyRef.current = false; try { await store(v) } catch (e) { if (code(e) !== 'draft_changed') throw e; await copy(); toast.ok(t('ed_kept')) } }
  useEffect(() => { if (many && x.at > at.current && !dirtyRef.current) load(x) }, [x.at])
  useEffect(() => { if (!dirty || clash) return; const h = setTimeout(() => void save().catch((e: unknown) => { if (code(e) !== 'draft_changed') toast.fail(e) }), 1000); return () => clearTimeout(h) }, [d, dirty, clash])
  useEffect(() => { pendingSaves.add(leave); return () => { pendingSaves.delete(leave); void leave().catch(toast.fail) } }, [])
  const slow = useDebounced(d, 450), { data: pdf } = useLoad(() => api.measurePreview(id, slow), [slow], true), all = useMemo(() => new Map(d.positions.map((p) => [p.id, measure(p, d.rooms)])), [d.positions, d.rooms])
  const total = m2(d.positions.reduce((s, p) => s.plus(dec(worth(p, d, all.get(p.id)!))), dec(0))), draft = x.docs.find((k) => k.status === 'draft'), missing = [...new Set([...all.values()].flatMap((m) => m.missing))], bad = [...all.values()].reduce((n, m) => n + m.bad, 0)
  // Nach dem Anlegen steht der Zeiger im ersten Feld der neuen Zeile.
  const focus = (sel: string) => setTimeout(() => form.current?.querySelector<HTMLInputElement>(sel)?.focus(), 30)
  const addRoom = () => { const r: Room = { id: uid(), name: '', l: '', b: '', h: d.rooms.at(-1)?.h ?? '', openings: [] }; u({ rooms: [...d.rooms, r] }); focus(`[data-room="${r.id}"] input`) }
  const addPos = (p?: ProductRow) => { const n: MeasurePos = { id: uid(), name: p?.name ?? '', description: p?.description, articleNo: p?.articleNo, productId: p?.id, unit: p?.unit ?? 'MTK', unitPrice: p?.price ?? '', gross: d.prices === 'gross' ? p?.gross : undefined, taxCase: p?.taxCase ?? (small ? 'KU' : 'S19'), labor: p?.labor, take: guessTake(p?.name ?? '', p?.unit ?? ''), skip: [], rule: state.prefs.work.openings, rows: [] }; u({ positions: [...d.positions, n] }); focus(`[data-pos="${n.id}"] input`) }
  const sheet = (blank: boolean, how: 'print' | 'pdf') => void run(async () => { await save(); if (how === 'print') await printer.print((name) => api.measureSheetPrint(id, blank, name)); else { const f = await api.measureSheetSave(id, blank); if (f) toast.ok(t('file_saved', { p: f })) } })
  return <div className="editor">
    {clash && <Modal title={t('ed_clash_t')} onClose={() => setClash(false)} footer={<><Button busy={busy} onClick={() => void run(async () => { const n = await copy(); go({ page: 'measure', id: n }) })}>{t('ed_clash_copy')}</Button><Button kind="primary" busy={busy} onClick={() => void run(async () => { load(await api.measure(id)); setClash(false) })}>{t('ed_clash_new')}</Button></>}><p>{t('ed_clash_b')}</p><p className="muted">{t('ed_clash_h')}</p></Modal>}
    <div className="ed-form ms" ref={form}>
      <header className="ed-head"><h1>{t('nav_measure')}</h1>{d.source && (may('doc') ? <button type="button" className="link" onClick={() => go({ page: 'doc', id: d.source!.id })}>{d.source.number}</button> : <span className="muted">{d.source.number}</span>)}<span className="muted" style={{ marginLeft: 'auto' }}>{dirty ? t('ed_unsaved') : t('saved')}</span><IconButton icon={Trash2} label={t('delete')} onClick={() => void run(async () => { await api.measureDelete(id); dirtyRef.current = false; go({ page: 'measure' }) })} /></header>
      <section className="ed-sec grid g3"><Field label={t('partner')}>{(i) => <Combo id={i} value={d.customer} autoFocus={!d.customer} placeholder={t('ed_find_customer')} onText={(customer) => u({ customer, contactId: undefined })} options={(contacts ?? []).map((c) => ({ key: String(c.id), label: c.name, sub: c.city, item: c }))} onPick={(c) => u({ customer: c.name, contactId: c.id })} onCreate={may('contactSave') ? setFresh : undefined} />}</Field><Field label={t('ms_site')} optional>{(i) => <Text id={i} value={d.title} onChange={(title) => u({ title })} />}</Field><Field label={t('ms_date')}>{(i) => <DateInput id={i} value={d.date} onChange={(date) => u({ date })} />}</Field></section>

      <section className="ed-sec"><div><h2>{t('ms_rooms')}</h2><p className="muted">{t('ms_rooms_h')}</p></div>
        <datalist id="ms-rooms">{ROOMS.map((r) => <option key={r} value={r} />)}</datalist>
        {!!d.rooms.length && <div className="lines">{d.rooms.map((r) => <RoomRow key={r.id} r={r} rooms={d.rooms} set={(p) => setRoom(r.id, p)} onNext={addRoom} onRemove={() => u({ rooms: d.rooms.filter((k) => k !== r), positions: d.positions.map((p) => ({ ...p, skip: p.skip.filter((k) => k !== r.id) })) })} />)}</div>}
        <div><Button icon={Plus} onClick={addRoom}>{t('ms_room_add')}</Button></div></section>

      <section className="ed-sec"><h2>{t('ed_lines')}</h2>
        <div className="lines">{d.positions.map((p, i) => <PosRow key={p.id} p={p} m={all.get(p.id)!} d={d} products={products ?? []} set={(v) => setPos(p.id, v)} move={(by) => { const l = [...d.positions]; l.splice(i, 1); l.splice(i + by, 0, p); u({ positions: l }) }} first={i === 0} last={i === d.positions.length - 1} onRemove={() => u({ positions: d.positions.filter((k) => k !== p) })} focus={focus} whole={whole} />)}</div>
        <div><Button icon={Plus} onClick={() => addPos()}>{t('ed_add_line')}</Button></div></section>
      <details className="more" open={!!x.data.note}><summary>{t('note')}</summary><div><Area rows={2} value={d.note} placeholder={t('ms_note_ph')} onChange={(note) => u({ note: note || undefined })} /></div></details>
    </div>
    <div className="ed-side"><div className="ed-paper"><PdfView bytes={pdf} /></div>
      <div className="ed-bar">
        {(!!missing.length || !!bad) && <ul className="issues">{!!missing.length && <li className="warning"><TriangleAlert size={15} />{t('ms_missing', { n: missing.map((k) => k || t('ms_room')).join(', ') })}</li>}{!!bad && <li className="warning"><TriangleAlert size={15} />{t('ms_bad', { n: bad })}</li>}</ul>}
        {!!x.docs.length && may('doc') && <div className="link-row">{x.docs.map((k) => <button key={k.id} type="button" className={cx('badge', k.status === 'final' ? 'good' : 'dim')} onClick={() => go({ page: 'doc', id: k.id })}>{t(`k_${k.kind}` as Key)} {k.number ?? t('st_draft')}</button>)}</div>}
        {whole && <div className="ed-total"><span className="muted">{t(d.prices === 'gross' ? 'gross' : 'net')}</span><b className="num">{fmtEur(total)}</b></div>}
        <div className="actions"><Menu icon={Printer} label={t('ms_sheet')} items={[{ label: t('ms_print'), icon: Printer, onClick: () => sheet(false, 'print') }, { label: t('ms_pdf'), icon: FileText, onClick: () => sheet(false, 'pdf') }, { label: t('ms_blank_print'), icon: Printer, onClick: () => sheet(true, 'print') }, { label: t('ms_blank_pdf'), icon: FileText, onClick: () => sheet(true, 'pdf') }]} />
          {draft ? <Button call="doc" kind="primary" icon={FileCheck2} onClick={() => void run(async () => { await save(); go({ page: 'doc', id: draft.id }) })}>{t('ms_to_draft')}</Button> : <Button call="measureBill" kind={x.docs.some((k) => k.kind !== 'partial') ? 'plain' : 'primary'} icon={FileCheck2} busy={busy} disabled={!d.customer.trim() || dec(total).lte(0) || !!missing.length || !!bad} onClick={() => void run(async () => { await save(); setBill(true) })}>{t('tm_bill')}</Button>}</div>
      </div></div>
    {bill && <MeasureBillDialog id={id} d={d} state={state} go={go} onClose={() => setBill(false)} />}{printer.dialog}
    {fresh !== null && <ContactDialog compact initial={{ name: fresh }} onClose={() => setFresh(null)} onSaved={(c) => { setFresh(null); u({ customer: c.name, contactId: c.id }) }} />}
  </div>
}

/** Maß, das auch eine kleine Rechnung wie 2,40+1,15 versteht */
function Dim({ value, onChange, label, hint, onEnter }: { value: string; onChange: (v: string) => void; label: string; /** steht im leeren Feld */ hint?: string; onEnter?: () => void }) {
  return <input type="text" inputMode="decimal" autoComplete="off" aria-label={label} placeholder={hint} className={cx('input num', value.trim() && !evaluate(value)?.gt(0) && 'bad')} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter() } }} />
}
const DOOR = { w: '0,885', h: '2,01' }
function RoomRow({ r, rooms, set, onNext, onRemove }: { r: Room; rooms: Room[]; set: (p: Partial<Room>) => void; onNext: () => void; onRemove: () => void }) {
  const { t } = useT(), area = (take: Take, unit = 'MTK') => { const m = measure({ id: '', name: '', unit, unitPrice: '', taxCase: 'S19', take: [take], skip: [], rule: 'all', rows: [] }, [r]); return m.rows.length ? `${t(`mt_${take}`)} ${fmtNum(m.total)} ${unitLabel(unit)}` : '' }
  // Ein weiteres Fenster ist meist so groß wie das letzte, Türen haben ein übliches Maß.
  const add = (kind: Opening['kind']) => { const like = rooms.flatMap((k) => k.openings).filter((o) => o.kind === kind).at(-1); set({ openings: [...r.openings, { id: uid(), kind, n: '1', w: like?.w ?? (kind === 'door' ? DOOR.w : ''), h: like?.h ?? (kind === 'door' ? DOOR.h : '') }] }) }
  const put = (id: string, p: Partial<Opening>) => set({ openings: r.openings.map((o) => (o.id === id ? { ...o, ...p } : o)) }), info = [area('walls'), area('ceiling'), area('perimeter', 'MTR')].filter(Boolean).join(', ')
  return <div className="line" data-room={r.id}><div className="ms-room"><input list="ms-rooms" type="text" autoComplete="off" className="input" aria-label={t('ms_room')} placeholder={t('ms_room')} value={r.name} onChange={(e) => set({ name: e.target.value })} />{([['l', 'ms_l'], ['b', 'ms_w'], ['h', 'ms_h']] as const).map(([k, l]) => <div key={k} data-l={t(l)}><Dim label={t(l)} value={r[k]} onChange={(v) => set({ [k]: v })} onEnter={k === 'h' ? onNext : undefined} /></div>)}<IconButton icon={Trash2} label={t('remove')} onClick={onRemove} /></div>
    {r.openings.map((o) => <div key={o.id} className="ms-open"><span>{t(`mt_${o.kind}`)}</span><Dim label={t('ms_n')} value={o.n} onChange={(n) => put(o.id, { n })} /><span>×</span><Dim label={t('ms_w')} hint={t('ms_w')} value={o.w} onChange={(w) => put(o.id, { w })} /><span>×</span><Dim label={t('ms_h')} hint={t('ms_h')} value={o.h} onChange={(h) => put(o.id, { h })} /><IconButton icon={X} label={t('remove')} onClick={() => set({ openings: r.openings.filter((k) => k !== o) })} /></div>)}
    <div className="line-foot"><Button small kind="ghost" icon={RectangleVertical} onClick={() => add('window')}>{t('mt_window')}</Button><Button small kind="ghost" icon={DoorOpen} onClick={() => add('door')}>{t('mt_door')}</Button><span className="ms-info">{info}</span></div></div>
}
function PosRow({ p, m, d, products, set, move, first, last, onRemove, focus, whole }: { p: MeasurePos; m: Measured; d: MeasureData; products: ProductRow[]; set: (p: Partial<MeasurePos>) => void; move: (by: number) => void; first: boolean; last: boolean; onRemove: () => void; focus: (sel: string) => void; /** auch die Preise */ whole: boolean }) {
  const { t, lang } = useT(), takes = d.rooms.length ? TAKE_FOR[p.unit] ?? [] : [], q = billQty(p, m), dev = m.rows.length ? deviation(p.planned, m.total) : null, own = !p.trace, unit = unitLabel(p.unit, lang), opens = d.rooms.some((r) => !p.skip.includes(r.id) && r.openings.some((o) => p.take.includes('walls') || (p.take.includes('perimeter') && o.kind === 'door')))
  // Eine leere Zeile steht nur dort, wo sonst nichts gemessen würde. Ihre Kennung bleibt beim ersten Zeichen dieselbe, sonst verlöre das Feld den Zeiger.
  const [blank] = useState(uid), rows = p.rows.length ? p.rows : p.take.length || q.how === 'planned' ? [] : [{ id: blank, text: '', formula: '' }], put = (id: string, v: { text?: string; formula?: string }) => set({ rows: rows.map((r) => (r.id === id ? { ...r, ...v } : r)) })
  const add = () => { const n = rows.find((k) => !k.text && !k.formula) ?? { id: uid(), text: '', formula: '' }; if (!rows.includes(n)) set({ rows: [...p.rows, n] }); focus(`[data-row="${n.id}"] input`) }
  return <div className="line" data-pos={p.id}>
    {own ? <div className={cx('ms-pos', !whole && 'bare')}><Combo value={p.name} aria-label={t('ed_line_name')} placeholder={t('ed_line_find')} onText={(name) => set({ name, ...(String(p.take) === String(guessTake(p.name, p.unit)) ? { take: guessTake(name, p.unit) } : {}) })} options={products.map((k) => ({ key: String(k.id), label: k.name, sub: k.articleNo, right: whole ? `${fmtEur(k.price)} / ${unitLabel(k.unit, lang)}` : unitLabel(k.unit, lang), item: k }))} onPick={(k) => set({ name: k.name, description: k.description, articleNo: k.articleNo, productId: k.id, unit: k.unit, unitPrice: k.price, gross: d.prices === 'gross' ? k.gross : undefined, taxCase: k.taxCase, labor: k.labor, take: guessTake(k.name, k.unit) })} /><Select aria-label={t('ed_unit')} value={p.unit} onChange={(v) => set({ unit: v, take: p.take.filter((x) => TAKE_FOR[v]?.includes(x)) })} options={UNITS.map((x) => ({ value: x.code, label: x[lang] }))} />{whole && <Num aria-label={t('ed_price')} placeholder={t('ms_price')} min={2} value={p.unitPrice} onChange={(unitPrice) => set({ unitPrice, gross: undefined })} />}<IconButton icon={Trash2} label={t('remove')} onClick={onRemove} /></div>
      : <div className="ms-name"><b>{p.name}</b><span className="muted">{t(d.source?.kind === 'quote' ? 'ms_quoted' : 'ms_ordered', { n: `${fmtNum(p.planned ?? '0', 0, 4)} ${unit}` })}</span></div>}
    {!!takes.length && <div className="checks">{takes.map((k) => <button key={k} type="button" className={cx('chip', p.take.includes(k) && 'on')} aria-pressed={p.take.includes(k)} onClick={() => set({ take: p.take.includes(k) ? p.take.filter((x) => x !== k) : [...p.take, k] })}>{t(`mt_${k}`)}</button>)}</div>}
    {!!p.take.length && d.rooms.length > 1 && <div className="ms-skip"><span className="muted">{t('ms_in')}</span>{d.rooms.map((r, i) => <label key={r.id} className="tick"><input type="checkbox" checked={!p.skip.includes(r.id)} onChange={(e) => set({ skip: e.target.checked ? p.skip.filter((x) => x !== r.id) : [...p.skip, r.id] })} />{r.name || `${t('ms_room')} ${i + 1}`}</label>)}</div>}
    {opens && <label className="ms-rule"><span>{t('ms_rule')}</span><Select<OpeningRule> value={p.take.includes('perimeter') && p.rule === '0.1' ? '2.5' : p.rule} onChange={(rule) => set({ rule })} options={OPENING_RULES.filter((v) => v !== '0.1' || !p.take.includes('perimeter')).map((v) => ({ value: v, label: t(v === '2.5' && p.take.includes('perimeter') ? 'mr_len' : (`mr_${v.replace('.', '_')}` as Key)) }))} /></label>}
    {!!rows.length && <div className="ms-rows">{rows.map((r) => { const v = r.formula.trim() ? evaluate(r.formula) : undefined; return <div key={r.id} data-row={r.id}><Text aria-label={t('ms_part')} placeholder={t('ms_part')} value={r.text} onChange={(text) => put(r.id, { text })} /><Text aria-label={t('ms_formula')} placeholder={t('ms_formula_ph')} className={cx(v === null && 'bad')} value={r.formula} onChange={(formula) => put(r.id, { formula })} onBlur={() => { if (v) put(r.id, { formula: pretty(r.formula) }) }} onKeyDown={(e) => { if (e.key === 'Enter' && r.formula.trim()) { e.preventDefault(); add() } }} /><span className="num">{v ? fmtNum(v.round(digits(p.unit)).toFixed(), digits(p.unit), 4) : ''}</span>{p.rows.length ? <IconButton icon={X} label={t('remove')} onClick={() => set({ rows: p.rows.filter((k) => k !== r) })} /> : <span />}</div> })}</div>}
    <div className="line-foot"><Button small kind="ghost" icon={Plus} onClick={add}>{t('ms_row_add')}</Button>{!(first && last) && <><IconButton icon={ArrowUp} label={t('ed_up')} disabled={first} onClick={() => move(-1)} /><IconButton icon={ArrowDown} label={t('ed_down')} disabled={last} onClick={() => move(1)} /></>}{!own && <IconButton icon={Trash2} label={t('remove')} onClick={onRemove} />}
      <span className="ms-sum">{dev && !dec(dev).eq(0) && <span className={cx('badge', dec(dev).abs().gt(10) && 'warn')}>{dec(dev).gt(0) && '+'}{fmtNum(dev, 0, 1)} %</span>}<b>{q.how === 'none' ? t('ms_not') : `${fmtNum(q.qty, q.how === 'measured' ? digits(p.unit) : 0, 4)} ${unit}`}</b>{whole && q.how !== 'none' && <span className="muted">{fmtEur(worth(p, d, m))}</span>}</span></div>
  </div>
}
function MeasureBillDialog({ id, d, state, go, onClose }: { id: number; d: MeasureData; state: AppState; go: Go; onClose: () => void }) {
  const { data } = useLoad(() => api.measureBillInfo(id), [id])
  return data ? <BillForm id={id} d={d} info={data} state={state} go={go} onClose={onClose} /> : null
}
function BillForm({ id, d, info, state, go, onClose }: { id: number; d: MeasureData; info: MeasureBill; state: AppState; go: Go; onClose: () => void }) {
  const { t, lang } = useT(), { busy, run } = useBusy(), [kind, setKind] = useState(info.kind), ready = info.positions.filter((p) => p.how !== 'none'), [off, setOff] = useState<Set<string>>(() => new Set(info.positions.filter((p) => p.billed).map((p) => p.id))), [minus, setMinus] = useState(() => new Set(info.partials.filter((p) => p.own).map((p) => p.id))), [sheet, setSheet] = useState(state.prefs.work.sheet)
  const on = ready.filter((p) => !off.has(p.id)), sum = m2(on.reduce((s, p) => s.plus(dec(p.net)), dec(0)).minus(kind === 'invoice' ? dec(0) : info.partials.filter((p) => minus.has(p.id)).reduce((s, p) => s.plus(dec(d.prices === 'gross' ? p.gross : p.net)), dec(0)))), wide = d.source?.kind === 'order' && on.some((p) => { const o = d.positions.find((k) => k.id === p.id), x = p.how === 'measured' ? deviation(o?.planned, p.qty) : null; return !!x && dec(x).abs().gt(10) })
  const progress = kindOn('partial', state.prefs.modules) || !!info.partials.length, toggle = <T,>(s: Set<T>, k: T, v: boolean) => { const n = new Set(s); if (v) n.add(k); else n.delete(k); return n }
  const make = () => run(async () => { const x: MeasureInvoice = { positions: on.map((p) => p.id), kind, deduct: [...minus], sheet }; go({ page: 'doc', id: await api.measureBill(id, x) }) })
  return <Modal title={t('ms_bill_t')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={!on.length} onClick={() => void make()}>{t('tm_bill_go')}</Button></>}>
    {progress && <Segmented label={t('ms_kind')} value={kind} onChange={setKind} options={(['invoice', 'partial', 'final'] as const).map((v) => ({ value: v, label: t(`mk_${v}`) }))} />}
    {kind === 'partial' && <p className="muted">{t('ms_partial_h')}</p>}
    <div className="picks">{info.positions.map((p) => <label key={p.id} className="pick"><input type="checkbox" disabled={p.how === 'none'} checked={p.how !== 'none' && !off.has(p.id)} onChange={(e) => setOff(toggle(off, p.id, !e.target.checked))} /><span><b>{p.name}</b><small>{p.how === 'none' ? t('ms_not') : `${fmtNum(p.qty, 0, 4)} ${unitLabel(p.unit, lang)}${p.how === 'planned' ? `, ${t('ms_as_planned')}` : ''}${p.billed ? `, ${t('ms_billed', { n: p.billed })}` : ''}`}</small></span><span className="num">{p.how === 'none' ? '' : fmtEur(p.net)}</span></label>)}</div>
    {kind !== 'invoice' && !!info.partials.length && <><h3>{t('partials_t')}</h3><div className="picks">{info.partials.map((p) => <label key={p.id} className="pick"><input type="checkbox" checked={minus.has(p.id)} onChange={(e) => setMinus(toggle(minus, p.id, e.target.checked))} /><span><b>{p.number}</b><small>{fmtDate(p.date)}</small></span><span className="num">{fmtEur(m2(dec(d.prices === 'gross' ? p.gross : p.net).neg()))}</span></label>)}</div></>}
    <div className="ed-total"><span className="muted">{t(d.prices === 'gross' ? 'gross' : 'net')}</span><b className="num">{fmtEur(sum)}</b></div>
    <Switch checked={sheet} onChange={setSheet} label={t('ms_attach')} hint={t('ms_attach_h')} />
    {wide && <p className="note"><TriangleAlert size={16} aria-hidden /><span>{t('ms_wide')}</span></p>}
  </Modal>
}
