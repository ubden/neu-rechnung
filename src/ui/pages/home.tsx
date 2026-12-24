import { useState } from 'react'
import { CloudAlert, FilePlus2, Plus } from 'lucide-react'
import { api } from '../api.ts'
import { Badge, Button, Empty, fmtDate, fmtEur, fmtNum, listAmount, Page, useLoad } from '../ui.tsx'
import { useT, type Key } from '../i18n/index.ts'
import type { AppState } from '../../service/types.ts'
import type { Go } from '../app.tsx'

function RevenueChart({ months }: { months: { month: string; net: string }[] }) {
  const { t, locale } = useT(), [hover, setHover] = useState<number | null>(null), [table, setTable] = useState(false)
  const v = months.map((m) => Number(m.net)), top = Math.max(...v, 0), low = Math.min(...v, 0), W = 620, H = 330, B = 22, T = 18
  const step = (() => { const r = Math.max(top - low, 1) / 3, p = 10 ** Math.floor(Math.log10(r)); return [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= r)! })()
  const hi = Math.max(step, Math.ceil(top / step) * step), lo = Math.floor(low / step) * step, y = (n: number) => T + ((hi - n) / (hi - lo)) * (H - T - B), L = 52, cw = (W - L) / 12, bw = 22
  const label = (m: string, long = false) => new Intl.DateTimeFormat(locale, { month: long ? 'long' : 'short', ...(long ? { year: 'numeric' } : {}) }).format(new Date(`${m}-15T12:00:00Z`))
  const bar = (n: number, x: number) => { const a = y(0), b = y(n), r = Math.min(4, Math.abs(a - b)); return n >= 0 ? `M${x} ${a}V${b + r}Q${x} ${b} ${x + r} ${b}H${x + bw - r}Q${x + bw} ${b} ${x + bw} ${b + r}V${a}Z` : `M${x} ${a}V${b - r}Q${x} ${b} ${x + r} ${b}H${x + bw - r}Q${x + bw} ${b} ${x + bw} ${b - r}V${a}Z` }
  const ticks: number[] = []; for (let n = lo; n <= hi + step / 1e6; n += step) ticks.push(n)
  return <section className="card"><header><h2>{t('dash_revenue')}</h2><button className="link" type="button" onClick={() => setTable(!table)}>{t(table ? 'dash_chart' : 'dash_table')}</button></header>
    {table ? <table className="table"><thead><tr><th>{t('month')}</th><th className="num">{t('net')}</th></tr></thead><tbody>{months.map((m) => <tr key={m.month}><td>{label(m.month, true)}</td><td className="num">{fmtEur(m.net)}</td></tr>)}</tbody></table>
      : <div className="chart"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('dash_revenue')}>
        {ticks.map((n) => <g key={n}><line className={n === 0 ? 'axis' : 'gridline'} x1={L} x2={W} y1={y(n)} y2={y(n)} /><text x={L - 8} y={y(n) + 4} textAnchor="end">{fmtNum(String(Math.round(n)), 0)}</text></g>)}
        {months.map((m, i) => { const x = L + i * cw; return <g key={m.month} className="col" tabIndex={0} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} aria-label={`${label(m.month, true)}: ${fmtEur(m.net)}`}><rect x={x} y={0} width={cw} height={H} fill="transparent" />{v[i] !== 0 && <path className="bar" d={bar(v[i], x + (cw - bw) / 2)} />}<text x={x + cw / 2} y={H - 5} textAnchor="middle">{label(m.month)}</text></g> })}
      </svg>{hover !== null && <div className="tip" style={{ left: `${((L + (hover + .5) * cw) / W) * 100}%`, top: `${(Math.min(y(v[hover]), y(0)) / H) * 100 - 3}%` }}>{label(months[hover].month, true)}<b>{fmtEur(months[hover].net)}</b></div>}</div>}
  </section>
}
export function Home({ state, go, onNew, onOther }: { state: AppState; go: Go; onNew: () => void; onOther: () => void }) {
  const { t, locale } = useT(), { data: d } = useLoad(() => api.dashboard())
  if (!d) return null
  return <Page title={t('hello')} sub={new Intl.DateTimeFormat(locale, { dateStyle: 'full' }).format(new Date())}>
    {state.cloud && <div className="note warn"><CloudAlert size={18} aria-hidden /><span>{state.cloud.kind === 'late' ? t('cl_n_late', { n: state.cloud.days }) : t('cl_n_rescue')} <button type="button" className="link" onClick={() => go({ page: 'settings', tab: 'backup' })}>{t('cl_n_go')}</button></span></div>}
    <div className="stats">
      <button type="button" className="stat" onClick={() => go({ page: 'open' })}><span>{t('dash_open')}</span><b>{fmtEur(d.open)}</b><span>{t('dash_invoices', { n: d.openCount })}</span></button>
      <button type="button" className={`stat${d.overdueCount ? ' bad' : ''}`} onClick={() => go({ page: 'open' })}><span>{t('dash_overdue')}</span><b>{fmtEur(d.overdue)}</b><span>{t('dash_invoices', { n: d.overdueCount })}</span></button>
      <button type="button" className="stat" onClick={() => go({ page: 'inbox' })}><span>{t('dash_inbox')}</span><b>{state.incomingNew}</b></button>
      <button type="button" className="stat" onClick={() => go({ page: 'docs' })}><span>{t('dash_drafts')}</span><b>{d.drafts}</b></button>
    </div>
    {!d.recent.length ? <Empty icon={FilePlus2} title={t('dash_empty_t')} body={t('dash_empty_b')}><Button kind="primary" icon={Plus} onClick={onNew}>{t('new_invoice')}</Button><Button onClick={onOther}>{t('other_doc')}</Button></Empty>
      : <div className="two"><RevenueChart months={d.months} />
        <section className="card"><header><h2>{t('dash_recent')}</h2><button type="button" className="link" onClick={() => go({ page: 'docs' })}>{t('show_all')}</button></header>
          <div className="list">{d.recent.map((r) => <button key={r.id} type="button" onClick={() => go({ page: 'doc', id: r.id })}><b>{r.partner || t(`k_${r.kind}` as Key)}</b><span className="num">{listAmount(r)}</span><small>{r.number ?? t(`k_${r.kind}` as Key)}, {fmtDate(r.date)}</small><Badge status={r.payStatus} /></button>)}</div></section></div>}
  </Page>
}
