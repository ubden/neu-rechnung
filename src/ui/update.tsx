import { useEffect, useRef, useState } from 'react'
import { Download, ExternalLink, RefreshCw } from 'lucide-react'
import type { UpdateState } from '../service/types.ts'
import { RELEASES } from '../core/about.ts'
import { api } from './api.ts'
import { Button, Switch, useBusy, useToast } from './ui.tsx'
import { useT, type Key } from './i18n/index.ts'

/** Fragt ab und zu nach dem Stand, während des Ladens jede Sekunde. */
function useUpdate(): [UpdateState | undefined, (x: UpdateState) => void] {
  const [x, set] = useState<UpdateState>(), busy = x?.state === 'checking' || x?.state === 'loading'
  useEffect(() => { let stop = false; const f = () => void api.update().then((n) => { if (!stop) set((o) => ({ ...n, updated: n.updated || !!o?.updated })) }, () => undefined); f(); const t = setInterval(f, busy ? 1000 : 30_000); return () => { stop = true; clearInterval(t) } }, [busy])
  return [x, set]
}
/** Steht still in der Seitenleiste, sobald eine neue Version bereitliegt. */
export function UpdateButton({ version, onOpen }: { version: string; onOpen: () => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), [x] = useUpdate(), told = useRef(false)
  useEffect(() => { if (x?.updated && !told.current) { told.current = true; toast.ok(t('up_done', { v: version })) } }, [x?.updated])
  if (!x || !(x.state === 'ready' || (x.state === 'available' && x.auto))) return null
  const go = x.state === 'ready' && x.restart
  return <button type="button" className="upd" disabled={busy} onClick={() => go ? void run(() => api.updateInstall()) : onOpen()}><RefreshCw size={16} aria-hidden /><span>{t('up_new', { v: x.version ?? '' })}<small>{t(go ? 'up_restart' : x.state === 'ready' ? 'up_on_quit_short' : 'up_show')}</small></span></button>
}
export function UpdateSection() {
  const { t, locale } = useT(), { busy, run } = useBusy(), [x, set] = useUpdate()
  if (!x || x.mode === 'none') return null
  if (x.mode === 'store') return <section className="set"><header><h2>{t('up_title')}</h2><p>{t('up_store')}</p></header><div><div className="actions"><Button icon={ExternalLink} onClick={() => void run(() => api.openExternal(RELEASES))}>{t('up_news')}</Button></div></div></section>
  const v = x.version ?? '', wait = x.state === 'checking' || x.state === 'loading'
  const text = x.state === 'ready' ? t(x.restart ? 'up_ready' : 'up_on_quit', { v }) : x.state === 'available' ? t('up_available', { v }) : x.state === 'loading' ? t('up_loading', { v, p: x.percent ?? 0 }) : x.state === 'checking' ? t('up_checking') : x.state === 'error' ? t(`e_${x.error!}` as Key) : x.state === 'current' ? t('up_current') : null
  return <section className="set"><header><h2>{t('up_title')}</h2><p>{t('up_privacy')}</p></header><div>
    {text && <p role="status">{text}</p>}
    <div className="actions">
      {x.state === 'ready' && x.restart ? <Button kind="primary" icon={RefreshCw} busy={busy} onClick={() => void run(() => api.updateInstall())}>{t('up_restart')}</Button>
        : x.state === 'available' && x.mode === 'auto' ? <Button kind="primary" icon={Download} busy={busy} onClick={() => void run(async () => set(await api.updateLoad()))}>{t('up_load')}</Button>
        : x.state === 'available' ? <Button kind="primary" icon={ExternalLink} onClick={() => void run(() => api.openExternal(`${RELEASES}/latest`))}>{t('up_page')}</Button>
        : x.state !== 'ready' && <Button icon={RefreshCw} busy={busy || wait} onClick={() => void run(async () => { set({ ...x, state: 'checking' }); set(await api.updateCheck()) })}>{t('up_check')}</Button>}
      <Button kind="ghost" onClick={() => void run(() => api.openExternal(RELEASES))}>{t('up_news')}</Button>
      {x.checked && !wait && <span className="muted">{t('up_last', { d: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(x.checked)) })}</span>}
    </div>
    <Switch checked={x.auto} onChange={(on) => void run(async () => set(await api.updateAuto(on)))} label={t(x.mode === 'auto' ? 'up_auto' : 'up_auto_notify')} hint={x.mode === 'auto' ? t('up_auto_h') : undefined} />
  </div></section>
}
