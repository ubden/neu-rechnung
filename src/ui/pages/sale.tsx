import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Ban, Banknote, CircleCheck, CreditCard, FileDown, FileText, Mail, Minus, Plus, Printer, QrCode, Settings2, Trash2, Undo2 } from 'lucide-react'
import type { AppState, CardOp, Contact, ProductRow, SaleResult } from '../../service/types.ts'
import type { SaleInput } from '../../service/sale.ts'
import { dec, localToday, m2, plain, r2 } from '../../core/calc.ts'
import { byCode, shelf } from '../../core/goods.ts'
import { notes } from '../../core/till.ts'
import { unitLabel } from '../../core/units.ts'
import { api, onChange } from '../api.ts'
import { CardDialog, MOVING } from '../card.tsx'
import { usePrint } from '../print.tsx'
import { ProductScan, qtyOf, useScanner } from '../scan.tsx'
import { Badge, Button, Combo, cx, DateInput, Empty, Field, fmtDate, fmtEur, fmtNum, IconButton, Modal, Num, Page, Segmented, Switch, Text, useBusy, useLoad, useToast } from '../ui.tsx'
import { useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'
import { ReceiptPrefs } from './devices.tsx'
import { ContactDialog, ProductDialog } from './masterdata.tsx'
import { SendDialog } from './send.tsx'
import { CashDialog } from './till.tsx'

interface Row { key: number; productId?: number; name: string; qty: string; unit: string; price: string; own?: string; discountPct?: string }
interface Cart { firm: string; rows: Row[]; contact?: Contact; discountPct?: string; /** Läuft dafür gerade eine Zahlung am Kartengerät, darf der Korb nicht noch einmal verkauft werden. */ op?: number }
/** Der Warenkorb überlebt einen Blick auf andere Seiten, aber keinen Wechsel der Firma. */
let kept: Cart | null = null, keys = 0

export function SalePage({ state, go, tab }: { state: AppState; go: Go; tab?: string }) {
  return tab === 'tag' ? <Day state={state} go={go} /> : <Till state={state} go={go} />
}
function Till({ state, go }: { state: AppState; go: Go }) {
  const { t, lang } = useT(), { busy, run } = useBusy(), firm = state.companies.find((c) => c.active)?.id ?? '', scan = useRef<HTMLInputElement>(null)
  const [cart, setCart] = useState<Cart>(() => (kept?.firm === firm ? kept : { firm, rows: [] })), [group, setGroup] = useState(''), [open, setOpen] = useState<number | null>(null), [dlg, setDlg] = useState<null | 'cash' | 'card' | 'terminal' | 'setup' | 'free' | { op: CardOp } | { done: SaleResult; giro: boolean } | { product: string } | { contact: string }>(null), [more, setMore] = useState(!!cart.contact || !!cart.discountPct)
  useEffect(() => { kept = cart }, [cart])
  const { data: products } = useLoad(() => api.products()), { data: top } = useLoad(() => api.saleTop()), { data: contacts } = useLoad(() => api.contacts())
  const tiles = useMemo(() => { const rank = new Map((top ?? []).map((id, i) => [id, i])); return [...(products ?? [])].sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999) || a.name.localeCompare(b.name, 'de')) }, [products, top])
  const groups = [...new Set(tiles.map((p) => p.group).filter((g): g is string => !!g))].sort((a, b) => a.localeCompare(b, 'de')), shown = tiles.filter((p) => !group || p.group === group).slice(0, 80)
  const rows = (f: (l: Row[]) => Row[]) => setCart((c) => ({ ...c, rows: f(c.rows) })), put = (key: number, x: Partial<Row>) => rows((l) => l.map((r) => (r.key === key ? { ...r, ...x } : r)))
  const add = (p: ProductRow) => { rows((l) => { const same = l.find((r) => r.productId === p.id && !r.own && !r.discountPct); return same ? l.map((r) => (r === same ? { ...r, qty: plain(dec(r.qty).plus(1)) } : r)) : [...l, { key: ++keys, productId: p.id, name: p.name, qty: '1', unit: p.unit, price: shelf(p) }] }); scan.current?.focus() }
  const step = (r: Row, by: number) => { const q = dec(r.qty).plus(by); if (q.lte(0)) rows((l) => l.filter((x) => x.key !== r.key)); else put(r.key, { qty: plain(q) }) }
  const input: SaleInput = { pay: 'card', contactId: cart.contact?.id, discountPct: cart.discountPct, lines: cart.rows.map((r) => ({ productId: r.productId, name: r.productId ? undefined : r.name, qty: r.qty || '0', gross: r.own ?? (r.productId ? undefined : r.price), discountPct: r.discountPct })) }
  const { data: sum } = useLoad(() => (cart.rows.length ? api.saleTotals(input) : Promise.resolve(undefined)), [JSON.stringify(input)]), total = cart.rows.length && sum ? sum.gross : '0.00', need = !!sum?.needsCustomer && !!cart.rows.length, ready = dec(total).gt(0) && !need && cart.rows.every((r) => r.name.trim())
  const sell = (pay: SaleInput['pay'], given?: string) => run(async () => { const done = await api.sell({ ...input, pay, given }); setCart({ firm, rows: [] }); setMore(false); setOpen(null); setDlg({ done, giro: pay === 'giro' }) })
  // Mit dem ersten Artikel beginnt der Vorgang bei der TSE. Darauf wartet hier niemand.
  const till = state.till === 'ready', filled = !!cart.rows.length, was = useRef<SaleInput | null>(null)
  useEffect(() => { if (!till) return; if (filled) void api.tillStart().catch(() => undefined); else if (was.current) void api.tillClear(was.current).catch(() => undefined) }, [till, filled])
  useEffect(() => { was.current = filled ? input : null })
  const pay = () => setDlg(state.card ? 'terminal' : 'card'), carded = (o: CardOp) => { setCart({ firm, rows: [] }); setMore(false); setOpen(null); setDlg(o.sale ? { done: o.sale, giro: false } : null) }
  // Solange der Ausgang einer Kartenzahlung offen ist, bleibt der Korb stehen und lässt sich nicht noch einmal verkaufen.
  const free = () => setCart((c) => ({ ...c, op: undefined })), left = (o: CardOp | null) => { if (!o || o.state === 'failed') free(); setDlg(null) }
  const back = useRef(!!cart.op), look = (then?: () => void, show = !!then) => void api.cardOp(cart.op!).then((o) => { if (o.state === 'done') { if (then) carded(o); else { setCart({ firm, rows: [] }); setMore(false) } } else if (o.state === 'failed') { free(); then?.() } else if (then || (show && MOVING.has(o.state))) setDlg({ op: o }) }, () => undefined)
  // Wer während der Zahlung auf einer anderen Seite war, sieht sie hier wieder.
  useEffect(() => { if (!cart.op || dlg) return; look(undefined, back.current); back.current = false; return onChange(() => look()) }, [cart.op, !dlg])
  const guard = (f: () => void) => () => { if (cart.op) look(f); else f() }
  const next = () => { setDlg(null); setTimeout(() => scan.current?.focus(), 0) }
  useEffect(() => { const f = (e: KeyboardEvent) => { if (dlg || busy || !ready) return; if (e.key === 'F7' && till) { e.preventDefault(); guard(() => setDlg('cash'))() } else if (e.key === 'F8') { e.preventDefault(); guard(pay)() } else if (e.key === 'F9' && state.company!.iban) { e.preventDefault(); guard(() => void sell('giro'))() } }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f) })
  useScanner(dlg === 'card' || dlg === 'cash' || dlg === 'terminal', () => undefined)
  if (!products) return null
  return <div className="till">
    <div className="till-goods">
      <header className="ed-head"><h1>{t('nav_sale')}</h1><span className="actions" style={{ marginLeft: 'auto' }}><Button small kind="ghost" onClick={() => go({ page: 'sale', tab: 'tag' })}>{t('sa_day')}</Button><IconButton icon={Settings2} label={t('sa_setup')} onClick={() => setDlg('setup')} /></span></header>
      <div className="till-find"><ProductScan big right="price" products={products} inputRef={scan} autoFocus onPick={add} onUnknown={(x) => setDlg({ product: x })} /><Button onClick={() => setDlg('free')}>{t('sa_free')}</Button></div>
      {groups.length > 0 && <div className="checks"><button type="button" className={cx('chip', !group && 'on')} onClick={() => setGroup('')}>{t('all')}</button>{groups.map((g) => <button key={g} type="button" className={cx('chip', group === g && 'on')} onClick={() => setGroup(g === group ? '' : g)}>{g}</button>)}</div>}
      {products.length ? <div className="tiles">{shown.map((p) => <button key={p.id} type="button" onClick={() => add(p)}><b>{p.name}</b><span className="num">{fmtEur(shelf(p))}{p.unit !== 'C62' && ` / ${unitLabel(p.unit, lang)}`}</span>{p.onHand !== undefined && <small className={cx(dec(p.onHand).lte(0) && 'low')}>{t('sk_have')}: {qtyOf(p.onHand, p.unit, lang)}</small>}</button>)}</div> : <Empty title={t('p_empty_t')} body={t('sa_empty_b')} />}
    </div>
    <aside className="till-cart">
      <div className="till-rows">{!cart.rows.length && <p className="muted">{t('sa_cart_empty')}</p>}{cart.rows.map((r, i) => <div key={r.key} className="till-row">
        <div className="till-line"><button type="button" className="till-name" aria-expanded={open === r.key} onClick={() => setOpen(open === r.key ? null : r.key)}><b>{r.name || t('sa_free')}</b><small>{fmtEur(r.own ?? r.price)}{r.unit !== 'C62' && ` / ${unitLabel(r.unit, lang)}`}{r.discountPct && `, −${fmtNum(r.discountPct, 0, 2)} %`}</small></button><span className="num">{fmtEur(m2(r2(dec(r.qty).times(dec(r.own ?? r.price)).times(dec('100').minus(dec(r.discountPct))).div(100))))}</span></div>
        <div className="till-qty"><IconButton icon={r.qty === '1' ? Trash2 : Minus} label={t(r.qty === '1' ? 'remove' : 'sa_less')} onClick={() => step(r, -1)} /><Num aria-label={`${t('ed_qty')} ${r.name}`} max={3} value={r.qty} onChange={(v) => put(r.key, { qty: v })} onKeyDown={(e) => { if (e.key === 'Enter') scan.current?.focus() }} /><IconButton icon={Plus} label={t('sa_more')} onClick={() => step(r, 1)} /></div>
        {open === r.key && <div className="grid g2 till-edit"><Field label={t('sa_price')}>{(id) => <Num id={id} min={2} max={2} value={r.own ?? r.price} onChange={(v) => put(r.key, r.productId ? { own: v && m2(dec(v)) !== r.price ? m2(dec(v)) : undefined } : { price: m2(dec(v)) })} />}</Field><Field label={t('ed_discount')}>{(id) => <Num id={id} max={2} value={r.discountPct} onChange={(v) => put(r.key, { discountPct: v && v !== '0' ? v : undefined })} />}</Field></div>}
      </div>)}</div>
      <div className="till-pay">
        {(more || need || cart.contact) && <>{cart.contact ? <div className="till-who"><span>{cart.contact.name}</span><IconButton icon={Trash2} label={t('remove')} onClick={() => setCart({ ...cart, contact: undefined })} /></div> : <Combo value="" bad={need} aria-label={t('ed_find_customer')} placeholder={t('ed_find_customer')} options={(contacts ?? []).map((c) => ({ key: String(c.id), label: c.name, sub: [c.zip, c.city].filter(Boolean).join(' '), item: c }))} onPick={(contact) => setCart({ ...cart, contact })} onCreate={(name) => setDlg({ contact: name })} />}{need && <p className="msg warn">{t('sa_need')}</p>}
          {more && <Field label={t('sa_discount')} optional>{(id) => <Num id={id} max={2} value={cart.discountPct} onChange={(v) => setCart({ ...cart, discountPct: v && v !== '0' ? v : undefined })} />}</Field>}</>}
        {!more && !!cart.rows.length && <div className="link-row"><button type="button" className="link" onClick={() => setMore(true)}>{t(need || cart.contact ? 'ed_docdiscount' : 'sa_who')}</button><button type="button" className="link" onClick={() => { setCart({ firm, rows: [] }); scan.current?.focus() }}>{t('sa_clear')}</button></div>}
        <div className="till-sum"><span>{t('total')}<small>{sum && !!cart.rows.length && sum.groups.filter((g) => Number(g.rate) > 0).map((g) => t('sa_vat', { r: fmtNum(g.rate, 0, 2), d: fmtEur(g.tax) })).join(', ')}</small></span><b className="num">{fmtEur(total)}</b></div>
        {till && <Button kind="primary" className="big" icon={Banknote} busy={busy} disabled={!ready} title="F7" onClick={guard(() => setDlg('cash'))}>{t('sa_cash')}</Button>}
        <Button kind={till ? 'plain' : 'primary'} className="big" icon={CreditCard} busy={busy && !till} disabled={!ready || busy} title="F8" onClick={guard(pay)}>{t('sa_card')}</Button>
        {state.till === 'setup' && <button type="button" className="link" onClick={() => go({ page: 'till' })}>{t('sa_till_setup')}</button>}
        <div className="till-two"><Button icon={QrCode} disabled={!ready || busy || !state.company!.iban} title={state.company!.iban ? 'F9' : t('sa_no_iban')} onClick={guard(() => void sell('giro'))}>{t('sa_giro')}</Button><Button icon={FileText} disabled={!ready || busy} onClick={guard(() => void sell('invoice'))}>{t('sa_invoice')}</Button></div>
      </div>
    </aside>
    {dlg === 'card' && <Modal title={t('sa_card')} onClose={() => setDlg(null)} footer={<><Button disabled={busy} onClick={() => setDlg(null)}>{t('cancel')}</Button><Button kind="primary" icon={CircleCheck} busy={busy} onClick={() => void sell('card')}>{t('sa_card_ok')}</Button></>}><p>{t('sa_card_b')}</p><p className="huge num">{fmtEur(total)}</p>{!state.card && <div><button type="button" className="link" onClick={() => go({ page: 'settings', tab: 'devices' })}>{t('sa_card_connect')}</button></div>}</Modal>}
    {dlg === 'terminal' && <CardDialog input={{ kind: 'sale', sale: input }} state={state} onStart={(op) => setCart((c) => ({ ...c, op }))} onDone={carded} onClose={left} other={{ label: t('sa_card_hand'), run: () => { free(); setDlg('card') } }} />}
    {dlg && typeof dlg === 'object' && 'op' in dlg && <CardDialog op={dlg.op} state={state} onDone={carded} onClose={left} />}
    {dlg === 'cash' && <CashDialog total={total} notes={notes(total)} busy={busy} onClose={() => setDlg(null)} onPay={(given) => void sell('cash', given)} />}
    {dlg === 'free' && <FreeDialog onClose={next} onAdd={(name, price) => { rows((l) => [...l, { key: ++keys, name, qty: '1', unit: 'C62', price }]); next() }} />}
    {dlg === 'setup' && <SetupDialog state={state} go={go} onClose={next} />}
    {dlg && typeof dlg === 'object' && 'done' in dlg && <DoneDialog r={dlg.done} giro={dlg.giro} state={state} go={go} onClose={next} onScan={(code) => { const p = byCode(products, code); if (p) { next(); add(p) } else setDlg({ product: code }) }} />}
    {dlg && typeof dlg === 'object' && 'product' in dlg && <ProductDialog initial={/^\d{8,14}$/.test(dlg.product) ? { gtin: dlg.product } : { name: dlg.product }} state={state} onClose={next} onSaved={(p) => { add(p); next() }} />}
    {dlg && typeof dlg === 'object' && 'contact' in dlg && <ContactDialog compact initial={{ name: dlg.contact }} onClose={() => setDlg(null)} onSaved={(contact) => { setCart({ ...cart, contact }); setDlg(null) }} />}
  </div>
}
function FreeDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (name: string, price: string) => void }) {
  const { t } = useT(), [name, setName] = useState(''), [price, setPrice] = useState('')
  return <Modal title={t('sa_free')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" disabled={!name.trim() || !dec(price).gt(0)} onClick={() => onAdd(name.trim(), m2(dec(price)))}>{t('sa_put')}</Button></>}>
    <div className="grid g3"><Field label={t('ed_line_name')} className="span2">{(id) => <Text id={id} value={name} onChange={setName} />}</Field><Field label={t('sa_price')}>{(id) => <Num id={id} min={2} max={2} value={price} onChange={setPrice} />}</Field></div>
  </Modal>
}
function SetupDialog({ state, go, onClose }: { state: AppState; go: Go; onClose: () => void }) {
  const { t } = useT()
  return <Modal title={t('sa_setup')} onClose={onClose} footer={<Button kind="primary" onClick={onClose}>{t('close')}</Button>}>
    <ReceiptPrefs state={state} />
    {!state.till && <p className="muted">{t('sa_nocash')}</p>}
    <div><button type="button" className="link" onClick={() => go({ page: 'settings', tab: 'devices' })}>{t('sa_devices')}</button></div>
  </Modal>
}
/** Nach dem Verkauf: GiroCode zeigen, Beleg geben, nächster Kunde. */
function DoneDialog({ r, giro, state, go, onClose, onScan }: { r: SaleResult; giro?: boolean; state: AppState; go: Go; onClose: () => void; /** Der nächste Kunde ist schon dran */ onScan?: (code: string) => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), [x, set] = useState(r), [mail, setMail] = useState(false), use = x.paper === 'a4' ? 'documents' : 'receipts', printer = usePrint(state.prefs.printers[use]), wait = !!giro && !x.paid && !!x.qr, [asked, setAsked] = useState(false), show = wait && !asked, auto = useRef(false), undo = useCancel(state, () => { toast.ok(t('sa_cancelled', { n: x.number })); onClose() })
  const print = (choose?: boolean) => void printer.print((name) => api.docPrint(x.artifactId, use, name), choose)
  useEffect(() => { if (!show && state.prefs.receiptPrint && !auto.current) { auto.current = true; print() } }, [show])
  useScanner(!mail && !printer.dialog, (code) => { if (!show && !busy) onScan?.(code) })
  if (mail) return <SendDialog refTo={{ docId: x.id }} onClose={() => setMail(false)} go={go} />
  return <Modal title={`${x.number}`} onClose={onClose} footer={show ? <><Button className="left danger" kind="ghost" disabled={busy} onClick={() => void run(async () => { await api.saleCancel(x.id); toast.ok(t('sa_cancelled', { n: x.number })); onClose() })}>{t('sa_giro_no')}</Button><Button disabled={busy} onClick={() => setAsked(true)}>{t('sa_giro_later')}</Button><Button kind="primary" icon={CircleCheck} busy={busy} onClick={() => void run(async () => set(await api.salePaid(x.id)))}>{t('sa_giro_ok')}</Button></> : <Button kind="primary" onClick={onClose}>{t(onScan ? 'sa_next' : 'close')}</Button>}>
    {show ? <div className="giro"><svg viewBox={`-4 -4 ${x.qr!.size + 8} ${x.qr!.size + 8}`} role="img" aria-label="GiroCode" shapeRendering="crispEdges"><rect x="-4" y="-4" width={x.qr!.size + 8} height={x.qr!.size + 8} fill="#fff" /><path d={x.qr!.path} fill="#000" /></svg><div><p className="huge num">{fmtEur(x.gross)}</p><p>{t('sa_giro_b')}</p></div></div>
      : <>{x.change ? <><p>{t('sa_change')}</p><p className="huge num plus">{fmtEur(x.change)}</p><p className="muted">{t('total')} {fmtEur(x.gross)}</p></> : <><p className={cx('huge num', x.paid && 'plus')}>{fmtEur(x.gross)}</p><p>{t(x.kind === 'credit_note' ? 'sa_back_done' : x.paid ? 'sa_paid' : 'sa_open')}</p></>}{x.outage && <p className="msg warn">{t('ti_unsigned_b')}</p>}{x.drawer === false && <p className="msg warn">{t('sa_drawer')}</p>}
        <div className="actions"><Button icon={Printer} busy={printer.busy} onClick={() => print()}>{t('act_print')}</Button><Button icon={Mail} onClick={() => setMail(true)}>{t('act_send')}</Button><Button icon={FileDown} onClick={() => void run(async () => { const p = await api.artifactSave(x.artifactId); if (p) toast.ok(t('file_saved', { p })) })}>{t('act_pdf')}</Button>{state.till === 'ready' && x.kind !== 'credit_note' && !wait && <Button kind="ghost" icon={Ban} disabled={busy} onClick={() => void run(() => undo.go(x.id))}>{t('act_cancel')}</Button>}</div></>}
    {undo.dialog}
    {printer.dialog}
  </Modal>
}
/** Storniert einen Verkauf. Wurde mit Karte bezahlt, gibt das Kartengerät den Betrag gleich mit zurück. */
export function useCancel(state: AppState, onDone: (id: number) => void): { go: (id: number) => Promise<void>; dialog: ReactNode } {
  const { t } = useT(), [id, set] = useState<number | null>(null)
  const go = async (doc: number) => { const l = state.card ? await api.saleLines(doc) : null; if (l?.card && l.paid && l.pay === 'card') set(doc); else onDone(await api.saleCancel(doc)) }
  return { go, dialog: id !== null && <CardDialog input={{ kind: 'cancel', docId: id }} state={state} onDone={(o) => { set(null); onDone(o.docId!) }} onClose={() => set(null)} other={{ label: t('cd_by_hand'), run: () => { set(null); void api.saleCancel(id).then(onDone) } }} /> }
}
function Day({ state, go }: { state: AppState; go: Go }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), [date, setDate] = useState(localToday()), [back, setBack] = useState<number | null>(null), [done, setDone] = useState<SaleResult | null>(null), { data: d } = useLoad(() => api.saleDay(date), [date])
  return <Page title={t('sa_day_t')} actions={<><DateInput aria-label={t('date')} className="auto" value={date} onChange={(v) => v && setDate(v)} />{state.card === 'zvt' && state.till !== 'ready' && <Button busy={busy} icon={CreditCard} onClick={() => void run(async () => { if (await api.cardClose()) toast.ok(t('cd_closed')); else toast.fail(t('e_card_open')) })}>{t('cd_close')}</Button>}<Button icon={ArrowLeft} onClick={() => go({ page: 'sale' })}>{t('nav_sale')}</Button></>}>
    {d && !d.sales.length ? <Empty icon={CreditCard} title={t('sa_none_t')} body={t('sa_none_b')} /> : d && <><div className={cx('stats', !state.till && dec(d.cash).eq(0) && 'three')}><div className="stat"><span>{t('total')}</span><b>{fmtEur(d.total)}</b><span>{t('sa_count', { n: d.sales.length })}</span></div>{(state.till || !dec(d.cash).eq(0)) && <div className="stat"><span>{t('sa_cash')}</span><b>{fmtEur(d.cash)}</b><span>{t('sa_cash_h')}</span></div>}<div className="stat"><span>{t('sa_cards')}</span><b>{fmtEur(d.card)}</b><span>{t('sa_cards_h')}</span></div><div className="stat"><span>{t('sa_unpaid')}</span><b>{fmtEur(d.open)}</b><span>{t('sa_unpaid_h')}</span></div></div>
      <div className="table-wrap"><table className="table"><thead><tr><th>{t('number')}</th><th>{t('ed_customer')}</th><th>{t('ed_payment')}</th><th>{t('status')}</th><th className="num">{t('total')}</th><th /></tr></thead><tbody>{d.sales.map((s) => <tr key={s.id} className="go" tabIndex={0} onClick={() => go({ page: 'doc', id: s.id })} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) go({ page: 'doc', id: s.id }) }}><td><b>{s.number}</b>{s.kind !== 'small' && <small>{t(`k_${s.kind}` as Key)}</small>}</td><td>{s.partner}</td><td>{t(s.payment === 'card' ? 'sa_card' : s.payment === 'cash' ? 'sa_cash' : 'pay_transfer')}</td><td><Badge status={s.payStatus} /></td><td className="num tight">{fmtEur(s.gross)}</td><td className="tight">{['small', 'invoice'].includes(s.kind) && !['cancelled', 'corrected'].includes(s.payStatus) && <Button small kind="ghost" icon={Undo2} onClick={(e) => { e.stopPropagation(); setBack(s.id) }}>{t('sa_return')}</Button>}</td></tr>)}</tbody></table></div></>}
    {back !== null && <ReturnDialog id={back} state={state} onClose={() => setBack(null)} onDone={(r) => { setBack(null); setDone(r) }} />}
    {done && <DoneDialog r={done} state={state} go={go} onClose={() => setDone(null)} />}
  </Page>
}
/** Rückgabe: Menge je Position wählen. Das Programm schreibt die Rechnungskorrektur und bucht Ware und Geld. */
export function ReturnDialog({ id, state, onClose, onDone }: { id: number; state: AppState; onClose: () => void; onDone: (r: SaleResult) => void }) {
  const { t, lang } = useT(), { busy, run } = useBusy(), { data: d } = useLoad(() => api.saleLines(id), [id]), [n, set] = useState<Record<string, string>>({}), [restock, setRestock] = useState(true), [refund, setRefund] = useState(true), [how, setHow] = useState<'cash' | 'card' | 'later' | null>(null), [device, setDevice] = useState(false)
  if (!d) return null
  const way = how ?? (d.pay === 'card' ? 'card' : 'cash'), terminal = !!state.card && !!d.card && d.paid && (d.till ? way === 'card' : d.pay === 'card' && refund)
  const paid = d.paid, stock = state.prefs.modules.includes('stock'), lines = d.lines.filter((l) => dec(l.qty).gt(0)), items = lines.map((l) => ({ line: l.id, qty: n[l.id] || '0' })).filter((x) => dec(x.qty).gt(0)), all = lines.every((l) => dec(n[l.id]).eq(dec(l.qty)))
  const book = async () => onDone(await api.saleReturn(id, items, { restock: stock && restock, refund: paid && (d.till ? way !== 'later' : refund), how: way === 'later' ? null : way }))
  if (device) return <CardDialog input={{ kind: 'return', docId: id, items, restock: stock && restock }} state={state} onDone={(o) => onDone(o.sale!)} onClose={() => setDevice(false)} other={{ label: t('cd_by_hand'), run: () => { setDevice(false); void run(book) } }} />
  return <Modal title={`${t('sa_return')}, ${d.number}`} onClose={onClose} footer={<><Button className="left" kind="ghost" onClick={() => set(all ? {} : Object.fromEntries(lines.map((l) => [l.id, l.qty])))}>{t(all ? 'none' : 'sa_all_back')}</Button><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={!items.length} onClick={() => (terminal ? setDevice(true) : void run(book))}>{t(terminal ? 'sa_return_card' : 'sa_return_go')}</Button></>}>
    <p>{t(lines.length ? 'sa_return_b' : 'sa_return_none', { d: fmtDate(d.date) })}</p>
    {!!lines.length && <div className="table-wrap"><table className="table small"><tbody>{lines.map((l) => <tr key={l.id}><td><b>{l.name}</b><small>{qtyOf(l.sold, l.unit, lang)}, {fmtEur(l.gross)}{l.qty !== l.sold && `. ${t('sa_left', { d: qtyOf(l.qty, l.unit, lang) })}`}</small></td><td className="tight"><span className="qty"><IconButton icon={Minus} label={t('sa_less')} disabled={!dec(n[l.id]).gt(0)} onClick={() => set({ ...n, [l.id]: plain(dec(n[l.id]).minus(1).lt(0) ? dec(0) : dec(n[l.id]).minus(1)) })} /><Num aria-label={`${t('ed_qty')} ${l.name}`} max={3} value={n[l.id] ?? '0'} onChange={(v) => set({ ...n, [l.id]: v && dec(v).gt(dec(l.qty)) ? l.qty : v })} /><IconButton icon={Plus} label={t('sa_more')} disabled={dec(n[l.id]).gte(dec(l.qty))} onClick={() => set({ ...n, [l.id]: plain(dec(n[l.id]).plus(1).gt(dec(l.qty)) ? dec(l.qty) : dec(n[l.id]).plus(1)) })} /></span></td></tr>)}</tbody></table></div>}
    {stock && <Switch checked={restock} onChange={setRestock} label={t('sa_restock')} hint={t('sa_restock_h')} />}
    {paid && d.till && <Field label={t('sa_how')} hint={way === 'card' ? t(terminal ? 'sa_refund_term' : 'sa_refund_card') : way === 'later' ? t('sa_refund_bank') : undefined}>{() => <Segmented label={t('sa_how')} value={way} onChange={setHow} options={[{ value: 'cash', label: t('sa_cash') }, { value: 'card', label: t('sa_card') }, { value: 'later', label: t('sa_how_later') }]} />}</Field>}
    {paid && !d.till && <Switch checked={refund} onChange={setRefund} label={t('sa_refund')} hint={t(d.pay !== 'card' ? 'sa_refund_bank' : terminal ? 'sa_refund_term' : 'sa_refund_card')} />}
  </Modal>
}
