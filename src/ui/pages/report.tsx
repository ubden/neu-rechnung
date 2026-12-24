import { CircleAlert, CircleCheck, CircleX, TriangleAlert } from 'lucide-react'
import type { RuleMessage, ValidationReport } from '../../core/types.ts'
import { useT, type Key } from '../i18n/index.ts'

export function RuleList({ messages }: { messages: RuleMessage[] }) {
  const { t, rule } = useT(), grouped = new Map<string, RuleMessage & { n: number }>()
  for (const m of messages) { const k = `${m.rule}|${m.text}`, g = grouped.get(k); if (g) g.n++; else grouped.set(k, { ...m, n: 1 }) }
  const rank = { fatal: 0, error: 1, warning: 2, information: 3 }
  return <div className="rules">{[...grouped.values()].sort((a, b) => rank[a.severity] - rank[b.severity]).map((m) => {
    const help = rule(m.rule), own = m.layer === 'content'
    return <div key={`${m.rule}${m.text}`} className={`rule ${m.severity}`}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}><b>{help ?? m.text}</b><code>{m.rule}{m.n > 1 ? ` × ${m.n}` : ''}</code></div>{help && !(own && help.replace(/\.$/, '') === m.text) && <p className="off">{own ? '' : `${t('official_text')}: `}{m.text}</p>}{m.location && <code>{m.location.length > 160 ? `…${m.location.slice(-160)}` : m.location}</code>}</div>
  })}</div>
}
const TONE = { valid: 'good', warnings: 'good', content: 'warn', rules: 'warn', format: 'bad', not_einvoice: 'bad' } as const
export function Report({ r }: { r: ValidationReport }) {
  const { t } = useT(), tone = TONE[r.verdict], Icon = tone === 'good' ? CircleCheck : tone === 'warn' ? TriangleAlert : CircleX
  const layer = (k: 'format' | 'rule' | 'content', ok: boolean) => {
    const n = r.messages.filter((m) => m.layer === k && m.severity !== 'information').length, skipped = k !== 'format' && !r.formatOk
    return <div className="layer">{skipped ? <CircleAlert size={18} className="muted" /> : ok ? <CircleCheck size={18} className="ok" /> : <CircleX size={18} className="no" />}<div><b>{t(`l_${k}` as Key)}</b><small>{skipped ? t('l_skipped') : n ? t('l_n', { n }) : t('l_ok')}</small></div></div>
  }
  return <div className="grid" style={{ gap: 18 }}>
    <div className={`verdict ${tone}`}><Icon size={26} aria-hidden /><h2>{t(`v_${r.verdict}` as Key)}</h2><p>{t(`vd_${r.verdict}` as Key)}</p></div>
    <div className="layers">{layer('format', r.formatOk)}{layer('rule', r.rulesOk)}{layer('content', r.contentOk)}</div>
    {!!r.messages.length && <RuleList messages={r.messages} />}
    <dl className="dl"><dt>{t('profile')}</dt><dd>{r.profile || '–'}{r.syntax !== 'unknown' && ` (${r.syntax})`}</dd><dt>{t('rules_used')}</dt><dd>{r.rulesVersion}</dd><dt>SHA-256</dt><dd>{r.sha256}</dd><dt>{t('duration')}</dt><dd>{r.durationMs} ms</dd></dl>
  </div>
}
