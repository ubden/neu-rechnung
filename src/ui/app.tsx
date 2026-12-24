import { useCallback, useEffect, useRef, useState } from 'react'
import { BadgeCheck, BellRing, FileOutput, FileText, House, Inbox, LayoutTemplate, Package, Plus, Repeat, ScrollText, Settings as Cog, Users, type LucideIcon } from 'lucide-react'
import type { DocKind } from '../core/types.ts'
import type { AppState } from '../service/types.ts'
import { api, onChange } from './api.ts'
import { Button, cx, Logo, Segmented, ToastHost, useToast } from './ui.tsx'
import { LangCtx, useT, type Key, type Lang } from './i18n/index.ts'
import { KindPicker } from './pages/kinds.tsx'
import { Wizard } from './pages/wizard.tsx'
import { Home } from './pages/home.tsx'
import { DocList } from './pages/doclist.tsx'
import { DocPage } from './pages/docpage.tsx'
import { InboxPage } from './pages/inbox.tsx'
import { CheckPage } from './pages/check.tsx'
import { Contacts, Products } from './pages/masterdata.tsx'
import { OpenItems } from './pages/openitems.tsx'
import { RecurringPage } from './pages/recurring.tsx'
import { Templates } from './pages/templates.tsx'
import { ExportPage } from './pages/export.tsx'
import { SettingsPage } from './pages/settings.tsx'

export type Route = { page: 'home' | 'docs' | 'quotes' | 'doc' | 'inbox' | 'check' | 'contacts' | 'products' | 'open' | 'recurring' | 'templates' | 'export' | 'settings'; id?: number; tab?: string }
export type Go = (r: Route) => void
const parse = (): Route => { const [page, id] = location.hash.slice(2).split('/'); return { page: (page || 'home') as Route['page'], ...(id ? (/^\d+$/.test(id) ? { id: Number(id) } : { tab: id }) : {}) } }

function Shell({ state, reload }: { state: AppState; reload: () => void }) {
  const { t, lang } = useT(), toast = useToast(), [route, setRoute] = useState(parse), [picker, setPicker] = useState(false)
  const go = useCallback<Go>((r) => { location.hash = `#/${r.page}${r.id !== undefined ? `/${r.id}` : r.tab ? `/${r.tab}` : ''}` }, [])
  useEffect(() => { const f = () => setRoute(parse()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f) }, [])
  const create = useCallback(async (kind: DocKind) => { try { const id = await api.docSave(await api.docNew(kind)); go({ page: 'doc', id }) } catch (e) { toast.fail(e) } }, [go])
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'n') { e.preventDefault(); void create('invoice') } }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f) }, [create])
  // Fällige Wiederholungen beim Start, danach das Postfach im eingestellten Abstand.
  const once = useRef(false)
  useEffect(() => { if (once.current) return; once.current = true; void api.recurringRun().then((l) => { if (l.length) toast.ok(t('rec_made', { n: l.length })) }, toast.fail) }, [])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>, stop = false
    const tick = async () => {
      let wait = 15
      try { const m = await api.mail(); wait = Math.max(5, m.imap.intervalMinutes); if (m.imap.enabled) { const r = await api.mailFetch(); if (r.imported) toast.ok(t('imp_done', { n: r.imported })) } } catch { /* Fehler zeigt der Abruf im Eingang */ }
      if (!stop) timer = setTimeout(tick, wait * 60_000)
    }
    timer = setTimeout(tick, 4000)
    return () => { stop = true; clearTimeout(timer) }
  }, [])
  const nav: { h: Key; items: { page: Route['page']; label: Key; icon: LucideIcon; count?: number; bad?: boolean }[] }[] = [
    { h: 'grp_sell', items: [{ page: 'home', label: 'nav_home', icon: House }, { page: 'docs', label: 'nav_docs', icon: FileText }, { page: 'quotes', label: 'nav_quotes', icon: ScrollText }, { page: 'recurring', label: 'nav_recurring', icon: Repeat }, { page: 'open', label: 'nav_dunning', icon: BellRing, count: state.overdueCount, bad: true }] },
    { h: 'grp_receive', items: [{ page: 'inbox', label: 'nav_inbox', icon: Inbox, count: state.incomingNew }, { page: 'check', label: 'nav_check', icon: BadgeCheck }] },
    { h: 'grp_base', items: [{ page: 'contacts', label: 'nav_contacts', icon: Users }, { page: 'products', label: 'nav_products', icon: Package }, { page: 'templates', label: 'nav_templates', icon: LayoutTemplate }] },
    { h: 'grp_office', items: [{ page: 'export', label: 'nav_export', icon: FileOutput }, { page: 'settings', label: 'nav_settings', icon: Cog }] },
  ]
  const p = { state, go }
  return <div className="shell">
    <aside className="side">
      <div className="brand"><Logo /><span>Neu-Rechnung</span></div>
      <div className="new"><Button kind="primary" icon={Plus} onClick={() => void create('invoice')} title="Ctrl+N">{t('new_invoice')}</Button><Button kind="ghost" small onClick={() => setPicker(true)}>{t('other_doc')}</Button></div>
      <nav>{nav.map((g) => <section key={g.h}><h2>{t(g.h)}</h2>{g.items.map((i) => <button key={i.page} type="button" className={cx(route.page === i.page && 'on')} aria-current={route.page === i.page ? 'page' : undefined} onClick={() => go({ page: i.page })}><i.icon size={17} aria-hidden />{t(i.label)}{!!i.count && <span className={cx('count', i.bad && 'bad')}>{i.count}</span>}</button>)}</section>)}</nav>
      <div className="side-foot"><Segmented<Lang> label={t('language')} value={lang} onChange={(v) => void api.prefsSave({ uiLanguage: v }).then(reload)} options={[{ value: 'de', label: 'Deutsch' }, { value: 'tr', label: 'Türkçe' }]} /></div>
    </aside>
    <main key={`${route.page}/${route.id ?? ''}`}>
      {route.page === 'docs' ? <DocList {...p} mode="invoices" onNew={() => void create('invoice')} /> : route.page === 'quotes' ? <DocList {...p} mode="quotes" onNew={() => void create('quote')} />
        : route.page === 'doc' && route.id !== undefined ? <DocPage {...p} id={route.id} /> : route.page === 'inbox' ? <InboxPage {...p} id={route.id} /> : route.page === 'check' ? <CheckPage {...p} /> : route.page === 'contacts' ? <Contacts /> : route.page === 'products' ? <Products state={state} />
        : route.page === 'open' ? <OpenItems {...p} /> : route.page === 'recurring' ? <RecurringPage {...p} /> : route.page === 'templates' ? <Templates {...p} /> : route.page === 'export' ? <ExportPage {...p} /> : route.page === 'settings' ? <SettingsPage {...p} tab={route.tab} /> : <Home {...p} onNew={() => void create('invoice')} onOther={() => setPicker(true)} />}
    </main>
    {picker && <KindPicker onClose={() => setPicker(false)} onCreate={(k) => { setPicker(false); void create(k) }} onOpen={(id) => { setPicker(false); go({ page: 'doc', id }) }} />}
  </div>
}
export function Root() {
  const [state, set] = useState<AppState>(), [lang, setLang] = useState<Lang>((window.neu?.lang ?? navigator.language).startsWith('tr') ? 'tr' : 'de')
  const load = useCallback(() => { void api.state().then((s) => { set(s); if (s.setup) setLang(s.prefs.uiLanguage) }) }, [])
  useEffect(() => { load(); return onChange(load) }, [load])
  const theme = state?.prefs.theme ?? 'system'
  useEffect(() => {
    document.documentElement.lang = lang
    const m = matchMedia('(prefers-color-scheme: dark)'), f = () => { document.documentElement.dataset.theme = theme === 'system' ? (m.matches ? 'dark' : 'light') : theme }
    f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f)
  }, [theme, lang])
  if (!state) return null
  return <LangCtx.Provider value={lang}><ToastHost>{state.setup ? <Shell state={state} reload={load} /> : <Wizard state={state} lang={lang} setLang={setLang} />}</ToastHost></LangCtx.Provider>
}
