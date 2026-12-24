import { useEffect, useState } from 'react'
import { Paperclip, Send } from 'lucide-react'
import { api } from '../api.ts'
import { Area, Button, Field, Modal, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { useT } from '../i18n/index.ts'
import type { Go } from '../app.tsx'

export function SendDialog({ refTo, onClose, go }: { refTo: { docId?: number; dunningId?: number }; onClose: () => void; go: Go }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), { data: mail } = useLoad(() => api.mail()), { data: draft } = useLoad(() => api.mailDraft(refTo)), [x, set] = useState<{ to: string; subject: string; body: string }>()
  useEffect(() => { if (draft && !x) set(draft) }, [draft])
  if (!mail || !x || !draft) return null
  if (!mail.smtp.host || !mail.fromAddress) return <Modal title={t('send_title')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" onClick={() => { onClose(); go({ page: 'settings', tab: 'mail' }) }}>{t('send_setup')}</Button></>}><p>{t('send_no_smtp')}</p></Modal>
  return <Modal title={t('send_title')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" icon={Send} busy={busy} disabled={!x.to.trim()} onClick={() => void run(async () => { await api.mailSend({ ...refTo, ...x }); toast.ok(t('send_ok')); onClose() })}>{t('send_go')}</Button></>}>
    <Field label={t('send_to')}>{(id) => <Text id={id} type="email" multiple autoFocus={!x.to} value={x.to} onChange={(to) => set({ ...x, to })} />}</Field>
    <Field label={t('send_subject')}>{(id) => <Text id={id} value={x.subject} onChange={(subject) => set({ ...x, subject })} />}</Field>
    <Field label={t('send_body')}>{(id) => <Area id={id} rows={8} value={x.body} onChange={(body) => set({ ...x, body })} />}</Field>
    <div className="rows">{draft.files.map((f) => <div key={f}><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Paperclip size={15} aria-hidden />{f}</span></div>)}</div>
  </Modal>
}
