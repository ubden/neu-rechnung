import { useState } from 'react'
import type { DocKind } from '../../core/types.ts'
import { api } from '../api.ts'
import { Combo, fmtDate, fmtEur, Modal, useBusy, useLoad, type Option } from '../ui.tsx'
import type { DocSummary } from '../../service/types.ts'
import { useT, type Key } from '../i18n/index.ts'

const GROUPS: { h: Key; kinds: DocKind[] }[] = [
  { h: 'kg_std', kinds: ['invoice', 'small', 'collective', 'recurring_invoice'] }, { h: 'kg_adv', kinds: ['partial', 'prepayment', 'part_invoice', 'partial_final', 'final'] },
  { h: 'kg_cor', kinds: ['cancellation', 'correction', 'credit_note'] }, { h: 'kg_oth', kinds: ['self_billing', 'quote', 'proforma'] },
]
/** Belegart wählen. Storno, Korrektur und Erstattung fragen direkt nach der ursprünglichen Rechnung. */
export function KindPicker({ onClose, onCreate, onOpen }: { onClose: () => void; onCreate: (k: DocKind) => void; onOpen: (id: number) => void }) {
  const { t } = useT(), [fix, setFix] = useState<DocKind | null>(null), { data } = useLoad(() => api.docs({ status: 'final' })), { run } = useBusy()
  const originals: Option<DocSummary>[] = (data ?? []).filter((d) => !['cancelled', 'corrected', 'none'].includes(d.payStatus) && !['cancellation', 'credit_note', 'quote', 'proforma'].includes(d.kind)).map((d) => ({ key: String(d.id), label: d.number!, sub: `${d.partner}, ${fmtDate(d.date)}`, right: fmtEur(d.gross), item: d }))
  if (fix) return <Modal title={`${t(`k_${fix}` as Key)}: ${t('pick_original')}`} onClose={onClose}>
    {data && !originals.length ? <p>{t('pick_original_empty')}</p> : <div style={{ minHeight: 330 }}><Combo value="" autoFocus aria-label={t('pick_original')} placeholder={t('search')} options={originals} onPick={(d) => void run(async () => onOpen(await api.docFollowUp(d.id, fix)))} /></div>}
  </Modal>
  return <Modal title={t('kind_title')} onClose={onClose} wide><div className="kinds">{GROUPS.map((g) => <section key={g.h}><h3>{t(g.h)}</h3>{g.kinds.map((k) => <button key={k} type="button" onClick={() => (g.h === 'kg_cor' ? setFix(k) : onCreate(k))}><b>{t(`k_${k}` as Key)}</b><small>{t(`kd_${k}` as Key)}</small></button>)}</section>)}</div></Modal>
}
