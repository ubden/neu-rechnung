import { useState } from 'react'
import { FileText, MailCheck, Plus } from 'lucide-react'
import type { DocKind } from '../../core/types.ts'
import type { AppState } from '../../service/types.ts'
import { DOC_TYPES } from '../../core/doctypes.ts'
import { api } from '../api.ts'
import { Badge, Button, Empty, fmtDate, listAmount, Page, Segmented, Text, useLoad } from '../ui.tsx'
import { useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'

type F = 'all' | 'draft' | 'open' | 'overdue' | 'paid'
export function DocList({ go, mode, onNew }: { state: AppState; go: Go; mode: 'invoices' | 'quotes'; onNew: () => void }) {
  const { t } = useT(), [q, setQ] = useState(''), [f, setF] = useState<F>('all'), quotes = mode === 'quotes'
  const kinds = (Object.keys(DOC_TYPES) as DocKind[]).filter((k) => (k === 'quote' || k === 'proforma') === quotes)
  const { data } = useLoad(() => api.docs({ kinds, q }), [q, mode])
  const list = (data ?? []).filter((d) => f === 'all' || (f === 'open' ? ['open', 'partial', 'overdue'].includes(d.payStatus) : d.payStatus === f))
  const fresh = data && !data.length && !q
  return <Page title={t(quotes ? 'nav_quotes' : 'nav_docs')} actions={<Button kind="primary" icon={Plus} onClick={onNew}>{t(quotes ? 'new_quote' : 'new_invoice')}</Button>}>
    {fresh ? <Empty icon={FileText} title={t(quotes ? 'quotes_empty_t' : 'docs_empty_t')} body={t(quotes ? 'quotes_empty_b' : 'docs_empty_b')} /> : <>
      <div className="toolbar"><Text className="search" type="search" placeholder={t('search')} aria-label={t('search')} value={q} onChange={setQ} />{!quotes && <Segmented<F> label={t('status')} value={f} onChange={setF} options={[{ value: 'all', label: t('filter_all') }, { value: 'draft', label: t('st_draft') }, { value: 'open', label: t('st_open') }, { value: 'overdue', label: t('st_overdue') }, { value: 'paid', label: t('st_paid') }]} />}</div>
      {data && <div className="table-wrap"><table className="table"><thead><tr><th>{t('number')}</th><th>{t('partner')}</th><th>{t('date')}</th>{!quotes && <th>{t('due')}</th>}<th className="num">{t('gross')}</th><th>{t('status')}</th><th /></tr></thead>
        <tbody>{list.map((d) => <tr key={d.id} className="go" tabIndex={0} onClick={() => go({ page: 'doc', id: d.id })} onKeyDown={(e) => { if (e.key === 'Enter') go({ page: 'doc', id: d.id }) }}>
          <td><b>{d.number ?? '–'}</b>{d.kind !== 'invoice' && d.kind !== 'quote' && <small>{t(`k_${d.kind}` as Key)}</small>}</td><td>{d.partner || <span className="muted">–</span>}</td><td className="tight">{fmtDate(d.date)}</td>{!quotes && <td className="tight">{fmtDate(d.dueDate ?? '')}</td>}<td className="num tight">{listAmount(d)}</td><td className="tight"><Badge status={d.payStatus} /></td><td className="tight muted">{d.sentAt && <MailCheck size={16} aria-label={t('sent')} />}</td></tr>)}
          {!list.length && <tr><td colSpan={7} className="muted">{t('no_match')}</td></tr>}</tbody></table></div>}</>}
  </Page>
}
