import { useEffect, useState } from 'react'
import { Paperclip, Send } from 'lucide-react'
import { api } from '../api.ts'
import { fmtSize } from './internal.tsx'
import { Area, Button, Field, Modal, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { useT } from '../i18n/index.ts'
import type { Go } from '../app.tsx'

export function SendDialog({ refTo, onClose, go }: { refTo: { docId?: number; dunningId?: number }; onClose: () => void; go: Go }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), { data: mail } = useLoad(() => api.mail()), { data: draft } = useLoad(() => api.mailDraft(refTo)), [x, set] = useState<{ to: string; cc: string; bcc: string; subject: string; body: string; extras: number[] }>(), [more, setMore] = useState(false)
  useEffect(() => { if (draft && !x) { const { files: _f, extras, ...rest } = draft; set({ ...rest, extras: extras.filter((e) => e.send).map((e) => e.id) }); setMore(!!(draft.cc || draft.bcc)) } }, [draft])
  if (!mail || !x || !draft) return null
  if (!mail.smtp.host || !mail.fromAddress) return <Modal title={t('send_title')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button call="mailSave" kind="primary" onClick={() => { onClose(); go({ page: 'settings', tab: 'mail' }) }}>{t('send_setup')}</Button></>}><p>{t('send_no_smtp')}</p></Modal>
  return <Modal title={t('send_title')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" icon={Send} busy={busy} disabled={!x.to.trim()} onClick={() => void run(async () => { await api.mailSend({ ...refTo, ...x }); toast.ok(t('send_ok')); onClose() })}>{t('send_go')}</Button></>}>
    <Field label={t('send_to')}>{(id) => <Text id={id} type="email" multiple autoFocus={!x.to} value={x.to} onChange={(to) => set({ ...x, to })} />}</Field>
    {more ? <div className="grid g2"><Field label={t('send_cc')} optional>{(id) => <Text id={id} type="email" multiple value={x.cc} onChange={(cc) => set({ ...x, cc })} />}</Field><Field label={t('send_bcc')} optional>{(id) => <Text id={id} type="email" multiple value={x.bcc} onChange={(bcc) => set({ ...x, bcc })} />}</Field></div> : <button type="button" className="link" onClick={() => setMore(true)}>{t('send_more')}</button>}
    <Field label={t('send_subject')}>{(id) => <Text id={id} value={x.subject} onChange={(subject) => set({ ...x, subject })} />}</Field>
    <Field label={t('send_body')}>{(id) => <Area id={id} rows={8} value={x.body} onChange={(body) => set({ ...x, body })} />}</Field>
    <div className="rows">{draft.files.map((f) => <div key={f.name}><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Paperclip size={15} aria-hidden />{f.name}</span><span className="muted">{fmtSize(f.size)}</span></div>)}{draft.extras.map((f) => <div key={f.id}><label className="tick"><input type="checkbox" checked={x.extras.includes(f.id)} onChange={(e) => set({ ...x, extras: e.target.checked ? [...x.extras, f.id] : x.extras.filter((k) => k !== f.id) })} />{f.name}</label><span className="muted">{fmtSize(f.size)}</span></div>)}</div>
  </Modal>
}
