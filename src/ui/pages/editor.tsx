import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, CircleAlert, CircleCheck, CircleDashed, ClipboardCheck, Copy, FileText, PackagePlus, Plus, SlidersHorizontal, Timer, Trash2, TriangleAlert } from 'lucide-react'
import type { DocData, DocLine, EFormat } from '../../core/types.ts'
import type { AppState, Contact, DocDetail, ProductRow } from '../../service/types.ts'
import { addDays, computeTotals } from '../../core/calc.ts'
import { DOC_TYPES } from '../../core/doctypes.ts'
import { grossOf, netOf, shelf } from '../../core/goods.ts'
import { laborCost, laborPct } from '../../core/labor.ts'
import { deductions } from '../../core/partials.ts'
import { hm } from '../../core/worktime.ts'
import { UNITS, unitLabel } from '../../core/units.ts'
import { api, CallError, pendingSaves } from '../api.ts'
import { Area, Button, Combo, cx, DateInput, Field, fmtDate, fmtEur, IconButton, Modal, Num, Segmented, Select, Switch, Text, useBusy, useDebounced, useLoad, useToast } from '../ui.tsx'
import { useMay } from '../may.ts'
import { useIssue } from '../forms.tsx'
import { AccountSelect, liveAccounts } from '../accounts.tsx'
import { formatIban } from '../../core/ids.ts'
import { PdfView } from '../pdf.tsx'
import { qtyOf } from '../scan.tsx'
import { partyOf, partyText } from '../sample.ts'
import { useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'
import { Internal } from './internal.tsx'
import { ContactDialog, useTaxOptions } from './masterdata.tsx'
import { RuleList } from './report.tsx'
import type { RuleMessage } from '../../core/types.ts'
import { TemplateThumbs } from './templates.tsx'
import { BillDialog } from './times.tsx'

const FORMATS: EFormat[] = ['zugferd', 'xrechnung-cii', 'xrechnung-ubl', 'pdf']
const newLine = (taxCase: DocLine['taxCase']): DocLine => ({ id: Math.random().toString(36).slice(2, 10), name: '', qty: '1', unit: 'C62', unitPrice: '', taxCase })

export function Editor({ doc, state, go }: { doc: DocDetail; state: AppState; go: Go }) {
  const { t } = useT(), id = doc.id, may = useMay(), many = !!state.me, toast = useToast(), { busy, run } = useBusy(), issueText = useIssue()
  const [d, set] = useState(doc.data), [clash, setClash] = useState<string | null>(null), [again, setAgain] = useState(0), [dirty, setDirty] = useState(false), [dialog, setDialog] = useState<null | { name: string } | Contact>(null), [confirm, setConfirm] = useState(false), [partials, setPartials] = useState(false), [failed, setFailed] = useState<RuleMessage[] | null>(null)
  const u = (p: Partial<DocData>) => { set((x) => ({ ...x, ...p })); setDirty(true) }
  const type = DOC_TYPES[d.kind], self = d.kind === 'self_billing', plain = d.kind === 'delivery', small = state.company!.smallBusiness && !self
  // Zur Wahl steht nur, was eine IBAN hat und noch verwendet wird. Das erste ist das Standardkonto.
  const payTo = self ? [] : liveAccounts(state).filter((a) => a.iban), payOn = payTo.find((a) => a.id === d.accountId) ?? payTo[0]
  const { data: contacts } = useLoad(() => api.contacts()), { data: products } = useLoad(() => api.products())
  const slow = useDebounced(d, 450), quick = useDebounced(d, 150)
  const { data: check } = useLoad(() => api.docCheck(quick), [quick], true), { data: pdf } = useLoad(() => api.docPreview(slow), [slow], true), { data: number } = useLoad(() => api.docNumberPreview(d.kind, d.date || state.company!.name), [d.kind, d.date])
  const billable = type.isInvoice && !self && !['cancellation', 'credit_note'].includes(d.kind), { data: open } = useLoad(() => (billable && may('timeOpen') && state.prefs.modules.includes('time') && d.partner.name ? api.timeOpen(d.contactId ?? null, d.partner.name) : Promise.resolve(null)), [d.contactId, d.partner.name]), [take, setTake] = useState(false), [sheets, setSheets] = useState(false)
  const labor = billable && (d.partner.isPrivate || d.laborNote !== undefined) && !!laborCost(d)
  const totals = useMemo(() => computeTotals(d), [d]), lineNet = new Map(totals.lines.map((l) => [l.id, l.gross ?? l.net]))
  const all = check?.issues.filter((i) => i.severity === 'error') ?? [], errors = d.partner.name ? all : all.filter((i) => !i.field.startsWith('partner.') || i.field === 'partner.name'), warns = check?.issues.filter((i) => i.severity === 'warning') ?? []
  const errOf = (f: string) => { const i = errors.find((x) => x.field === f); return i && (dirty || i.code !== 'required') ? issueText(i, false) : undefined }

  // Entwürfe sichern sich selbst, sobald kurz nichts getippt wurde.
  const latest = useRef(d); latest.current = d
  const dirtyRef = useRef(false); dirtyRef.current = dirty
  // Eins nach dem anderen, damit der Zähler stimmt. Auf dem Server merkt er, ob inzwischen jemand anderes gesichert hat.
  const rev = useRef(doc.rev), queue = useRef<Promise<unknown>>(Promise.resolve())
  const store = (x: DocData): Promise<void> => { const p = queue.current.then(async () => { await api.docSave(x, id, many ? rev.current : undefined); rev.current++ }); queue.current = p.catch(() => undefined); return p }
  const save = async () => {
    if (many && !dirtyRef.current) { await queue.current; return }
    const x = latest.current
    try { await store(x) } catch (e) { if (e instanceof CallError && e.code === 'draft_changed') setClash((e.detail as { by?: string | null } | undefined)?.by ?? ''); throw e }
    if (latest.current === x) { dirtyRef.current = false; setDirty(false) }
  }
  /** Fehler beim Sichern im Hintergrund. Ein Konflikt hat sein eigenes Fenster, ohne Verbindung geht es von allein weiter. */
  const quiet = (e: unknown) => { const c = e instanceof CallError ? e.code : ''; if (c === 'offline') setTimeout(() => setAgain((n) => n + 1), 5000); else if (c !== 'draft_changed') toast.fail(e) }
  /** Beim Verlassen fragt niemand mehr. Was sich nicht sichern lässt, bleibt als eigener Entwurf erhalten, ohne Verbindung wartet es. */
  const last = useRef<Promise<void>>(Promise.resolve())
  const leave = () => (last.current = last.current.catch(() => undefined).then(async () => {
    if (!dirtyRef.current) return
    const x = latest.current; dirtyRef.current = false
    for (;;) {
      try { await store(x); return } catch (e) {
        const c = e instanceof CallError ? e.code : ''
        if (c === 'offline') await new Promise((ok) => { setTimeout(ok, 5000) }); else if (c === 'draft_changed' || c === 'locked') { await api.docSave(x); toast.ok(t('ed_kept')); return } else throw e
      }
    }
  }))
  useEffect(() => { if (!dirty || clash !== null) return; const h = setTimeout(() => void save().catch(quiet), 1200); return () => clearTimeout(h) }, [d, dirty, clash, again])
  useEffect(() => { pendingSaves.add(leave); return () => { void leave().catch(toast.fail).finally(() => { pendingSaves.delete(leave) }) } }, [])
  useEffect(() => { if (!many) return; const f = (e: BeforeUnloadEvent) => { if (dirtyRef.current) { void save().catch(quiet); e.preventDefault() } }; window.addEventListener('beforeunload', f); return () => window.removeEventListener('beforeunload', f) }, [])
  // Hat jemand anderes gesichert, während hier nichts offen war, steht der neue Stand einfach da.
  const load = (x: DocDetail) => { rev.current = x.rev; dirtyRef.current = false; set(x.data); setDirty(false) }
  useEffect(() => { if (many && doc.rev > rev.current && !dirtyRef.current) load(doc) }, [doc.rev])
  /** Für den Konflikt steht schon ein Fenster offen, eine Meldung dazu wäre doppelt. */
  const act = (f: () => Promise<unknown>) => run(() => f().catch((e: unknown) => { if (!(e instanceof CallError && e.code === 'draft_changed')) throw e }))
  const finalize = () => run(async () => {
    try { await save(); await api.docFinalize(id, many ? rev.current : undefined); setConfirm(false); toast.ok(t('fin_done', { n: number ?? '' })) }
    catch (e) {
      setConfirm(false); if (!(e instanceof CallError)) throw e
      if (e.code === 'validation_failed') setFailed(e.detail as RuleMessage[]); else if (e.code === 'draft_changed') setClash((e.detail as { by?: string | null } | undefined)?.by ?? ''); else throw e
    }
  })
  /** Wer nicht festschreiben darf, legt den Entwurf vor. */
  const canFinal = may('docFinalize'), hand = (on: boolean) => act(async () => { await save(); await api.docReady(id, on); if (on) toast.ok(t('fr_sent')) })
  useEffect(() => { const f = (e: KeyboardEvent) => { if (!(e.ctrlKey || e.metaKey)) return; if (e.key.toLowerCase() === 's') { e.preventDefault(); void save().then(() => toast.ok(t('saved')), quiet) } else if (e.key === 'Enter' && !errors.length) { e.preventDefault(); if (canFinal) setConfirm(true); else if (!doc.ready) void hand(true) } }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f) })

  const pickContact = (c: Contact) => u({ partner: partyOf(c), contactId: c.id, eformat: !type.isInvoice ? 'pdf' : c.eformat ?? (c.leitwegId ? 'xrechnung-cii' : d.eformat), ...(d.date && type.isInvoice ? { dueDate: d.dueDate ?? addDays(d.date, state.prefs.paymentDays) } : {}) })
  const setLine = (i: number, p: Partial<DocLine>) => u({ lines: d.lines.map((l, k) => (k === i ? { ...l, ...p } : l)) })
  const move = (i: number, by: number) => { const l = [...d.lines], [x] = l.splice(i, 1); l.splice(i + by, 0, x); u({ lines: l }) }
  const gross = d.prices === 'gross', setPrices = (v: 'net' | 'gross') => u(v === 'gross' ? { prices: 'gross', lines: d.lines.map((l) => (l.unitPrice === '' || l.gross ? l : ((g) => ({ ...l, gross: g, unitPrice: netOf(g, l.taxCase) }))(grossOf(l.unitPrice, l.taxCase)))) } : { prices: undefined, lines: d.lines.map(({ gross: _g, ...l }) => l) })
  const period = !!(d.periodStart || d.periodEnd) || (!d.serviceDate && ['recurring_invoice', 'collective'].includes(d.kind))
  const setKind = (construction: boolean) => u({ construction: construction || undefined })
  const missingPartner = errors.some((i) => i.field.startsWith('partner.'))

  return <div className="editor">
    <div className="ed-form">
      <header className="ed-head"><h1>{t(`k_${d.kind}` as Key)}</h1><span className="muted">{number}</span><span className="muted" style={{ marginLeft: 'auto' }}>{dirty ? t('ed_unsaved') : t('saved')}</span><IconButton icon={Trash2} label={t('delete')} onClick={() => void run(async () => { dirtyRef.current = false; setDirty(false); await api.docDelete(id); go({ page: type.isInvoice ? 'docs' : 'quotes' }) })} /></header>

      {(type.needsPreceding || d.kind === 'credit_note') && <section className="ed-sec grid g2">
        <Field label={t('ed_preceding')} error={errOf('preceding') ?? errOf('preceding.0')}>{(fid) => <Text id={fid} value={d.preceding?.[0]?.number} disabled={!!d.preceding?.[0]?.id} onChange={(v) => u({ preceding: v ? [{ number: v, date: d.preceding?.[0]?.date ?? '' }] : undefined })} />}</Field>
        <Field label={t('ed_reason')} optional={d.kind === 'final'}>{(fid) => <Text id={fid} value={d.reason} onChange={(v) => u({ reason: v || undefined })} />}</Field>
      </section>}

      <section className="ed-sec">
        <h2>{t(self ? 'ed_supplier' : 'ed_customer')}</h2>
        {d.partner.name ? <div className={cx('party', missingPartner && 'bad')}><div><b>{d.partner.name}</b><p>{partyText(d.partner)}</p>{d.partner.email && <p>{d.partner.email}</p>}</div><div className="actions" style={{ alignSelf: 'flex-start' }}><Button small onClick={() => setDialog({ ...d.partner, id: d.contactId } as Contact)}>{t('edit')}</Button><Button small kind="ghost" onClick={() => u({ partner: { name: '', country: 'DE' }, contactId: undefined })}>{t('ed_change')}</Button></div></div>
          : <Combo value="" autoFocus aria-label={t('ed_find_customer')} placeholder={t('ed_find_customer')} options={(contacts ?? []).map((c) => ({ key: String(c.id), label: c.name, sub: [c.zip, c.city].filter(Boolean).join(' '), item: c }))} onPick={pickContact} onCreate={(name) => setDialog({ name })} />}
      </section>

      <section className="ed-sec grid g3">
        <Field label={t(type.isInvoice ? 'ed_date' : 'ed_doc_date')} error={errOf('date')}>{(fid) => <DateInput id={fid} value={d.date} onChange={(v) => u({ date: v, dueDate: d.dueDate && v && type.isInvoice ? addDays(v, Math.max(0, Math.round((Date.parse(d.dueDate) - Date.parse(d.date)) / 864e5) || state.prefs.paymentDays)) : d.dueDate })} />}</Field>
        {type.isInvoice && <Field label={t('ed_service')} className={period ? 'span2' : undefined} error={errOf('serviceDate') ?? errOf('periodEnd')} hint={<button type="button" className="link" onClick={() => u(period ? { periodStart: undefined, periodEnd: undefined, serviceDate: d.periodEnd ?? d.date } : { serviceDate: undefined, periodStart: `${(d.serviceDate ?? d.date).slice(0, 8)}01`, periodEnd: d.serviceDate ?? d.date })}>{t(period ? 'ed_service_day' : 'ed_service_period')}</button>}>{(fid) => <div className="grid" style={{ gridTemplateColumns: period ? '1fr 1fr' : '1fr', gap: 8 }}>{period ? <><DateInput id={fid} aria-label={t('from')} value={d.periodStart} onChange={(v) => u({ periodStart: v || undefined, serviceDate: undefined })} /><DateInput aria-label={t('to')} value={d.periodEnd} onChange={(v) => u({ periodEnd: v || undefined, serviceDate: undefined })} /></> : <DateInput id={fid} value={d.serviceDate} onChange={(v) => u({ serviceDate: v || undefined })} />}</div>}</Field>}
        {(plain || d.kind === 'order') && <Field label={t(plain ? 'ed_delivery_date' : 'ed_order_date')} optional={!plain}>{(fid) => <DateInput id={fid} value={d.serviceDate} onChange={(v) => u({ serviceDate: v || undefined })} />}</Field>}
        {d.kind === 'quote' ? <Field label={t('ed_valid')}>{(fid) => <DateInput id={fid} value={d.validUntil} onChange={(v) => u({ validUntil: v || undefined })} />}</Field>
          : type.isInvoice && !['cancellation', 'credit_note'].includes(d.kind) && <Field label={t('ed_due')} error={errOf('dueDate')}>{(fid) => <DateInput id={fid} value={d.dueDate} onChange={(v) => u({ dueDate: v || undefined })} />}</Field>}
      </section>

      <section className="ed-sec">
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><h2>{t('ed_lines')}</h2><div className="actions">{!plain && !small && !self && <Segmented label={t('ed_prices')} value={gross ? 'gross' : 'net'} onChange={setPrices} options={[{ value: 'net', label: t('ed_net') }, { value: 'gross', label: t('ed_gross') }]} />}{['final', 'partial_final'].includes(d.kind) && <Button small onClick={() => setPartials(true)} disabled={!d.partner.name}>{t('partials_t')}</Button>}</div></div>
        <div className={cx('line-labels', plain && 'np')} aria-hidden><span>{t('ed_line_name')}</span><span className="num">{t('ed_qty')}</span><span>{t('ed_unit')}</span>{!plain && <><span className="num">{t(gross ? 'ed_price_gross' : 'ed_price')}</span><span>{t('ed_taxcase')}</span></>}</div>
        <div className="lines">{d.lines.map((l, i) => <LineRow key={l.id} labor={!plain && !self && (!!d.partner.isPrivate || !!l.labor)} kind={d.kind} gross={gross} far={state.prefs.oss && !d.partner.vatId ? (d.deliverTo?.city ? d.deliverTo : d.partner).country : undefined} l={l} i={i} n={d.lines.length} net={lineNet.get(l.id) ?? '0'} products={products ?? []} bad={(f) => errors.some((x) => x.field === `lines.${i}.${f}`)} set={(p) => setLine(i, p)} move={(by) => move(i, by)} copy={() => u({ lines: [...d.lines.slice(0, i + 1), { ...l, id: Math.random().toString(36).slice(2, 10) }, ...d.lines.slice(i + 1)] })} remove={() => u({ lines: d.lines.filter((_, k) => k !== i) })} />)}</div>
        <div className="actions"><Button icon={Plus} onClick={() => u({ lines: [...d.lines, newLine(d.lines.at(-1)?.taxCase ?? (small ? 'KU' : 'S19'))] })}>{t('ed_add_line')}</Button>{open && <Button icon={Timer} busy={busy} onClick={() => void act(async () => { await save(); setTake(true) })}>{t('ed_take_time', { n: hm(open.minutes) })}</Button>}</div>
        {billable && !!check?.sheets.length && <div className="ed-sheet"><Switch checked={d.sheet !== false} onChange={(v) => u({ sheet: v ? undefined : false })} label={t(check.sheets.length > 1 ? 'ed_attach_both' : check.sheets[0] === 'time' ? 'tm_attach' : 'ms_attach')} hint={t(d.eformat.startsWith('xrechnung') ? 'ed_attach_xml' : 'ed_attach_pdf')} />{d.sheet !== false && <Button small icon={FileText} busy={busy} onClick={() => void act(async () => { await save(); setSheets(true) })}>{t('ed_attach_view')}</Button>}</div>}
        {labor && <Switch checked={d.laborNote ?? !!d.partner.isPrivate} onChange={(v) => u({ laborNote: v === !!d.partner.isPrivate ? undefined : v })} label={t('ed_labor_note')} hint={t('ed_labor_note_h', { n: fmtEur(laborCost(d)!.gross) })} />}
        {d.kind === 'credit_note' && state.prefs.modules.includes('stock') && d.lines.some((l) => products?.find((p) => p.id === l.productId)?.stock) && <Switch checked={d.restock !== false} onChange={(v) => u({ restock: v })} label={t('sa_restock')} hint={t('sa_restock_h')} />}
        {!plain && d.lines.some((l) => l.taxCase === 'E4') && <Field label={t('ed_exemption')}>{(fid) => <Text id={fid} value={d.exemptionText} placeholder="Steuerfrei nach § 4 Nr. 14 UStG" onChange={(v) => u({ exemptionText: v || undefined })} />}</Field>}
      </section>

      <div>
        {type.isInvoice && <details className="more" open><summary>{t('ed_format')}</summary><div><div className="formats" role="radiogroup" aria-label={t('ed_format')}>{FORMATS.map((f) => <button key={f} type="button" role="radio" aria-checked={d.eformat === f} className={cx('choice', d.eformat === f && 'on')} onClick={() => u({ eformat: f })}><b>{t(`f_${f}` as Key)}</b><small>{t(`fd_${f}` as Key)}</small></button>)}</div>{check && <p className="muted">{t(`ob_${check.obligation}` as Key)}</p>}</div></details>}
        <details className="more"><summary>{t('ed_template')}</summary><div><TemplateThumbs value={d.templateId} onChange={(v) => u({ templateId: v })} doc={slow} /><Segmented label={t('ed_doclang')} value={d.language} onChange={(v) => u({ language: v })} options={[{ value: 'de', label: t('dl_de') }, { value: 'de-tr', label: t('dl_de-tr') }]} /></div></details>
        {type.isInvoice && !['cancellation', 'credit_note'].includes(d.kind) && <details className="more" open={d.payment !== 'transfer' || !!d.skonto || payTo.length > 1}><summary>{t('ed_payment')}</summary><div className="grid g3">
          {payTo.length > 1 && d.payment === 'transfer' && <Field label={t('ac_pay_to')} className="span2" hint={formatIban(payOn!.iban!)}>{(fid) => <AccountSelect id={fid} state={{ ...state, accounts: payTo }} value={payOn!.id} onChange={(v) => u({ accountId: v === payTo[0]!.id ? undefined : v })} />}</Field>}
          <Field label={t('ed_payment')} hint={t('pay_hint')}>{(fid) => <Select id={fid} value={d.payment} onChange={(v) => u({ payment: v })} options={(['transfer', 'direct_debit', 'card'] as const).map((v) => ({ value: v, label: t(`pay_${v}` as Key) }))} />}</Field>
          {d.payment === 'direct_debit' && <Field label={t('ed_mandate')} error={errOf('mandateRef')}>{(fid) => <Text id={fid} value={d.mandateRef} onChange={(v) => u({ mandateRef: v || undefined })} />}</Field>}
          <Field label={`${t('ed_skonto')}, ${t('ed_skonto_days')}`} optional>{(fid) => <Num id={fid} min={0} max={0} value={d.skonto ? String(d.skonto.days) : ''} onChange={(v) => u({ skonto: v && v !== '0' ? { days: Math.round(Number(v)), percent: d.skonto?.percent ?? '2' } : undefined })} />}</Field>
          {d.skonto && <Field label={`${t('ed_skonto')}, ${t('ed_skonto_pct')}`} error={errOf('skonto')}>{(fid) => <Num id={fid} min={0} max={2} value={d.skonto!.percent} onChange={(v) => u({ skonto: { ...d.skonto!, percent: v || '0' } })} />}</Field>}
        </div></details>}
        <details className="more" open={!!d.docDiscountPct || !!d.shipping || !!d.orderRef || !!d.projectRef || !!d.deliverTo}><summary>{t('ed_more')}</summary><div className="grid g3">
          {!plain && <><Field label={t('ed_docdiscount')} optional>{(fid) => <Num id={fid} max={2} value={d.docDiscountPct} onChange={(v) => u({ docDiscountPct: v || undefined })} />}</Field>
          <Field label={t('ed_shipping')} optional>{(fid) => <Num id={fid} min={2} max={2} value={d.shipping} onChange={(v) => u({ shipping: v || undefined })} />}</Field></>}
          <Field label={t('ed_order')} optional>{(fid) => <Text id={fid} value={d.orderRef} onChange={(v) => u({ orderRef: v || undefined })} />}</Field>
          <Field label={t('ed_project')} optional>{(fid) => <Text id={fid} value={d.projectRef} onChange={(v) => u({ projectRef: v || undefined })} />}</Field>
          <Field label={t('ed_contract')} optional>{(fid) => <Text id={fid} value={d.contractRef} onChange={(v) => u({ contractRef: v || undefined })} />}</Field>
          <Field label={t('ed_buyerref')} optional>{(fid) => <Text id={fid} value={d.buyerReference} onChange={(v) => u({ buyerReference: v || undefined })} />}</Field>
          {type.constructionCode && <div className="span3"><Switch checked={!!d.construction} onChange={setKind} label={t('ed_construction')} /></div>}
          {d.partner.isPrivate && <div className="span3"><Switch checked={!!d.retentionNotice} onChange={(v) => u({ retentionNotice: v || undefined })} label={t('ed_retention')} /></div>}
          <div className="span3"><Switch checked={!!d.deliverTo} onChange={(v) => u({ deliverTo: v ? { name: d.partner.name, country: 'DE' } : undefined })} label={t('ed_deliver')} /></div>
          {d.deliverTo && <><Field label={t('name')} className="span3">{(fid) => <Text id={fid} value={d.deliverTo!.name} onChange={(v) => u({ deliverTo: { ...d.deliverTo!, name: v } })} />}</Field><Field label={t('c_street')}>{(fid) => <Text id={fid} value={d.deliverTo!.street} onChange={(v) => u({ deliverTo: { ...d.deliverTo!, street: v } })} />}</Field><Field label={t('c_zip')}>{(fid) => <Text id={fid} value={d.deliverTo!.zip} onChange={(v) => u({ deliverTo: { ...d.deliverTo!, zip: v } })} />}</Field><Field label={t('c_city')}>{(fid) => <Text id={fid} value={d.deliverTo!.city} onChange={(v) => u({ deliverTo: { ...d.deliverTo!, city: v } })} />}</Field></>}
        </div></details>
        <details className="more" open={!!d.intro || !!d.closing}><summary>{t('ed_texts')}</summary><div><Field label={t('ed_intro')} optional>{(fid) => <Area id={fid} value={d.intro} onChange={(v) => u({ intro: v || undefined })} />}</Field><Field label={t('ed_closing')} optional>{(fid) => <Area id={fid} value={d.closing} onChange={(v) => u({ closing: v || undefined })} />}</Field></div></details>
        <details className="more"><summary>{t('int_t')}</summary><div><Internal id={id} /></div></details>
      </div>
    </div>

    <div className="ed-side">
      <div className="ed-paper"><PdfView bytes={pdf} /></div>
      <div className="ed-bar">
        <ul className="issues" aria-live="polite">{check && !errors.length && !warns.length && <li className="ok"><CircleCheck size={15} />{t('ed_issue_ok')}</li>}{errors.map((i, k) => { const todo = i.code === 'required'; return <li key={`e${k}`} className={todo ? 'todo' : 'error'}>{todo ? <CircleDashed size={15} /> : <CircleAlert size={15} />}{i.field === 'partner.name' ? t('ed_need_partner') : issueText(i)}</li> })}{warns.map((i, k) => <li key={`w${k}`} className="warning"><TriangleAlert size={15} />{issueText(i)}</li>)}</ul>
        {!plain && <div className="ed-total"><span className="muted">{t('net')} {fmtEur(totals.net)}, {t('tax')} {fmtEur(totals.tax)}</span><b className="num">{fmtEur(totals.payable)}</b></div>}
        {doc.ready && !dirty && <div className="note"><ClipboardCheck size={17} aria-hidden /><span>{doc.ready.by ? t('fr_by', { n: doc.ready.by }) : t('fr_wait')} <button type="button" className="link" disabled={busy} onClick={() => void hand(false)}>{t(canFinal ? 'fr_back' : 'fr_undo')}</button></span></div>}
        <div className="actions"><Button onClick={() => void act(async () => { await save(); toast.ok(t('saved')) })}>{t('ed_save_draft')}</Button>{canFinal ? <Button kind="primary" disabled={!check || errors.length > 0} busy={busy} onClick={() => setConfirm(true)}>{t('ed_finalize')}</Button> : <Button kind="primary" icon={ClipboardCheck} disabled={!check || errors.length > 0 || (!!doc.ready && !dirty)} busy={busy} onClick={() => void hand(true)}>{t('fr_go')}</Button>}</div>
      </div>
    </div>

    {dialog && <ContactDialog initial={dialog} compact supplier={self} onClose={() => setDialog(null)} onSaved={(c) => { setDialog(null); pickContact(c) }} />}
    {partials && <PartialsDialog d={d} onClose={() => setPartials(false)} onApply={(lines, preceding) => { setPartials(false); u({ lines: [...d.lines.filter((l) => !l.deductionOf && l.name), ...lines], preceding }) }} />}
    {take && open && <BillDialog first={open.key} state={state} go={go} docId={id} onClose={() => setTake(false)} onDone={() => void api.doc(id).then(load, toast.fail)} />}
    {sheets && <SheetsDialog id={id} onClose={() => setSheets(false)} />}
    {confirm && <Modal title={t('fin_title', { k: t(`k_${d.kind}` as Key), n: number ?? '' })} onClose={() => !busy && setConfirm(false)} footer={<><Button disabled={busy} onClick={() => setConfirm(false)}>{t('cancel')}</Button><Button kind="primary" busy={busy} onClick={() => void finalize()}>{t('fin_go')}</Button></>}><p>{t(type.isInvoice ? 'fin_body' : 'fin_body_other')}</p>{busy && <p className="muted">{t('fin_busy')}</p>}</Modal>}
    {clash !== null && <Modal title={t('ed_clash_t')} onClose={() => setClash(null)} footer={<><Button busy={busy} onClick={() => void run(async () => { const n = await api.docSave(latest.current); dirtyRef.current = false; setDirty(false); go({ page: 'doc', id: n }) })}>{t('ed_clash_copy')}</Button><Button kind="primary" busy={busy} onClick={() => void run(async () => { load(await api.doc(id)); setClash(null) })}>{t('ed_clash_new')}</Button></>}><p>{clash ? t('ed_clash_by', { n: clash }) : t('ed_clash_b')}</p><p className="muted">{t('ed_clash_h')}</p></Modal>}
    {failed && <Modal wide title={t('e_validation_failed')} onClose={() => setFailed(null)}><RuleList messages={failed} /></Modal>}
  </div>
}

function LineRow({ labor, kind, gross, far, l, i, n, net, products, bad, set, move, copy, remove }: { /** Arbeitskosten sind hier wichtig */ labor: boolean; kind: DocData['kind']; gross: boolean; /** Anderes Land, dessen Steuersätze wählbar sind */ far?: string; l: DocLine; i: number; n: number; net: string; products: ProductRow[]; bad: (f: string) => boolean; set: (p: Partial<DocLine>) => void; move: (by: number) => void; copy: () => void; remove: () => void }) {
  const { t, lang } = useT(), toast = useToast(), tax = useTaxOptions(far, l.taxCase), [open, setOpen] = useState(!!(l.description || l.discountPct || l.articleNo || l.deliveryNote || l.optional || (l.labor && !l.deductionOf))), plain = kind === 'delivery'
  const known = products.some((p) => p.name === l.name), price = (v: string): Partial<DocLine> => (gross ? { gross: v || undefined, unitPrice: v ? netOf(v, l.taxCase) : '' } : { unitPrice: v })
  return <div className={cx('line', plain && 'np')}>
    <div className="line-main">
      <Combo value={l.name} aria-label={t('ed_line_name')} placeholder={t('ed_line_find')} onText={(name) => set({ name })} options={products.map((p) => ({ key: String(p.id), label: p.name, sub: [p.articleNo, p.onHand !== undefined && `${t('sk_have')}: ${qtyOf(p.onHand, p.unit, lang)}`].filter(Boolean).join(', '), find: p.gtin, right: plain ? unitLabel(p.unit, lang) : `${fmtEur(gross ? shelf(p) : p.price)} / ${unitLabel(p.unit, lang)}`, item: p }))} onPick={(p) => { set({ name: p.name, description: p.description, articleNo: p.articleNo, unit: p.unit, ...(gross ? { gross: shelf(p), unitPrice: netOf(shelf(p), p.taxCase) } : { gross: undefined, unitPrice: p.price }), taxCase: p.taxCase, labor: p.labor, productId: p.id }); if (p.description) setOpen(true) }} />
      <div data-l={t('ed_qty')}><Num aria-label={t('ed_qty')} className={bad('qty') ? 'bad' : ''} value={l.qty} max={4} onChange={(v) => set({ qty: v })} /></div>
      <div data-l={t('ed_unit')}><Select aria-label={t('ed_unit')} value={l.unit} onChange={(v) => set({ unit: v })} options={UNITS.map((x) => ({ value: x.code, label: x[lang] }))} /></div>
      {!plain && <><div data-l={t(gross ? 'ed_price_gross' : 'ed_price')}><Num aria-label={t(gross ? 'ed_price_gross' : 'ed_price')} min={2} value={gross ? l.gross ?? (l.unitPrice && grossOf(l.unitPrice, l.taxCase)) : l.unitPrice} onChange={(v) => set(price(v))} /></div>
      <div data-l={t('ed_taxcase')}><Select aria-label={t('ed_taxcase')} value={l.taxCase} onChange={(v) => set({ taxCase: v, ...(gross && l.gross ? { unitPrice: netOf(l.gross, v) } : {}) })} options={tax} /></div></>}
      <IconButton icon={Trash2} label={t('remove')} disabled={n === 1} onClick={remove} />
    </div>
    {open && <div className="grid g4"><Field label={t('ed_desc')} className="span2">{(id) => <Area id={id} rows={2} value={l.description} onChange={(v) => set({ description: v || undefined })} />}</Field><Field label={t('ed_article')}>{(id) => <Text id={id} value={l.articleNo} onChange={(v) => set({ articleNo: v || undefined })} />}</Field>{!plain && <Field label={t('ed_discount')}>{(id) => <Num id={id} max={2} value={l.discountPct} onChange={(v) => set({ discountPct: v || undefined })} />}</Field>}{labor && !l.deductionOf && <Field label={t('ed_labor')} hint={t('ed_labor_h')}>{(id) => <Num id={id} max={2} value={l.labor ?? (laborPct(l).eq(0) ? '' : laborPct(l).toFixed())} onChange={(v) => set({ labor: v || (laborPct({ ...l, labor: undefined }).eq(0) ? undefined : '0') })} />}</Field>}{DOC_TYPES[kind].isInvoice && <Field label={t('ed_delivery_note')}>{(id) => <Text id={id} value={l.deliveryNote} onChange={(v) => set({ deliveryNote: v || undefined })} />}</Field>}{kind === 'quote' && <Field label={t('ed_linekind')} className="span2" hint={l.optional && t('ed_linekind_h')}>{(id) => <Select id={id} value={l.optional ?? 'normal'} onChange={(v) => set({ optional: v === 'normal' ? undefined : v })} options={(['normal', 'optional', 'alternative'] as const).map((v) => ({ value: v, label: t(`lk_${v}`) }))} />}</Field>}</div>}
    <div className="line-foot">
      <Button small kind="ghost" icon={SlidersHorizontal} aria-expanded={open} onClick={() => setOpen(!open)}>{t('ed_details')}</Button>
      {l.name.trim() && !known && !l.deductionOf && !plain && <Button call="productSave" small kind="ghost" icon={PackagePlus} onClick={() => void api.productSave({ name: l.name, description: l.description, articleNo: l.articleNo, unit: l.unit, price: l.unitPrice || '0', gross: gross ? l.gross : undefined, taxCase: l.taxCase }).then((p) => { set({ productId: p.id }); toast.ok(t('saved')) }, toast.fail)}>{t('ed_save_product')}</Button>}
      {n > 1 && <><IconButton icon={ArrowUp} label={t('ed_up')} disabled={i === 0} onClick={() => move(-1)} /><IconButton icon={ArrowDown} label={t('ed_down')} disabled={i === n - 1} onClick={() => move(1)} /></>}
      <IconButton icon={Copy} label={t('copy')} onClick={copy} />{!plain && <span className={cx('sum', l.optional && 'muted')}>{l.optional ? `${t(`lk_${l.optional}`)}, ${fmtEur(net)}` : fmtEur(net)}</span>}
    </div>
  </div>
}

function SheetsDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const { t } = useT(), { data } = useLoad(() => api.docSheets(id), [id])
  return <Modal wide title={t('ed_attach_t')} onClose={onClose}><div className="desk">{data?.map((s, i) => <PdfView key={i} bytes={s.bytes} />)}</div></Modal>
}
function PartialsDialog({ d, onClose, onApply }: { d: DocData; onClose: () => void; onApply: (lines: DocLine[], preceding: DocData['preceding']) => void }) {
  const { t } = useT(), { busy, run } = useBusy(), { data } = useLoad(() => api.docPartials(d.contactId, d.partner.name), []), [sel, setSel] = useState<Set<number> | null>(null)
  const on = sel ?? new Set((data ?? []).filter((x) => x.payStatus === 'paid').map((x) => x.id))
  const apply = () => run(async () => {
    const docs = await Promise.all((data ?? []).filter((x) => on.has(x.id)).map((x) => api.doc(x.id)))
    onApply(deductions(docs.map((p) => ({ number: p.number!, date: p.date, data: p.data }))).map((l) => (d.prices === 'gross' ? l : { ...l, gross: undefined })), docs.map((p) => ({ id: p.id, number: p.number!, date: p.date })))
  })
  return <Modal title={t('partials_t')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={!on.size} onClick={() => void apply()}>{t('partials_apply')}</Button></>}>
    <p>{t('partials_b')}</p>{data && !data.length && <p className="muted">{t('partials_none')}</p>}
    <div className="stack">{data?.map((x) => <Switch key={x.id} checked={on.has(x.id)} onChange={(v) => { const s = new Set(on); if (v) s.add(x.id); else s.delete(x.id); setSel(s) }} label={`${x.number}, ${fmtDate(x.date)}, ${fmtEur(x.gross)}`} hint={t(`st_${x.payStatus}` as Key)} />)}</div>
  </Modal>
}
