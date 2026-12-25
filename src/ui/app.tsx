import { useCallback, useEffect, useRef, useState } from 'react'
import { BadgeCheck, BadgeEuro, Banknote, BellRing, Building2, ChartColumn, FileOutput, FileText, House, Inbox, Landmark, LayoutTemplate, Package, Plus, Receipt, Repeat, Ruler, ScanBarcode, ScrollText, Settings as Cog, ShoppingBag, Tag, Timer as Clock, Users, Warehouse, type LucideIcon } from 'lucide-react'
import type { DocKind } from '../core/types.ts'
import type { ModuleId } from '../core/modules.ts'
import type { AppState } from '../service/types.ts'
import { api, onChange, switchCompany } from './api.ts'
import { PendingCard } from './card.tsx'
import { Button, cx, Logo, Menu, Powered, ToastHost, useToast } from './ui.tsx'
import { LangCtx, useT, type Key, type Lang } from './i18n/index.ts'
import { KindPicker } from './pages/kinds.tsx'
import { Wizard } from './pages/wizard.tsx'
import { Home } from './pages/home.tsx'
import { DocList } from './pages/doclist.tsx'
import { DocPage } from './pages/docpage.tsx'
import { InboxPage } from './pages/inbox.tsx'
import { BankPage } from './pages/bank.tsx'
import { ExpensesPage } from './pages/expenses.tsx'
import { ProfitPage } from './pages/profit.tsx'
import { VatPage } from './pages/vat.tsx'
import { CheckPage } from './pages/check.tsx'
import { Contacts, Products } from './pages/masterdata.tsx'
import { OpenItems } from './pages/openitems.tsx'
import { RecurringPage } from './pages/recurring.tsx'
import { Templates } from './pages/templates.tsx'
import { LabelsPage } from './pages/labels.tsx'
import { SalePage } from './pages/sale.tsx'
import { TillPage } from './pages/till.tsx'
import { StockPage } from './pages/stock.tsx'
import { ExportPage } from './pages/export.tsx'
import { MeasurePage } from './pages/measure.tsx'
import { TimerBar, TimesPage } from './pages/times.tsx'
import { SettingsPage } from './pages/settings.tsx'
import { ShopsPage } from './pages/shops.tsx'
import { UpdateButton } from './update.tsx'

export type Route = { page: 'home' | 'docs' | 'quotes' | 'doc' | 'inbox' | 'check' | 'bank' | 'expenses' | 'profit' | 'vat' | 'contacts' | 'products' | 'stock' | 'labels' | 'sale' | 'till' | 'time' | 'measure' | 'shops' | 'open' | 'recurring' | 'templates' | 'export' | 'settings'; id?: number; tab?: string }
export type Go = (r: Route) => void
const parse = (): Route => { const [page, id] = location.hash.slice(2).split('/'); return { page: (page || 'home') as Route['page'], ...(id ? (/^\d+$/.test(id) ? { id: Number(id) } : { tab: id }) : {}) } }

function Shell({ state, reload }: { state: AppState; reload: () => void }) {
  const { t } = useT(), toast = useToast(), [route, setRoute] = useState(parse), [picker, setPicker] = useState(false)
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
  // Bestellungen aus Onlineshops kommen kurz nach dem Start und dann alle Viertelstunde.
  const shops = state.prefs.modules.includes('shops')
  useEffect(() => {
    if (!shops) return
    let timer: ReturnType<typeof setTimeout>, stop = false
    const tick = async () => {
      try { const r = await api.shopSync(); if (r.added) toast.ok(t('os_new', { n: r.added })) } catch { /* Fehler zeigt die Seite der Onlineshops */ }
      if (!stop) timer = setTimeout(tick, 15 * 60_000)
    }
    timer = setTimeout(tick, 6000)
    return () => { stop = true; clearTimeout(timer) }
  }, [shops])
  const on = (m: ModuleId) => state.prefs.modules.includes(m), offers = on('quotes') ? (on('orders') ? 'nav_quotes_orders' : 'nav_quotes') : 'nav_orders'
  const nav: { h: Key; items: { page: Route['page']; label: Key; icon: LucideIcon; count?: number; bad?: boolean }[] }[] = [
    { h: 'grp_sell', items: [{ page: 'home', label: 'nav_home', icon: House }, ...(on('quick_sale') ? [{ page: 'sale' as const, label: 'nav_sale' as const, icon: ScanBarcode }] : []), ...(on('till') ? [{ page: 'till' as const, label: 'nav_till' as const, icon: Banknote }] : []), ...(on('shops') ? [{ page: 'shops' as const, label: 'nav_shops' as const, icon: ShoppingBag, count: state.shopOpen }] : []), { page: 'docs', label: 'nav_docs', icon: FileText }, ...(on('quotes') || on('orders') ? [{ page: 'quotes' as const, label: offers as Key, icon: ScrollText }] : []), ...(on('time') ? [{ page: 'time' as const, label: 'nav_time' as const, icon: Clock }] : []), ...(on('measure') ? [{ page: 'measure' as const, label: 'nav_measure' as const, icon: Ruler }] : []), ...(on('recurring') ? [{ page: 'recurring' as const, label: 'nav_recurring' as const, icon: Repeat }] : []), { page: 'open', label: 'nav_dunning', icon: BellRing, count: state.overdueCount, bad: true }] },
    { h: 'grp_receive', items: [{ page: 'inbox', label: 'nav_inbox', icon: Inbox, count: state.incomingNew }, { page: 'check', label: 'nav_check', icon: BadgeCheck }] },
    ...(on('bank') || on('cashbook') || on('expenses') || state.vat.shown ? [{ h: 'grp_money' as const, items: [...(on('bank') || on('cashbook') ? [{ page: 'bank' as const, label: (on('cashbook') ? 'se_bank' : 'nav_bank') as Key, icon: Landmark, count: on('bank') ? state.bankOpen : 0 }] : []), ...(on('expenses') ? [{ page: 'expenses' as const, label: 'nav_expenses' as const, icon: Receipt }, { page: 'profit' as const, label: 'nav_profit' as const, icon: ChartColumn }] : []), ...(state.vat.shown ? [{ page: 'vat' as const, label: 'nav_vat' as const, icon: BadgeEuro, count: state.vat.due ? 1 : 0, bad: !!state.vat.due && state.vat.due.days < 0 }] : [])] }] : []),
    { h: 'grp_base', items: [{ page: 'contacts', label: 'nav_contacts', icon: Users }, { page: 'products', label: on('stock') || on('labels') || on('quick_sale') ? 'nav_goods' : 'nav_products', icon: Package }, ...(on('stock') ? [{ page: 'stock' as const, label: 'nav_stock' as const, icon: Warehouse, count: state.stockLow }] : []), ...(on('labels') ? [{ page: 'labels' as const, label: 'nav_labels' as const, icon: Tag }] : []), { page: 'templates', label: 'nav_templates', icon: LayoutTemplate }] },
    { h: 'grp_office', items: [{ page: 'export', label: 'nav_export', icon: FileOutput }, { page: 'settings', label: 'nav_settings', icon: Cog }] },
  ]
  const p = { state, go }
  return <div className="shell">
    <aside className="side">
      <div className="brand"><Logo /><span>Neu-Rechnung</span></div>
      {state.companies.length > 1 && <div className="firm"><Menu icon={Building2} label={state.company?.name ?? ''} items={state.companies.map((c) => ({ label: c.name || t('fi_new'), disabled: c.active, onClick: () => void switchCompany(() => api.companySelect(c.id)).catch(toast.fail) }))} /></div>}
      <div className="new"><Button kind="primary" icon={Plus} onClick={() => void create('invoice')} title="Ctrl+N">{t('new_invoice')}</Button><Button kind="ghost" small onClick={() => setPicker(true)}>{t('other_doc')}</Button></div>
      {state.timer && <TimerBar timer={state.timer} go={go} />}
      <nav>{nav.map((g) => <section key={g.h}><h2>{t(g.h)}</h2>{g.items.map((i) => <button key={i.page} type="button" className={cx(route.page === i.page && 'on')} aria-current={route.page === i.page ? 'page' : undefined} onClick={() => go({ page: i.page })}><i.icon size={17} aria-hidden />{t(i.label)}{!!i.count && <span className={cx('count', i.bad && 'bad')}>{i.count}</span>}</button>)}</section>)}</nav>
      <div className="side-foot"><UpdateButton version={state.version} onOpen={() => go({ page: 'settings', tab: 'about' })} /><button type="button" className="powered" title={t('ab_open')} onClick={() => go({ page: 'settings', tab: 'about' })}><Powered /></button></div>
    </aside>
    <div className="stage">{state.card && <PendingCard state={state} />}
    <main key={`${route.page}/${route.id ?? ''}`}>
      {route.page === 'docs' ? <DocList {...p} mode="invoices" onNew={(k) => void create(k)} /> : route.page === 'quotes' ? <DocList {...p} mode="quotes" onNew={(k) => void create(k)} />
        : route.page === 'doc' && route.id !== undefined ? <DocPage {...p} id={route.id} /> : route.page === 'inbox' ? <InboxPage {...p} id={route.id} /> : route.page === 'check' ? <CheckPage {...p} /> : route.page === 'bank' ? <BankPage {...p} tab={route.tab} /> : route.page === 'expenses' ? <ExpensesPage tab={route.tab} /> : route.page === 'profit' ? <ProfitPage go={go} /> : route.page === 'vat' ? <VatPage go={go} /> : route.page === 'contacts' ? <Contacts /> : route.page === 'products' ? <Products state={state} /> : route.page === 'stock' ? <StockPage {...p} /> : route.page === 'labels' ? <LabelsPage state={state} /> : route.page === 'sale' ? <SalePage {...p} tab={route.tab} /> : route.page === 'time' ? <TimesPage {...p} id={route.id} /> : route.page === 'measure' ? <MeasurePage {...p} id={route.id} />
        : route.page === 'shops' ? <ShopsPage {...p} /> : route.page === 'till' ? <TillPage {...p} tab={route.tab} /> : route.page === 'open' ? <OpenItems {...p} /> : route.page === 'recurring' ? <RecurringPage {...p} /> : route.page === 'templates' ? <Templates {...p} /> : route.page === 'export' ? <ExportPage {...p} /> : route.page === 'settings' ? <SettingsPage {...p} tab={route.tab} /> : <Home {...p} onNew={() => void create('invoice')} onOther={() => setPicker(true)} />}
    </main></div>
    {picker && <KindPicker modules={state.prefs.modules} onClose={() => setPicker(false)} onCreate={(k) => { setPicker(false); void create(k) }} onOpen={(id) => { setPicker(false); go({ page: 'doc', id }) }} />}
  </div>
}
export function Root() {
  const [state, set] = useState<AppState>(), [lang, setLang] = useState<Lang>('de')
  const load = useCallback(() => { void api.state().then((s) => { set(s); if (s.setup) setLang(s.prefs.uiLanguage) }) }, [])
  useEffect(() => { load(); return onChange(load) }, [load])
  const theme = state?.prefs.theme ?? 'system'
  useEffect(() => {
    document.documentElement.lang = lang
    const m = matchMedia('(prefers-color-scheme: dark)'), f = () => { document.documentElement.dataset.theme = theme === 'system' ? (m.matches ? 'dark' : 'light') : theme }
    f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f)
  }, [theme, lang])
  if (!state) return null
  // Eine andere Firma ist ein anderes Programm: nichts vom Bildschirm der alten bleibt stehen.
  const firm = state.companies.find((c) => c.active)?.id ?? ''
  return <LangCtx.Provider value={lang}><ToastHost>{state.setup ? <Shell key={firm} state={state} reload={load} /> : <Wizard key={firm} state={state} lang={lang} setLang={setLang} />}</ToastHost></LangCtx.Provider>
}
