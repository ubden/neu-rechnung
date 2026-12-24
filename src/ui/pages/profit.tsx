import { useState } from 'react'
import { ChartColumn, FileDown, Sheet, TriangleAlert } from 'lucide-react'
import type { ProfitItem, ProfitRow } from '../../service/types.ts'
import { dec, localToday, m2 } from '../../core/calc.ts'
import { api } from '../api.ts'
import { Button, Empty, fmtDate, fmtEur, Page, Select, useBusy, useLoad, useToast } from '../ui.tsx'
import { MonthChart } from '../chart.tsx'
import { useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'
import { EntryDialog } from './entry.tsx'

/** Was eingenommen und ausgegeben wurde, Zeile für Zeile wie im amtlichen Vordruck. */
export function ProfitPage({ go }: { go: Go }) {
  const { t, lang } = useT(), toast = useToast(), { busy, run } = useBusy(), [year, setYear] = useState(Number(localToday().slice(0, 4))), { data: p } = useLoad(() => api.profit(year), [year]), [entry, setEntry] = useState<number | null>(null)
  if (!p) return null
  const save = (as: 'pdf' | 'csv') => void run(async () => { const x = await api.profitExport(year, as); if (x) toast.ok(t('file_saved', { p: x })) }), loss = p.profit.startsWith('-'), none = !p.income.length && !p.expense.length && !p.notDeductible.length, h = p.hints
  const show = (i: ProfitItem) => (i.docId ? go({ page: 'doc', id: i.docId }) : i.entryId && setEntry(i.entryId))
  const table = (title: Key, rows: ProfitRow[], total?: string) => !!rows.length && <section className="card eur"><header><h2>{t(title)}</h2>{total !== undefined && <b className="num">{fmtEur(total)}</b>}</header><div>{rows.map((r) => <details key={`${r.row}${r.label.de}`}><summary><span className="no">{r.row !== null && r.row}</span><span>{r.label[lang]}</span><span className="num">{fmtEur(r.amount)}</span></summary><table className="table small"><tbody>{r.items.map((i, k) => <tr key={k} className="go" tabIndex={0} onClick={() => show(i)} onKeyDown={(e) => { if (e.key === 'Enter') show(i) }}><td className="tight">{fmtDate(i.date)}</td><td>{i.party}{i.number && <small>{i.number}</small>}</td><td className="num tight">{fmtEur(i.amount)}</td></tr>)}</tbody></table></details>)}</div></section>
  const warn = [
    h.bankOpen > 0 && <>{t('pf_h_bank', { n: h.bankOpen })} <button type="button" className="link" onClick={() => go({ page: 'bank' })}>{t('open_do')}</button></>,
    h.waiting > 0 && <>{t('xp_waiting', { n: h.waiting })} <button type="button" className="link" onClick={() => void run(async () => toast.ok(t('xp_booked', { n: await api.entryBook() })))}>{t('take')}</button></>,
    h.noFile.length > 0 && <>{t('pf_h_nofile', { n: h.noFile.length, d: fmtEur(m2(h.noFile.reduce((s, x) => s.plus(x.amount), dec(0)))) })} <button type="button" className="link" onClick={() => go({ page: 'expenses', tab: 'nofile' })}>{t('open_do')}</button></>,
    h.corporate && t('pf_h_corp'), h.margin && t('pf_h_margin'), h.homeoffice && t('pf_h_home'), !p.exactForm && t('pf_h_form', { y: year, f: p.form }),
  ].filter(Boolean)
  return <Page title={t('pf_t')} sub={t('pf_sub', { y: year, f: p.form })} actions={<><Select className="auto" aria-label={t('xp_year')} value={String(year)} onChange={(v) => setYear(Number(v))} options={[...new Set([year, ...p.years])].sort((a, b) => b - a).map((y) => ({ value: String(y), label: String(y) }))} />{!none && <><Button icon={FileDown} busy={busy} onClick={() => save('pdf')}>{t('pf_pdf')}</Button><Button icon={Sheet} busy={busy} onClick={() => save('csv')}>{t('pf_csv')}</Button></>}</>}>
    {!!warn.length && <div className="note warn"><TriangleAlert size={17} aria-hidden /><ul className="hints">{warn.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
    {none ? <Empty icon={ChartColumn} title={t('pf_empty_t', { y: year })} body={t('pf_empty_b')} /> : <>
      <div className="stats three"><div className="stat"><span>{t('pf_in')}</span><b>{fmtEur(p.incomeTotal)}</b><span>{t('pf_with_vat')}</span></div><div className="stat"><span>{t('pf_out')}</span><b>{fmtEur(p.expenseTotal)}</b><span>{t('pf_with_vat')}</span></div><div className={`stat${loss ? ' bad' : ''}`}><span>{t(loss ? 'pf_loss' : 'pf_profit')}</span><b>{fmtEur(p.profit)}</b></div></div>
      <MonthChart title={t('pf_chart')} height={260} months={p.months.map((_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)} series={[{ label: t('pf_in'), values: p.months.map((m) => m.in) }, { label: t('pf_out'), values: p.months.map((m) => m.out) }]} />
      {table('pf_in', p.income, p.incomeTotal)}{table('pf_out', p.expense, p.expenseTotal)}{table('pf_off', p.notDeductible)}
      <p className="muted">{t('pf_note')}</p></>}
    {entry !== null && <EntryDialog src={{ id: entry }} onClose={() => setEntry(null)} />}
  </Page>
}
