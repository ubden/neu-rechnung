import { useState, type ReactNode } from 'react'
import { Printer } from 'lucide-react'
import type { PrinterInfo } from '../service/api.ts'
import { api, CallError } from './api.ts'
import { ONLINE } from './net.ts'
import { Button, Modal, useToast } from './ui.tsx'
import { useT } from './i18n/index.ts'

type Job = (printer: string | null) => Promise<boolean>
/** Druckt mit dem zuletzt gewählten Drucker. Gefragt wird nur beim ersten Mal, auf Wunsch oder wenn der Drucker nicht antwortet. */
export function usePrint(last?: string): { print: (job: Job, choose?: boolean) => Promise<void>; busy: boolean; dialog: ReactNode } {
  const { t } = useT(), toast = useToast(), [busy, setBusy] = useState(false), [ask, setAsk] = useState<{ job: Job; list: PrinterInfo[] } | null>(null)
  const choose = async (job: Job) => setAsk({ job, list: await api.printers() })
  const go = async (job: Job, printer: string | null) => {
    setBusy(true); setAsk(null)
    try { if (await job(printer)) toast.ok(t('pr_sent')) } catch (e) { toast.fail(e); if (e instanceof CallError && e.code === 'print_failed') await choose(job) } finally { setBusy(false) }
  }
  // Auf dem Server druckt der Browser. Dort gibt es keinen Drucker auszuwählen.
  const print = async (job: Job, other?: boolean) => { if (ONLINE) { setBusy(true); try { await job(null) } catch (e) { toast.fail(e) } finally { setBusy(false) } return } try { if (last && !other) await go(job, last); else await choose(job) } catch (e) { toast.fail(e) } }
  const dialog = ask && <Modal title={t('pr_t')} onClose={() => setAsk(null)}>
    <p>{t('pr_b')}</p>
    <div className="picks">{ask.list.map((p) => <button key={p.name} type="button" onClick={() => void go(ask.job, p.name)}><span className="marks"><Printer size={16} aria-hidden /><b>{p.label}</b></span><span className="muted">{p.isDefault && t('pr_default')}</span></button>)}</div>
    {!ask.list.length && <p className="muted">{t('pr_none')}</p>}
    <div><Button onClick={() => void go(ask.job, null)}>{t('pr_system')}</Button></div>
  </Modal>
  return { print, busy, dialog }
}
