import { api } from '../api.ts'
import { CloudOff, FileX2, Lock } from 'lucide-react'
import { Button, Empty, fmtEur, useLoad } from '../ui.tsx'
import { useMay } from '../may.ts'
import { PdfView } from '../pdf.tsx'
import { useT } from '../i18n/index.ts'
import type { AppState, DocDetail } from '../../service/types.ts'
import type { Go } from '../app.tsx'
import { Detail } from './detail.tsx'
import { Editor } from './editor.tsx'

export function DocPage({ id, state, go }: { id: number; state: AppState; go: Go }) {
  const { t } = useT(), may = useMay(), { data: d, error, reload } = useLoad(() => api.doc(id), [id])
  // Ohne Verbindung oder Recht ist der Beleg nicht weg, er ist nur gerade nicht zu sehen.
  const code = (error as { code?: string } | null)?.code
  if (code === 'offline' || code === 'no_right') return <div className="page"><Empty icon={code === 'offline' ? CloudOff : Lock} title={t(code === 'offline' ? 'e_offline' : 'no_right_t')} body={t(code === 'offline' ? 'off_b' : 'no_right_b')}><Button onClick={() => { if (code === 'offline') reload(); else go({ page: 'home' }) }}>{t(code === 'offline' ? 'off_again' : 'nav_home')}</Button></Empty></div>
  if (error) return <div className="page"><Empty icon={FileX2} title={t('e_not_found')} body={t('doc_gone')}><Button onClick={() => go({ page: 'docs' })}>{t('nav_docs')}</Button></Empty></div>
  if (!d) return null
  return d.status === 'draft' ? may('docSave') ? <Editor key={id} doc={d} state={state} go={go} /> : <Draft d={d} /> : <Detail d={d} state={state} go={go} />
}
/** Ein Entwurf für alle, die ihn nur ansehen dürfen */
function Draft({ d }: { d: DocDetail }) {
  const { t } = useT(), { data: pdf } = useLoad(() => api.docPreview(d.data), [d.id, d.rev], true)
  return <div className="detail"><div className="paper"><PdfView bytes={pdf} /></div><aside><section><h1>{t(`k_${d.kind}`)}</h1><p className="muted">{t('st_draft')}</p><p>{d.partner}</p><p className="big">{fmtEur(d.gross)}</p></section></aside></div>
}
