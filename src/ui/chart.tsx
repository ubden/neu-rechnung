import { useEffect, useRef, useState } from 'react'
import { cx, fmtEur, fmtNum } from './ui.tsx'
import { useT } from './i18n/index.ts'

/** Hält den Hinweis auch beim ersten und letzten Monat in der Grafik. */
const inside = (e: HTMLElement | null) => { if (!e) return; e.style.marginLeft = '0'; const r = e.getBoundingClientRect(), h = e.parentElement!.getBoundingClientRect(); e.style.marginLeft = `${Math.max(0, h.left - r.left) - Math.max(0, r.right - h.right)}px` }
export interface Series { label: string; values: string[] }
/** Säulen je Monat, eine oder zwei Reihen, mit Hinweis beim Zeigen und Umschaltung auf eine Tabelle. */
export function MonthChart({ title, months, series, height = 330 }: { title: string; months: string[]; series: Series[]; height?: number }) {
  // Gezeichnet wird in echten Pixeln, damit die Schrift in jeder Breite lesbar bleibt.
  const host = useRef<HTMLElement>(null), [W, setW] = useState(620)
  useEffect(() => { const o = new ResizeObserver(([e]) => setW(Math.max(280, Math.floor(e.contentRect.width)))); o.observe(host.current!); return () => o.disconnect() }, [])
  const { t, locale } = useT(), [hover, setHover] = useState<number | null>(null), [table, setTable] = useState(false)
  const v = series.map((s) => s.values.map(Number)), flat = v.flat(), top = Math.max(...flat, 0), low = Math.min(...flat, 0), H = height, B = 22, T = 18, two = series.length > 1
  const step = (() => { const r = Math.max(top - low, 1) / 3, p = 10 ** Math.floor(Math.log10(r)); return [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= r)! })()
  const hi = Math.max(step, Math.ceil(top / step) * step), lo = Math.floor(low / step) * step, y = (n: number) => T + ((hi - n) / (hi - lo)) * (H - T - B), L = 52, cw = (W - L) / months.length, gap = 2, bw = Math.min(22, Math.floor((cw * 0.8 - (series.length - 1) * gap) / series.length)), all = series.length * bw + (series.length - 1) * gap
  const label = (m: string, long = false) => new Intl.DateTimeFormat(locale, { month: long ? 'long' : 'short', ...(long ? { year: 'numeric' } : {}) }).format(new Date(`${m}-15T12:00:00Z`))
  const bar = (n: number, x: number) => { const a = y(0), b = y(n), r = Math.min(4, Math.abs(a - b)); return n >= 0 ? `M${x} ${a}V${b + r}Q${x} ${b} ${x + r} ${b}H${x + bw - r}Q${x + bw} ${b} ${x + bw} ${b + r}V${a}Z` : `M${x} ${a}V${b - r}Q${x} ${b} ${x + r} ${b}H${x + bw - r}Q${x + bw} ${b} ${x + bw} ${b - r}V${a}Z` }
  const ticks: number[] = []; for (let n = lo; n <= hi + step / 1e6; n += step) ticks.push(n)
  const words = (i: number) => `${label(months[i], true)}: ${series.map((s) => (two ? `${s.label} ${fmtEur(s.values[i])}` : fmtEur(s.values[i]))).join(', ')}`
  return <section className="card" ref={host}><header><h2>{title}</h2><button className="link" type="button" onClick={() => setTable(!table)}>{t(table ? 'dash_chart' : 'dash_table')}</button></header>
    {table ? <table className="table"><thead><tr><th>{t('month')}</th>{series.map((s) => <th key={s.label} className="num">{s.label}</th>)}</tr></thead><tbody>{months.map((m, i) => <tr key={m}><td>{label(m, true)}</td>{series.map((s) => <td key={s.label} className="num">{fmtEur(s.values[i])}</td>)}</tr>)}</tbody></table>
      : <>{two && <div className="legend">{series.map((s, k) => <span key={s.label}><i className={`s${k + 1}`} aria-hidden />{s.label}</span>)}</div>}
        <div className="chart"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
          {ticks.map((n) => <g key={n}><line className={n === 0 ? 'axis' : 'gridline'} x1={L} x2={W} y1={y(n)} y2={y(n)} /><text x={L - 8} y={y(n) + 4} textAnchor="end">{fmtNum(String(Math.round(n)), 0)}</text></g>)}
          {months.map((m, i) => { const x = L + i * cw; return <g key={m} className="col" tabIndex={0} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} aria-label={words(i)}><rect className="hit" x={x} y={0} width={cw} height={H - B} />{v.map((s, k) => s[i] !== 0 && <path key={series[k].label} className={cx('bar', two && `s${k + 1}`)} d={bar(s[i], x + (cw - all) / 2 + k * (bw + gap))} />)}<text x={x + cw / 2} y={H - 5} textAnchor="middle">{cw < 30 ? label(m).slice(0, 1) : label(m)}</text></g> })}
        </svg>{hover !== null && <div key={hover} className="tip" ref={inside} style={{ left: `${((L + (hover + .5) * cw) / W) * 100}%`, top: `${(Math.min(...v.map((s) => y(s[hover])), y(0)) / H) * 100 - 3}%` }}>{label(months[hover], true)}{series.map((s) => <b key={s.label}>{two && `${s.label}: `}{fmtEur(s.values[hover])}</b>)}</div>}</div></>}
  </section>
}
