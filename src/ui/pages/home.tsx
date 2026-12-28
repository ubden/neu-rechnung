import { BadgeEuro, CloudAlert, FilePlus2, Plus, TriangleAlert, Unplug } from 'lucide-react'
import { localToday } from '../../core/calc.ts'
import { api } from '../api.ts'
import { Badge, Button, cx, Empty, fmtDate, fmtEur, listAmount, Page, useLoad } from '../ui.tsx'
import { useMay } from '../may.ts'
import { MonthChart } from '../chart.tsx'
import { useT, type Key } from '../i18n/index.ts'
import { SHOP_NAMES } from '../../shops/order.ts'
import type { AppState } from '../../service/types.ts'
import type { Go } from '../app.tsx'
import { LaterList } from './offline.tsx'
import { periodName } from './vat.tsx'

export function Home({ state, go, onNew, onOther }: { state: AppState; go: Go; onNew: () => void; onOther: () => void }) {
  const { t, locale } = useT(), may = useMay(), { data: d } = useLoad(() => api.dashboard())
  if (!d) return null
  return <Page title={t('hello')} sub={new Intl.DateTimeFormat(locale, { dateStyle: 'full' }).format(new Date())}>
    <LaterList />
    {state.vat.due && <div className={cx('note', state.vat.due.days < 4 && 'warn')}><BadgeEuro size={18} aria-hidden /><span>{t(state.vat.due.days < 0 ? 'vt_home_late' : 'vt_home', { p: periodName(t, locale, state.vat.due.period), d: fmtDate(state.vat.due.due) })} <button type="button" className="link" onClick={() => go({ page: 'vat' })}>{t('open_do')}</button></span></div>}
    {state.guard && <div className={cx('note', state.guard.kind === 'broken' ? 'bad' : 'warn')}><TriangleAlert size={18} aria-hidden /><span>{t(`gd_${state.guard.kind}`, { d: fmtDate(localToday(new Date(state.guard.at))) })} <button type="button" className="link" onClick={() => go({ page: 'export' })}>{t('cl_n_go')}</button></span></div>}
    {state.cloud && <div className="note warn"><CloudAlert size={18} aria-hidden /><span>{state.cloud.kind === 'late' ? t('cl_n_late', { n: state.cloud.days }) : t('cl_n_rescue')} <button type="button" className="link" onClick={() => go({ page: 'settings', tab: 'backup' })}>{t('cl_n_go')}</button></span></div>}
    {state.bankFault && <div className="note warn"><Unplug size={18} aria-hidden /><span>{t('ko_home', { n: state.bankFault })} <button type="button" className="link" onClick={() => go({ page: 'bank' })}>{t('ko_home_go')}</button></span></div>}
    {!state.shopFault && state.shopHold && <div className="note warn"><Unplug size={18} aria-hidden /><span>{t('os_home_hold', { n: SHOP_NAMES[state.shopHold] })} <button type="button" className="link" onClick={() => go({ page: 'shops' })}>{t('os_home_go')}</button></span></div>}
    {state.shopFault && <div className="note warn"><Unplug size={18} aria-hidden /><span>{t('os_home', { n: SHOP_NAMES[state.shopFault] })} <button type="button" className="link" onClick={() => go({ page: 'shops' })}>{t('os_home_go')}</button></span></div>}
    <div className="stats">
      <button type="button" className="stat" onClick={() => go({ page: 'open' })}><span>{t('dash_open')}</span><b>{fmtEur(d.open)}</b><span>{d.openCount === 1 ? t('dash_invoice') : t('dash_invoices', { n: d.openCount })}</span></button>
      <button type="button" className={`stat${d.overdueCount ? ' bad' : ''}`} onClick={() => go({ page: 'open' })}><span>{t('dash_overdue')}</span><b>{fmtEur(d.overdue)}</b><span>{d.overdueCount === 1 ? t('dash_invoice') : t('dash_invoices', { n: d.overdueCount })}</span></button>
      {may('incoming') && <button type="button" className="stat" onClick={() => go({ page: 'inbox' })}><span>{t('dash_inbox')}</span><b>{state.incomingNew}</b></button>}
      <button type="button" className="stat" onClick={() => go({ page: 'docs' })}><span>{t('dash_drafts')}</span><b>{d.drafts}</b></button>
    </div>
    {!d.recent.length ? <Empty icon={FilePlus2} title={t('dash_empty_t')} body={t('dash_empty_b')}><Button call="docSave" kind="primary" icon={Plus} onClick={onNew}>{t('new_invoice')}</Button><Button call="docSave" onClick={onOther}>{t('other_doc')}</Button></Empty>
      : <div className="two"><MonthChart height={400} title={t('dash_revenue')} months={d.months.map((m) => m.month)} series={[{ label: t('net'), values: d.months.map((m) => m.net) }]} />
        <section className="card"><header><h2>{t('dash_recent')}</h2><button type="button" className="link" onClick={() => go({ page: 'docs' })}>{t('show_all')}</button></header>
          <div className="list">{d.recent.map((r) => <button key={r.id} type="button" onClick={() => go({ page: 'doc', id: r.id })}><b>{r.partner || t(`k_${r.kind}` as Key)}</b><span className="num">{listAmount(r)}</span><small>{r.number ?? t(`k_${r.kind}` as Key)}, {fmtDate(r.date)}</small>{r.ready ? <span className="badge warn">{t('fr_badge')}</span> : <Badge status={r.payStatus} />}</button>)}</div></section></div>}
  </Page>
}
