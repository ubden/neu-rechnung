import { useState } from 'react'
import { FileText, MailCheck, Plus } from 'lucide-react'
import type { DocKind } from '../../core/types.ts'
import type { AppState } from '../../service/types.ts'
import { DOC_TYPES } from '../../core/doctypes.ts'
import { kindOn } from '../../core/modules.ts'
import { api } from '../api.ts'
import { Badge, Button, Empty, fmtDate, listAmount, Page, Segmented, Text, useLoad } from '../ui.tsx'
import { useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'

type F = 'all' | 'draft' | 'open' | 'overdue' | 'paid'
const OFFERS = ['quote', 'order', 'delivery', 'proforma'] as const, KIND_LABEL = { all: 'filter_all', quote: 'nav_quotes', order: 'nav_orders', delivery: 'ns_delivery', proforma: 'ns_proforma' } as const satisfies Record<string, Key>
export function DocList({ state, go, mode, onNew }: { state: AppState; go: Go; mode: 'invoices' | 'quotes'; onNew: (k: DocKind) => void }) {
  const { t } = useT(), [q, setQ] = useState(''), [f, setF] = useState<F>('all'), [kind, setKind] = useState<'all' | (typeof OFFERS)[number]>('all'), quotes = mode === 'quotes'
  const kinds = (Object.keys(DOC_TYPES) as DocKind[]).filter((k) => DOC_TYPES[k].isInvoice !== quotes)
  const { data } = useLoad(() => api.docs({ kinds, q }), [q, mode])
  const tabs = OFFERS.filter((k) => kindOn(k, state.prefs.modules) || data?.some((d) => d.kind === k)), fresh1 = kind !== 'all' ? kind : tabs[0] ?? 'quote', make = quotes ? fresh1 : 'invoice'
  const list = (data ?? []).filter((d) => kind === 'all' || d.kind === kind).filter((d) => f === 'all' || (f === 'open' ? ['open', 'partial', 'overdue'].includes(d.payStatus) : d.payStatus === f))
  const fresh = data && !data.length && !q
  return <Page title={t(!quotes ? 'nav_docs' : !kindOn('quote', state.prefs.modules) ? 'nav_orders' : kindOn('order', state.prefs.modules) ? 'offers_t' : 'nav_quotes')} actions={<Button call="docSave" kind="primary" icon={Plus} onClick={() => onNew(make)}>{t(`new_${make}` as Key)}</Button>}>
    {fresh ? <Empty icon={FileText} title={t(!quotes ? 'docs_empty_t' : make === 'quote' ? 'quotes_empty_t' : 'orders_empty_t')} body={t(!quotes ? 'docs_empty_b' : make === 'quote' ? 'quotes_empty_b' : 'orders_empty_b')} /> : <>
      <div className="toolbar"><Text className="search" type="search" placeholder={t('search')} aria-label={t('search')} value={q} onChange={setQ} />{quotes && tabs.length > 1 && <Segmented label={t('doc')} value={kind} onChange={setKind} options={(['all', ...tabs] as const).map((v) => ({ value: v, label: t(KIND_LABEL[v]) }))} />}{!quotes && <Segmented<F> label={t('status')} value={f} onChange={setF} options={[{ value: 'all', label: t('filter_all') }, { value: 'draft', label: t('st_draft') }, { value: 'open', label: t('st_open') }, { value: 'overdue', label: t('st_overdue') }, { value: 'paid', label: t('st_paid') }]} />}</div>
      {data && <div className="table-wrap"><table className="table docs"><thead><tr><th>{t('number')}</th><th>{t('partner')}</th><th>{t('date')}</th>{!quotes && <th>{t('due')}</th>}<th className="num">{t('gross')}</th><th>{t('status')}</th><th /></tr></thead>
        <tbody>{list.map((d) => <tr key={d.id} className="go" tabIndex={0} onClick={() => go({ page: 'doc', id: d.id })} onKeyDown={(e) => { if (e.key === 'Enter') go({ page: 'doc', id: d.id }) }}>
          <td className="c-no"><b className="keep">{d.number ?? '–'}</b>{d.kind !== 'invoice' && d.kind !== 'quote' && <small>{t(`k_${d.kind}` as Key)}</small>}</td><td className="c-who">{d.partner || <span className="muted">–</span>}</td><td className="tight c-date">{fmtDate(d.date)}</td>{!quotes && <td className="tight c-due">{fmtDate(d.dueDate ?? '')}</td>}<td className="num tight c-sum">{listAmount(d)}</td><td className="tight c-state">{d.ready ? <span className="badge warn">{t('fr_badge')}</span> : <Badge status={d.payStatus} />}</td><td className="tight muted c-due">{d.sentAt && <MailCheck size={16} aria-label={t('sent')} />}</td></tr>)}
          {!list.length && <tr><td colSpan={7} className="muted">{t('no_match')}</td></tr>}</tbody></table></div>}</>}
  </Page>
}
