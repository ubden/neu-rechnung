import { useEffect, useRef, useState } from 'react'
import { Paperclip, Trash2 } from 'lucide-react'
import { api } from '../api.ts'
import { Area, Button, Field, IconButton, useBusy, useLoad, useToast } from '../ui.tsx'
import { useMay } from '../may.ts'
import { useT } from '../i18n/index.ts'

export const fmtSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`)
/** Notiz und Dateien zum Beleg. Beides sichert sich selbst und bleibt nach dem Festschreiben änderbar. */
export function Internal({ id }: { id: number }) {
  const { t } = useT(), may = useMay(), can = may('noteSave'), toast = useToast(), { busy, run } = useBusy(), { data } = useLoad(() => api.extras(id), [id]), [note, setNote] = useState<string>(), input = useRef<HTMLInputElement>(null)
  const open = useRef<string>(undefined)
  const save = () => { const x = open.current; open.current = undefined; if (x !== undefined) void api.noteSave(id, x).catch(toast.fail) }
  useEffect(() => { if (open.current === undefined) return; const h = setTimeout(save, 900); return () => clearTimeout(h) }, [note])
  useEffect(() => save, [id])
  const add = async (l: FileList | null) => { if (l?.length) { const f = await Promise.all([...l].map(async (x) => ({ name: x.name, bytes: new Uint8Array(await x.arrayBuffer()) }))); void run(() => api.fileAdd(id, f)) } }
  return <div className="stack" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (can) void add(e.dataTransfer.files) }}>
    <p className="muted">{t('int_b')}</p>
    <Field label={t('int_note')}>{(fid) => <Area id={fid} rows={2} readOnly={!can} value={note ?? data?.note} onChange={(v) => { open.current = v; setNote(v) }} />}</Field>
    {!!data?.files.length && <div className="rows files">{data.files.map((f) => <div key={f.id}><button type="button" className="link" onClick={() => void run(async () => { const p = await api.extraSave(f.id); if (p) toast.ok(t('file_saved', { p })) })}>{f.name}</button><span className="muted">{fmtSize(f.size)}</span>
      <label className="tick"><input type="checkbox" disabled={!can} checked={!!f.send} onChange={(e) => void run(() => api.fileSend(f.id, e.target.checked))} />{t('int_send')}</label>{f.sent_at ? <span className="muted">{t('int_sent')}</span> : <IconButton call="fileDelete" icon={Trash2} label={`${t('delete')}: ${f.name}`} onClick={() => void run(() => api.fileDelete(f.id))} />}</div>)}</div>}
    <div><Button call="fileAdd" small icon={Paperclip} busy={busy} onClick={() => input.current?.click()}>{t('int_add')}</Button><input ref={input} type="file" multiple hidden onChange={(e) => { void add(e.target.files); e.target.value = '' }} /></div>
  </div>
}
