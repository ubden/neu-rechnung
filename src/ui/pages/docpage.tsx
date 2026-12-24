import { api } from '../api.ts'
import { FileX2 } from 'lucide-react'
import { Button, Empty, useLoad } from '../ui.tsx'
import { useT } from '../i18n/index.ts'
import type { AppState } from '../../service/types.ts'
import type { Go } from '../app.tsx'
import { Detail } from './detail.tsx'
import { Editor } from './editor.tsx'

export function DocPage({ id, state, go }: { id: number; state: AppState; go: Go }) {
  const { t } = useT(), { data: d, error } = useLoad(() => api.doc(id), [id])
  if (error) return <div className="page"><Empty icon={FileX2} title={t('e_not_found')} body={t('doc_gone')}><Button onClick={() => go({ page: 'docs' })}>{t('nav_docs')}</Button></Empty></div>
  if (!d) return null
  return d.status === 'draft' ? <Editor key={id} id={id} initial={d.data} state={state} go={go} /> : <Detail d={d} state={state} go={go} />
}
