import { useCallback, useEffect, useRef, useState } from 'react'
import { BadgeCheck, BadgeEuro, Banknote, BellRing, Building2, Camera, ChartColumn, CircleUserRound, FileOutput, FileText, House, Inbox, Landmark, LayoutTemplate, LockKeyhole, Menu as MenuIcon, Smartphone, Truck, LogOut, Package, Plus, RefreshCw, Receipt, Repeat, Ruler, ScanBarcode, ScrollText, Settings as Cog, ShoppingBag, Tag, Timer as Clock, Users, Warehouse, type LucideIcon } from 'lucide-react'
import type { DocKind } from '../core/types.ts'
import type { ModuleId } from '../core/modules.ts'
import type { AppState } from '../service/types.ts'
import type { Me } from '../service/rights.ts'
import { api, flush, onChange, switchCompany, changed } from './api.ts'
import { MeCtx, mayCall, useMay, type Call } from './may.ts'
import { ONLINE, showFirm } from './net.ts'
import { PendingCard } from './card.tsx'
import { Button, cx, Empty, Logo, Menu, Powered, ToastHost, useToast } from './ui.tsx'
import { firstLang, keepLang, LangCtx, useT, type Key, type Lang } from './i18n/index.ts'
import { KindPicker } from './pages/kinds.tsx'
import { Wizard } from './pages/wizard.tsx'
import { Home } from './pages/home.tsx'
import { useInstall } from './install.ts'
import { useSender } from './later.ts'
import { AuditHome, ReceiptPage, StaffHome } from './pages/staff.tsx'
import { useSignOut } from './pages/login.tsx'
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

export type Route = { page: 'home' | 'docs' | 'quotes' | 'doc' | 'inbox' | 'receipt' | 'check' | 'bank' | 'expenses' | 'profit' | 'vat' | 'contacts' | 'products' | 'stock' | 'labels' | 'sale' | 'till' | 'time' | 'measure' | 'shops' | 'open' | 'recurring' | 'templates' | 'export' | 'settings'; id?: number; tab?: string }
export type Go = (r: Route) => void
const parse = (): Route => { const [page, id] = location.hash.slice(2).split('/'); return { page: (page || 'home') as Route['page'], ...(id ? (/^\d+$/.test(id) ? { id: Number(id) } : { tab: id }) : {}) } }

/** Welcher Aufruf eine Seite füllt. Wer ihn auf dem Server nicht machen darf, sieht sie nicht. `true`: nicht nur das Eigene. */
const NEED: Partial<Record<Route['page'], [Call, boolean?]>> = {
  docs: ['docs'], quotes: ['docs'], doc: ['doc'], inbox: ['incoming'], receipt: ['incomingImport'], bank: ['bank'], expenses: ['entries'], profit: ['profit'], vat: ['vat'], contacts: ['contacts', true], products: ['products', true], stock: ['stock'], labels: ['labelDesigns'],
  sale: ['sell'], till: ['tillState'], time: ['times'], measure: ['measures'], shops: ['shopRows'], open: ['dunnings'], recurring: ['recurring'], templates: ['templateSave'], export: ['records'],
}
function Shell({ state }: { state: AppState }) {
  const { t, locale } = useT(), may = useMay(), opens = (p: Route['page']) => { const n = NEED[p]; return !n || may(...n) }, [version] = useState(state.version), toast = useToast(), [route, setRoute] = useState(parse), [picker, setPicker] = useState(false)
  const leave = useSignOut(), go = useCallback<Go>((r) => { location.hash = `#/${r.page}${r.id !== undefined ? `/${r.id}` : r.tab ? `/${r.tab}` : ''}` }, [])
  useEffect(() => { const f = () => setRoute(parse()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f) }, [])
  const create = useCallback(async (kind: DocKind) => { try { const id = await api.docSave(await api.docNew(kind)); go({ page: 'doc', id }) } catch (e) { toast.fail(e) } }, [go])
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'n' && may('docSave')) { e.preventDefault(); void create('invoice') } }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f) }, [create])
  // Fällige Wiederholungen beim Start, danach das Postfach im eingestellten Abstand. Auf dem Server läuft das ohne offenes Fenster.
  const once = useRef(false), served = !!state.me
  useEffect(() => { if (once.current || served || state.moved) return; once.current = true; void api.recurringRun().then((l) => { if (l.length) toast.ok(t('rec_made', { n: l.length })) }, toast.fail) }, [])
  useEffect(() => {
    if (served) return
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
    if (!shops || served) return
    let timer: ReturnType<typeof setTimeout>, stop = false
    const tick = async () => {
      try { const r = await api.shopSync(); if (r.added) toast.ok(t('os_new', { n: r.added })) } catch { /* Fehler zeigt die Seite der Onlineshops */ }
      if (!stop) timer = setTimeout(tick, 15 * 60_000)
    }
    timer = setTimeout(tick, 6000)
    return () => { stop = true; clearTimeout(timer) }
  }, [shops])
  // Umsätze von der Bank, falls jemand den täglichen Abruf eingeschaltet hat. Ob einer fällig ist, weiß der Dienst.
  const bank = state.prefs.modules.includes('bank')
  useEffect(() => {
    if (!bank || served || state.moved) return
    let timer: ReturnType<typeof setTimeout>, stop = false
    const tick = async () => {
      try { const n = await api.fintsDaily(); if (n !== null) { changed(); if (n) toast.ok(t('bk_done', { n })) } } catch { /* Fehler zeigt die Bankseite */ }
      if (!stop) timer = setTimeout(tick, 30 * 60_000)
    }
    timer = setTimeout(tick, 9000)
    return () => { stop = true; clearTimeout(timer) }
  }, [bank])
  const on = (m: ModuleId) => state.prefs.modules.includes(m), offers = on('quotes') ? (on('orders') ? 'nav_quotes_orders' : 'nav_quotes') : 'nav_orders'
  type Item = { page: Route['page']; label: Key; icon: LucideIcon; count?: number; bad?: boolean }
  const nav = ([
    { h: 'grp_sell', items: [{ page: 'home', label: 'nav_home', icon: House }, ...(on('quick_sale') ? [{ page: 'sale' as const, label: 'nav_sale' as const, icon: ScanBarcode }] : []), ...(on('till') ? [{ page: 'till' as const, label: 'nav_till' as const, icon: Banknote }] : []), ...(on('shops') ? [{ page: 'shops' as const, label: 'nav_shops' as const, icon: ShoppingBag, count: state.shopOpen }] : []), { page: 'docs', label: 'nav_docs', icon: FileText, count: state.ready }, ...(on('quotes') || on('orders') ? [{ page: 'quotes' as const, label: offers as Key, icon: ScrollText }] : []), ...(on('time') ? [{ page: 'time' as const, label: 'nav_time' as const, icon: Clock }] : []), ...(on('measure') ? [{ page: 'measure' as const, label: 'nav_measure' as const, icon: Ruler }] : []), ...(on('recurring') ? [{ page: 'recurring' as const, label: 'nav_recurring' as const, icon: Repeat }] : []), { page: 'open', label: 'nav_dunning', icon: BellRing, count: state.overdueCount, bad: true }] },
    { h: 'grp_receive', items: [{ page: 'inbox', label: 'nav_inbox', icon: Inbox, count: state.incomingNew }, ...(opens('inbox') ? [] : [{ page: 'receipt' as const, label: 'nav_receipt' as const, icon: Camera }]), ...(opens('docs') || opens('inbox') ? [{ page: 'check' as const, label: 'nav_check' as const, icon: BadgeCheck }] : [])] },
    ...(on('bank') || on('cashbook') || on('expenses') || state.vat.shown ? [{ h: 'grp_money' as const, items: [...(on('bank') || on('cashbook') ? [{ page: 'bank' as const, label: (on('cashbook') ? 'se_bank' : 'nav_bank') as Key, icon: Landmark, count: on('bank') ? state.bankOpen : 0 }] : []), ...(on('expenses') ? [{ page: 'expenses' as const, label: 'nav_expenses' as const, icon: Receipt }, { page: 'profit' as const, label: 'nav_profit' as const, icon: ChartColumn }] : []), ...(state.vat.shown ? [{ page: 'vat' as const, label: 'nav_vat' as const, icon: BadgeEuro, count: state.vat.due ? 1 : 0, bad: !!state.vat.due && state.vat.due.days < 0 }] : [])] }] : []),
    { h: 'grp_base', items: [{ page: 'contacts', label: 'nav_contacts', icon: Users }, { page: 'products', label: on('stock') || on('labels') || on('quick_sale') ? 'nav_goods' : 'nav_products', icon: Package }, ...(on('stock') ? [{ page: 'stock' as const, label: 'nav_stock' as const, icon: Warehouse, count: state.stockLow }] : []), ...(on('labels') ? [{ page: 'labels' as const, label: 'nav_labels' as const, icon: Tag }] : []), { page: 'templates', label: 'nav_templates', icon: LayoutTemplate }] },
    { h: 'grp_office', items: [{ page: 'export', label: 'nav_export', icon: FileOutput }, { page: 'settings', label: 'nav_settings', icon: Cog }] },
  ] as { h: Key; items: Item[] }[]).map((g) => ({ ...g, items: g.items.filter((i) => opens(i.page)) })).filter((g) => g.items.length)
  const p = { state, go }, me = state.me, firm = state.companies.find((c) => c.active), [menu, setMenu] = useState(false), install = useInstall()
  useEffect(() => { setMenu(false) }, [route])
  useSender(ONLINE && me && firm && !me.years ? { id: me.id, name: me.name, firm: firm.id, firmName: state.company?.name ?? '', receipt: may('incomingImport'), time: on('time') && may('timeSave') } : null, (n) => { toast.ok(t('lt_sent', { n })) })
  // Auf dem Telefon: die fünf Wege, die man unterwegs braucht. Alles andere steht unter „Mehr“.
  const tabs = ([['home', 'tab_start', House], ['receipt', 'tab_receipt', Camera], ['docs', 'tab_docs', FileText], ...(on('time') ? [['time', 'tab_time', Clock]] : [])] as [Route['page'], Key, LucideIcon][]).filter(([x]) => x === 'home' || opens(x))
  return <div className={cx('shell', menu && 'open')}>
    <aside className="side">
      <div className="brand"><Logo /><span>Neu-Rechnung</span></div>
      {state.companies.length > 1 && <div className="firm"><Menu icon={Building2} label={state.company?.name ?? ''} items={state.companies.map((c) => ({ label: c.name || t('fi_new'), disabled: c.active, onClick: () => void switchCompany(() => api.companySelect(c.id)).catch(toast.fail) }))} /></div>}
      {me && <div className="firm"><Menu icon={CircleUserRound} label={me.name} items={[{ label: t('se_me'), icon: CircleUserRound, onClick: () => go({ page: 'settings', tab: 'me' }) }, { label: t('lg_out'), icon: LogOut, onClick: leave.go }]} />{leave.dialog}</div>}
      {may('docSave') && !state.moved && <div className="new"><Button kind="primary" icon={Plus} onClick={() => void create('invoice')} title={state.me ? undefined : 'Ctrl+N'}>{t('new_invoice')}</Button><Button kind="ghost" small onClick={() => setPicker(true)}>{t('other_doc')}</Button></div>}
      {state.timer && <TimerBar timer={state.timer} go={go} />}
      <nav>{nav.map((g) => <section key={g.h}><h2>{t(g.h)}</h2>{g.items.map((i) => <button key={i.page} type="button" className={cx(route.page === i.page && 'on')} aria-current={route.page === i.page ? 'page' : undefined} onClick={() => go({ page: i.page })}><i.icon size={17} aria-hidden />{t(i.label)}{!!i.count && <span className={cx('count', i.bad && 'bad')}>{i.count}</span>}</button>)}</section>)}</nav>
      {install && <Button kind="ghost" small icon={Smartphone} onClick={install}>{t('ph_go')}</Button>}
      <div className="side-foot"><UpdateButton version={state.version} onOpen={() => go({ page: 'settings', tab: 'about' })} /><button type="button" className="powered" title={t('ab_open')} onClick={() => go({ page: 'settings', tab: 'about' })}><Powered /></button></div>
    </aside>
    <div className="stage">{state.moved && <div className="note pending"><Truck size={17} aria-hidden /><span>{t('um_bar', { d: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(state.moved.at)) })} {may('moveBack') && <button type="button" className="link" onClick={() => go({ page: 'settings', tab: 'backup' })}>{t('se_backup')}</button>}</span></div>}{state.card && <PendingCard state={state} />}{ONLINE && state.version !== version && <div className="note pending"><RefreshCw size={17} aria-hidden /><span>{t('lg_version', { v: state.version })} <button type="button" className="link" onClick={() => void flush().then(() => { location.reload() })}>{t('lg_reload')}</button></span></div>}
    <main key={`${route.page}/${route.id ?? ''}`}>
      {!opens(route.page) ? <div className="page"><Empty icon={LockKeyhole} title={t('no_right_t')} body={t('no_right_b')}><Button onClick={() => go({ page: 'home' })}>{t('nav_home')}</Button></Empty></div> : route.page === 'docs' ? <DocList {...p} mode="invoices" onNew={(k) => void create(k)} /> : route.page === 'quotes' ? <DocList {...p} mode="quotes" onNew={(k) => void create(k)} />
        : route.page === 'doc' && route.id !== undefined ? <DocPage {...p} id={route.id} /> : route.page === 'inbox' ? <InboxPage {...p} id={route.id} /> : route.page === 'receipt' ? <ReceiptPage full={route.tab === 'voll'} /> : route.page === 'check' ? <CheckPage {...p} /> : route.page === 'bank' ? <BankPage {...p} tab={route.tab} /> : route.page === 'expenses' ? <ExpensesPage tab={route.tab} /> : route.page === 'profit' ? <ProfitPage go={go} /> : route.page === 'vat' ? <VatPage go={go} /> : route.page === 'contacts' ? <Contacts /> : route.page === 'products' ? <Products state={state} /> : route.page === 'stock' ? <StockPage {...p} /> : route.page === 'labels' ? <LabelsPage state={state} /> : route.page === 'sale' ? <SalePage {...p} tab={route.tab} /> : route.page === 'time' ? <TimesPage {...p} id={route.id} /> : route.page === 'measure' ? <MeasurePage {...p} id={route.id} />
        : route.page === 'shops' ? <ShopsPage {...p} /> : route.page === 'till' ? <TillPage {...p} tab={route.tab} /> : route.page === 'open' ? <OpenItems {...p} /> : route.page === 'recurring' ? <RecurringPage {...p} /> : route.page === 'templates' ? <Templates {...p} /> : route.page === 'export' ? <ExportPage {...p} /> : route.page === 'settings' ? <SettingsPage {...p} tab={route.tab} /> : me?.years ? <AuditHome me={me} state={state} go={go} /> : !may('dashboard') ? <StaffHome state={state} go={go} /> : <Home {...p} onNew={() => void create('invoice')} onOther={() => setPicker(true)} />}
    </main></div>
    <nav className="tabs" aria-label="Neu-Rechnung">{tabs.map(([x, k, I]) => <button key={x} type="button" className={cx(!menu && route.page === x && 'on')} aria-current={route.page === x ? 'page' : undefined} onClick={() => { setMenu(false); go({ page: x }) }}><I size={21} strokeWidth={1.8} aria-hidden />{t(k)}</button>)}<button type="button" className={cx(menu && 'on')} aria-expanded={menu} onClick={() => setMenu(!menu)}><MenuIcon size={21} strokeWidth={1.8} aria-hidden />{t('nav_more')}</button></nav>
    {picker && <KindPicker modules={state.prefs.modules} onClose={() => setPicker(false)} onCreate={(k) => { setPicker(false); void create(k) }} onOpen={(id) => { setPicker(false); go({ page: 'doc', id }) }} />}
  </div>
}
/** `onMe`: Auf dem Server erfährt die Anmeldung, wer hier arbeitet. */
export function Root({ onMe }: { onMe?: (me: Me | undefined) => void }) {
  const [state, set] = useState<AppState>(), [lang, setLang] = useState<Lang>(() => (ONLINE ? firstLang() : 'de')), n = useRef(0)
  const load = useCallback(() => {
    const k = ++n.current
    // Nur die letzte Antwort zählt. Eine ältere könnte nach einem Wechsel noch die vorige Firma nennen.
    api.state().then((s) => { if (k !== n.current) return; showFirm(s.companies.find((c) => c.active)?.id ?? ''); onMe?.(s.me); set(s); if (s.setup || s.me) setLang(s.prefs.uiLanguage) }, () => { if (ONLINE && k === n.current) setTimeout(load, 5000) })
  }, [])
  useEffect(() => { load(); return onChange(load) }, [load])
  const theme = state?.prefs.theme ?? 'system'
  useEffect(() => {
    document.documentElement.lang = lang; if (ONLINE) keepLang(lang)
    const m = matchMedia('(prefers-color-scheme: dark)'), f = () => { document.documentElement.dataset.theme = theme === 'system' ? (m.matches ? 'dark' : 'light') : theme }
    f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f)
  }, [theme, lang])
  if (!state) return null
  // Eine andere Firma ist ein anderes Programm: nichts vom Bildschirm der alten bleibt stehen.
  const firm = state.companies.find((c) => c.active)?.id ?? ''
  return <MeCtx.Provider value={state.me}><LangCtx.Provider value={lang}><ToastHost>{state.setup ? <Shell key={firm} state={state} /> : mayCall(state.me, 'companySave') ? <Wizard key={firm} state={state} lang={lang} setLang={setLang} /> : <Unready state={state} />}</ToastHost></LangCtx.Provider></MeCtx.Provider>
}
/** Die Firma ist angelegt, aber noch nicht eingerichtet. Das kann nur, wer die Einstellungen ändern darf. */
function Unready({ state }: { state: AppState }) {
  const { t } = useT(), toast = useToast(), leave = useSignOut(), others = state.companies.filter((c) => !c.active)
  return <div className="page"><Empty icon={Building2} title={t('lg_unready_t')} body={t('lg_unready_b')}>{others.map((c) => <Button key={c.id} onClick={() => void switchCompany(() => api.companySelect(c.id)).catch(toast.fail)}>{c.name}</Button>)}<Button kind="ghost" icon={LogOut} busy={leave.busy} onClick={leave.go}>{t('lg_out')}</Button>{leave.dialog}</Empty></div>
}
