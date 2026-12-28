import { useState } from 'react'
import { ArrowLeft, CircleAlert, CircleCheck, CircleX, FileDown, Inbox, MailSearch, PackagePlus, Paperclip, Receipt, TriangleAlert } from 'lucide-react'
import type { ParsedInvoice } from '../../core/types.ts'
import type { AppState, IncomingSummary } from '../../service/types.ts'
import type { ImportResult } from '../../service/incoming.ts'
import { unitLabel } from '../../core/units.ts'
import { formatIban } from '../../core/ids.ts'
import { api } from '../api.ts'
import { Badge, Button, Drop, Empty, fmtDate, fmtEur, fmtNum, Page, Segmented, useBusy, useLoad, useToast } from '../ui.tsx'
import { useMay } from '../may.ts'
import { PdfView } from '../pdf.tsx'
import { partyText } from '../sample.ts'
import { isKey, useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'
import { EntryDialog } from './entry.tsx'
import { Report } from './report.tsx'
import { ArriveDialog } from './stock.tsx'

export function useImportToast() {
  const { t } = useT(), toast = useToast()
  return (r: ImportResult[]) => {
    const n = (s: ImportResult['status']) => r.filter((x) => x.status === s).length, ok = n('imported'), dup = n('duplicate'), bad = r.filter((x) => x.status === 'error' || x.status === 'skipped')
    if (ok || dup) toast.ok([ok && t('imp_done', { n: ok }), dup && t('imp_dup', { n: dup })].filter(Boolean).join(', '))
    for (const b of bad.slice(0, 2)) { const k = `e_${b.error}`; toast.fail(`${b.name}: ${isKey(k) ? t(k) : b.error ?? t('imp_err', { n: 1 })}`) }
  }
}
const VIcon = ({ v }: { v: IncomingSummary['verdict'] }) => { const { t } = useT(), l = t(`v_${v}` as Key); return v === 'valid' || v === 'warnings' ? <CircleCheck size={17} color="var(--good)" aria-label={l} /> : v === 'content' || v === 'rules' ? <TriangleAlert size={17} color="var(--warn)" aria-label={l} /> : v === 'format' ? <CircleX size={17} color="var(--bad)" aria-label={l} /> : <CircleAlert size={17} color="var(--muted)" aria-label={l} /> }

export function InboxPage({ go, id, state }: { state: AppState; go: Go; id?: number }) {
  const { t } = useT(), may = useMay(), toast = useToast(), show = useImportToast(), { busy, run } = useBusy(), { data } = useLoad(() => api.incoming()), { data: mail } = useLoad(() => (may('mail') ? api.mail() : Promise.resolve(undefined)))
  if (id !== undefined) return <IncomingDetail id={id} state={state} go={go} />
  const add = (f: { name: string; bytes: Uint8Array }[]) => void run(async () => { const r = await api.incomingImport(f); show(r); if (r.length === 1 && r[0].id) go({ page: 'inbox', id: r[0].id }) })
  const connected = mail?.imap.enabled
  return <Page title={t('nav_inbox')} actions={connected ? <Button call="mailFetch" icon={MailSearch} busy={busy} onClick={() => void run(async () => { const r = await api.mailFetch(); if (r.results.length) show(r.results); else toast.ok(t('imp_nothing')) })}>{t('inbox_fetch')}</Button> : <Button call="mailSave" icon={MailSearch} onClick={() => go({ page: 'settings', tab: 'mail' })}>{t('inbox_connect')}</Button>}>
    <Drop call="incomingImport" onFiles={add} compact={!!data?.length} />
    {data && !data.length ? <Empty call="incomingImport" icon={Inbox} title={t('inbox_empty_t')} body={t('inbox_empty_b')} /> : data && <div className="table-wrap"><table className="table"><thead><tr><th /><th>{t('supplier')}</th><th>{t('number')}</th><th>{t('date')}</th><th>{t('due')}</th><th className="num">{t('gross')}</th><th>{t('status')}</th></tr></thead>
      <tbody>{data.map((i) => <tr key={i.id} className="go" tabIndex={0} onClick={() => go({ page: 'inbox', id: i.id })} onKeyDown={(e) => { if (e.key === 'Enter') go({ page: 'inbox', id: i.id }) }}><td className="tight"><VIcon v={i.verdict} /></td><td><b>{i.supplier ?? i.name}</b><small>{t(`src_${i.source}` as Key)}{i.sender && `, ${i.sender}`}</small></td><td className={(i.number?.length ?? 0) < 18 ? 'tight' : undefined}>{i.number}</td><td className="tight">{fmtDate(i.date ?? '')}</td><td className="tight">{fmtDate(i.due_date ?? '')}</td><td className="num tight">{i.gross && (i.currency === 'EUR' ? fmtEur(i.gross) : `${fmtNum(i.gross)} ${i.currency}`)}</td><td className="tight"><Badge prefix="in" status={i.status} /></td></tr>)}</tbody></table></div>}
  </Page>
}
function IncomingDetail({ id, go, state }: { id: number; go: Go; state: AppState }) {
  const { t } = useT(), toast = useToast(), { run } = useBusy(), { data: d } = useLoad(() => api.incomingGet(id), [id]), [view, setView] = useState<'doc' | 'pdf' | 'report'>(), [book, setBook] = useState(false), [arrive, setArrive] = useState(false)
  const { data: file } = useLoad(() => (d?.isPdf ? api.incomingBytes(id) : Promise.resolve(undefined)), [id, d?.isPdf])
  if (!d) return null
  const v = view ?? (d.isPdf ? 'pdf' : d.parsed ? 'doc' : 'report'), bad = !['valid', 'warnings'].includes(d.verdict), status = (s: 'new' | 'checked' | 'rejected' | 'ignored') => void run(() => api.incomingStatus(id, s))
  return <div className="detail">
    <div className="paper"><div style={{ maxWidth: 780, margin: '0 auto 16px', display: 'flex' }}><Segmented label={t('ed_preview')} value={v} onChange={setView} options={[...(d.parsed ? [{ value: 'doc' as const, label: t('in_view_doc') }] : []), ...(d.isPdf ? [{ value: 'pdf' as const, label: t('in_view_pdf') }] : []), { value: 'report', label: t('in_view_report') }]} /></div>
      {v === 'pdf' ? <PdfView bytes={file?.bytes} /> : v === 'doc' && d.parsed ? <InvoiceView p={d.parsed} /> : <div className="card" style={{ maxWidth: 780, margin: '0 auto' }}><Report r={d.report} /></div>}</div>
    <aside>
      <section><button type="button" className="link" onClick={() => go({ page: 'inbox' })} style={{ display: 'flex', gap: 6, alignItems: 'center' }}><ArrowLeft size={15} />{t('nav_inbox')}</button><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}><h1>{d.supplier ?? d.name}</h1><Badge prefix="in" status={d.status} /></div>{d.number && <p className="muted">{d.number}, {fmtDate(d.date ?? '')}</p>}{d.gross && <p className="big">{d.currency === 'EUR' ? fmtEur(d.gross) : `${fmtNum(d.gross)} ${d.currency}`}</p>}{d.due_date && <p className="muted">{t('due')}: {fmtDate(d.due_date)}</p>}</section>
      <button type="button" className={`note ${bad ? (d.verdict === 'content' || d.verdict === 'rules' ? 'warn' : 'bad') : 'good'}`} style={{ border: 0, cursor: 'pointer', textAlign: 'left' }} onClick={() => setView('report')}><VIcon v={d.verdict} /><span><b>{t(`v_${d.verdict}` as Key)}</b><br />{t(`vd_${d.verdict}` as Key)}</span></button>
      {d.duplicate_of && <div className="note warn"><TriangleAlert size={17} aria-hidden /><span>{t('in_dup')} <button type="button" className="link" style={{ color: 'inherit' }} onClick={() => go({ page: 'inbox', id: d.duplicate_of! })}>{t('open')}</button></span></div>}
      <section className="stack">{d.status === 'new' ? <><Button call="incomingStatus" kind="primary" icon={CircleCheck} onClick={() => status('checked')}>{t('in_mark_checked')}</Button><Button call="incomingStatus" icon={CircleX} onClick={() => status('rejected')}>{t('in_reject')}</Button><Button call="incomingStatus" kind="ghost" onClick={() => status('ignored')}>{t('in_ignore')}</Button></> : <Button call="incomingStatus" onClick={() => status('new')}>{t('in_reset')}</Button>}{(d.entryId !== null || (state.prefs.modules.includes('expenses') && d.status !== 'rejected' && (d.isPdf || d.parsed))) && <Button call={d.entryId === null ? 'entrySave' : 'entry'} icon={Receipt} onClick={() => setBook(true)}>{t(d.entryId === null ? 'xp_book' : 'xp_booked_as')}</Button>}{state.prefs.modules.includes('stock') && d.parsed && !['rejected', 'ignored'].includes(d.status) && <Button call="stockArrive" icon={PackagePlus} onClick={() => setArrive(true)}>{t('sk_arrive')}</Button>}<Button icon={FileDown} onClick={() => void run(async () => { const p = await api.incomingSave(id); if (p) toast.ok(t('file_saved', { p })) })}>{t('in_save_original')}</Button></section>
      {bad && <p className="muted">{t('in_reject_hint')}</p>}
    </aside>
    {arrive && <ArriveDialog incomingId={d.id} state={state} go={go} onClose={() => setArrive(false)} />}
    {book && <EntryDialog src={d.entryId === null ? { incomingId: d.id } : { id: d.entryId }} onClose={() => setBook(false)} />}
  </div>
}
/** Lesbare Ansicht der strukturierten Daten. Sie sind bei einer E-Rechnung maßgeblich. */
export function InvoiceView({ p }: { p: ParsedInvoice }) {
  const { t, lang } = useT(), money = (v: string) => (p.currency === 'EUR' ? fmtEur(v) : `${fmtNum(v)} ${p.currency}`)
  const save = (a: ParsedInvoice['attachments'][number]) => { const u = URL.createObjectURL(new Blob([Uint8Array.from(atob(a.base64), (c) => c.charCodeAt(0))], { type: 'application/octet-stream' })), l = document.createElement('a'); l.href = u; l.download = a.name.replace(/[\\/:*?"<>|]/g, '_'); l.click(); setTimeout(() => URL.revokeObjectURL(u), 1000) }
  const box = (x: ParsedInvoice['seller']) => <div><b>{x.name}</b><p>{partyText(x)}</p>{x.vatId && <p className="muted">{t('c_vat')} {x.vatId}</p>}{x.taxNumber && <p className="muted">{t('c_taxno')} {x.taxNumber}</p>}{x.email && <p className="muted">{x.email}</p>}</div>
  return <article className="inv">
    <div className="heads"><div><span className="muted">{t('seller')}</span>{box(p.seller)}</div><div><span className="muted">{t('buyer')}</span>{box(p.buyer)}</div></div>
    <div><h1>{p.number}</h1><dl className="dl" style={{ marginTop: 10 }}><dt>{t('ed_date')}</dt><dd>{fmtDate(p.date)}</dd>{(p.serviceDate || p.periodStart) && <><dt>{t('ed_service')}</dt><dd>{p.serviceDate ? fmtDate(p.serviceDate) : `${fmtDate(p.periodStart)} – ${fmtDate(p.periodEnd)}`}</dd></>}{p.dueDate && <><dt>{t('ed_due')}</dt><dd>{fmtDate(p.dueDate)}</dd></>}{p.buyerReference && <><dt>{t('ed_buyerref')}</dt><dd>{p.buyerReference}</dd></>}{p.orderRef && <><dt>{t('ed_order')}</dt><dd>{p.orderRef}</dd></>}{!!p.preceding.length && <><dt>{t('ed_preceding')}</dt><dd>{p.preceding.map((r) => r.number).join(', ')}</dd></>}</dl></div>
    <table className="table"><thead><tr><th>{t('ed_line_name')}</th><th className="num">{t('ed_qty')}</th><th className="num">{t('ed_price')}</th><th className="num">{t('tax')}</th><th className="num">{t('net')}</th></tr></thead><tbody>{p.lines.map((l) => <tr key={l.id}><td><b>{l.name}</b>{l.description && <small>{l.description}</small>}</td><td className="num tight">{fmtNum(l.qty, 0, 4)} {unitLabel(l.unit, lang)}</td><td className="num tight">{fmtNum(l.price, 2, 6)}</td><td className="num tight">{l.rate ? `${fmtNum(l.rate, 0, 2)} %` : l.category}</td><td className="num tight">{fmtNum(l.net)}</td></tr>)}</tbody></table>
    <div className="sum"><div className="rows">{p.charges.map((c, i) => <div key={i}><span>{c.reason ?? t(c.isCharge ? 'ed_shipping' : 'ed_docdiscount')}</span><span className="num">{c.isCharge ? '' : '−'}{money(c.amount)}</span></div>)}<div><span>{t('net')}</span><span className="num">{money(p.net)}</span></div>{p.groups.map((g, i) => <div key={i}><span>{t('tax')} {g.rate ? `${fmtNum(g.rate, 0, 2)} %` : g.category}</span><span className="num">{money(g.tax)}</span></div>)}<div className="tot"><span>{t('total')}</span><span className="num">{money(p.gross)}</span></div>{Number(p.prepaid) !== 0 && <div><span>{t('prepaid')}</span><span className="num">{money(p.prepaid)}</span></div>}{Number(p.payable) !== Number(p.gross) && <div><b>{t('to_pay')}</b><b className="num">{money(p.payable)}</b></div>}</div></div>
    {p.groups.some((g) => g.reason) && <p>{p.groups.map((g) => g.reason).filter(Boolean).join('\n')}</p>}
    {(p.iban || p.paymentTerms) && <div>{p.iban && <p>IBAN {formatIban(p.iban)}{p.bic && `, BIC ${p.bic}`}</p>}{p.paymentTerms && <p>{p.paymentTerms}</p>}</div>}
    {!!p.notes.length && <p className="muted">{p.notes.join('\n')}</p>}
    {!!p.attachments.length && <div className="rows"><b>{t('attachments')}</b>{p.attachments.map((a) => <div key={a.name}><button type="button" className="link" onClick={() => save(a)}><Paperclip size={14} /> {a.name}</button><span className="muted">{Math.ceil(a.size / 1024)} KB</span></div>)}</div>}
  </article>
}
