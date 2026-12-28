import { useRef, useState, type ReactNode } from 'react'
import { Ban, CheckCheck, Copy, ExternalLink, FileCode2, FileSpreadsheet, FileText, Mail, PackageCheck, PlugZap, RefreshCw, ShoppingBag, Square, Undo2, Unplug } from 'lucide-react'
import { byMail, FILE_SHOPS, SHOP_NAMES, SHOPIFY_SCOPES, SHOPS, type ShopId } from '../../shops/order.ts'
import { gambioUrl, isCashPay, STATUS_ROLES } from '../../shops/classic.ts'
import { dec, m2 } from '../../core/calc.ts'
import { landName } from '../../core/tax.ts'
import type { AppState, ShopChange, ShopLink, ShopRefundRow, ShopRow, ShopStart, ShopState } from '../../service/types.ts'
import { api, CallError, changed, pendingSaves } from '../api.ts'
import { Button, DateInput, Drop, Empty, Field, fmtDate, fmtEur, fmtNum, IconButton, Menu, Modal, Num, Page, Segmented, Select, Switch, Text, useBusy, useDebounced, useLoad, useToast } from '../ui.tsx'
import { copyText } from '../clip.ts'
import { PdfView } from '../pdf.tsx'
import { useT, type Key } from '../i18n/index.ts'
import type { Go } from '../app.tsx'

const LINKS = { dashboard: 'https://dev.shopify.com/dashboard/', private: 'https://shopify.dev/docs/apps/launch/protected-customer-data', seller: 'https://sellercentral.amazon.de/', guide: 'https://developer-docs.amazon/sp-api/docs/self-authorization', oss: 'https://www.bzst.de/DE/Unternehmen/Umsatzsteuer/One-Stop-Shop_EU/one_stop_shop_eu_node.html' }
/** Amazon fragt bei der Anmeldung auf Englisch, wofür der Zugang gedacht ist. */
const PURPOSE = 'We sell on Amazon and use a program on our own computer to write the VAT invoices for our own orders. It reads our orders and refunds, creates invoices and credit notes, and uploads the invoices to Amazon (UPLOAD_VAT_INVOICE). The data is stored on our own computer and is used only for invoicing and tax records.'
type Fault = { code: string; detail?: string }
const useFault = () => { const toast = useToast(); return (e: Fault) => toast.text(new CallError(e)) }
const busyRow = (r: ShopRow) => r.refunds.length > 0 || r.state === 'late' || r.delivery === 'failed'

/** Bestellungen aus Onlineshops: Was fertig ist, wird mit einem Klick zur Rechnung. Nur was unklar ist, steht einzeln da. */
export function ShopsPage({ state, go }: { state: AppState; go: Go }) {
  const { t, lang } = useT(), toast = useToast(), fault = useFault(), { busy, run } = useBusy(), halt = useRef(false), { data: s } = useLoad(() => api.shops()), [view, setView] = useState<'todo' | 'done'>('todo'), [q, setQ] = useState(''), find = useDebounced(q, 250)
  const { data: d } = useLoad(async () => ({ view, rows: await api.shopRows(view, view === 'done' ? find : null) }), [view, find]), [off, setOff] = useState<number[]>([]), [step, setStep] = useState<{ n: number; all: number } | null>(null), [form, setForm] = useState<ShopId | 'pick' | null>(null), [ask, setAsk] = useState<{ row: ShopRow; refund: ShopRefundRow } | null>(null), [drop, setDrop] = useState(false), [see, setSee] = useState<ShopRow | null>(null)
  if (!s || !d) return null
  const list = d.view === view ? d.rows : []
  const ready = list.filter((r) => r.state === 'ready' && !r.error), picked = ready.filter((r) => !off.includes(r.id)), look = list.filter((r) => busyRow(r) || r.state === 'check' || r.state === 'draft' || (r.state === 'ready' && r.error)), wait = list.filter((r) => r.state === 'wait')
  const link = (shop: ShopId) => s.links.find((l) => l.shop === shop), sends = (shop: ShopId) => !!link(shop)?.send && (!byMail(shop) || s.mail), many = new Set(list.map((r) => r.shop)).size > 1
  const pull = () => run(async () => { const r = await api.shopSync(); if (r.errors.length) toast.fail(r.errors.map((e) => `${SHOP_NAMES[e.shop]}: ${fault(e)}`).join(' ')); else toast.ok([r.added ? t('os_new', { n: r.added }) : t('os_none_new'), r.billed ? t('os_wrote', { n: r.billed }) : ''].filter(Boolean).join(' ')) })
  /** Schreibt eine nach der anderen, damit man zusehen und anhalten kann. Wird die Firma gewechselt oder das Fenster geschlossen, endet der Durchgang nach der laufenden Rechnung. */
  const bill = (ids: number[], early = false) => run(async () => {
    let done = 0, bad: unknown, end = () => {}
    const over = new Promise<void>((ok) => { end = ok }), stop = () => { halt.current = true; return over }
    halt.current = false; pendingSaves.add(stop)
    try {
      for (const [n, id] of ids.entries()) {
        if (halt.current) break
        setStep({ n: n + 1, all: ids.length })
        // Der Abgleich im Hintergrund kann schneller gewesen sein.
        try { await api.shopBill(id, early); done++ } catch (e) { if ((e as CallError).code !== 'shop_taken') bad = e }
      }
    } finally { pendingSaves.delete(stop); end(); setStep(null); changed() }
    if (bad) toast.fail(ids.length === 1 ? bad : t('os_some', { n: done, d: toast.text(bad) })); else if (done) toast.ok(t('os_wrote', { n: done }))
    // Der Versand läuft weiter, während schon die nächste Arbeit beginnt.
    if (done) void api.shopDeliver().catch(toast.fail)
  })
  const skip = (ids: number[], on = true) => run(async () => { await api.shopSkip(ids, on); toast.ok(t(on ? 'os_skipped' : 'os_back', { n: ids.length })) }), open = (id: number) => run(async () => go({ page: 'doc', id: await api.shopDraft(id) }))
  const file = (l: { bytes: Uint8Array }[]) => void run(async () => { const sum = { added: 0, known: 0 }; for (const f of l) { const r = await api.shopFile(f.bytes); sum.added += r.added; sum.known += r.known } setDrop(false); setView('todo'); toast.ok(t('os_file_done', { n: sum.added, k: sum.known })) })
  const refund = (row: ShopRow, x: ShopRefundRow, gross?: string) => run(async () => { setAsk(null); const r = await api.shopRefund(row.id, x.ref, gross); toast.ok(t('os_refund_done', { n: r.number })); if (r.mail) toast.fail(fault(r.mail)) })
  const none = !s.links.length && !s.any, rest = SHOPS.filter((x) => !link(x))
  if (none || form) return <Page title={t('nav_shops')}>{form === 'pick' ? <div className="connect wide"><h2>{t('os_pick')}</h2><PickShop list={rest} onPick={setForm} /><div><Button onClick={() => setForm(null)}>{t('cancel')}</Button></div></div> : form ? <Connect shop={form} onClose={() => setForm(null)} onDone={() => { setForm(null); void pull() }} onFile={() => { setForm(null); setDrop(true) }} />
    : <><Empty icon={ShoppingBag} title={t('os_empty_t')} body={t('os_empty_b')}><PickShop list={SHOPS} onPick={setForm} /></Empty>{drop && <Drop title={t('os_drop_t')} body={t('os_drop_b')} accept=".txt,.csv,.tsv" onFiles={file} />}</>}</Page>
  const cells = (r: ShopRow) => <><td className="tight"><b>{r.number}</b><small>{many && `${SHOP_NAMES[r.shop]}, `}{fmtDate(r.date)}</small></td><td className="shop-who">{r.buyer || <span className="muted">{t('os_no_name')}</span>}<small>{[r.land !== 'DE' && landName(r.land, lang), r.items > 1 && t('os_items', { n: r.items })].filter(Boolean).join(', ')}</small></td><td className="num tight"><b>{r.currency === 'EUR' ? fmtEur(r.gross) : `${fmtNum(r.gross, 2, 2)} ${r.currency}`}</b><small>{t(r.paid ? 'os_paid' : 'os_unpaid')}</small></td></>
  const why = (r: ShopRow) => { const d = r.detail ?? ''; return t(`ow_${r.why!}`, { d: /^[A-Z]{2}$/.test(d) ? landName(d, lang) : r.why === 'sum' ? fmtEur(d) : d.replace('.', ',') }) }
  const total = picked.reduce((x, r) => x.plus(r.gross), dec(0)), mails = picked.length > 0 && picked.every((r) => sends(r.shop))
  return <Page title={t('nav_shops')} actions={<>{s.links.length > 0 && <Button icon={RefreshCw} busy={busy && !step} disabled={busy} onClick={() => void pull()}>{t('os_pull')}</Button>}{(rest.length > 0 || link('amazon')!.blind) && <Menu label={t('more')} items={[...(rest.length ? [{ label: t('os_pick'), call: 'shopConnect' as const, icon: PlugZap, onClick: () => setForm('pick') }] : []), { label: t('os_file'), icon: FileSpreadsheet, onClick: () => setDrop(true) }]} />}
    {view === 'todo' && ready.length > 0 && <Button kind="primary" icon={CheckCheck} disabled={busy || !picked.length} onClick={() => void bill([...picked].reverse().map((r) => r.id))}>{picked.length === 1 ? t(mails ? 'os_bill_one_send' : 'os_bill_one') : t(mails ? 'os_bill_send' : 'os_bill', { n: picked.length })}</Button>}</>}>
    {s.links.map((l) => <LinkNotes key={l.shop} l={l} go={go} />)}
    {s.links.some((l) => l.send && byMail(l.shop)) && !s.mail && <div className="note"><Mail size={17} aria-hidden /><span>{t('os_no_mail')} <button type="button" className="link" onClick={() => go({ page: 'settings', tab: 'mail' })}>{t('os_no_mail_go')}</button></span></div>}
    {drop && <Drop title={t('os_drop_t')} body={t('os_drop_b')} accept=".txt,.csv,.tsv" onFiles={file} />}
    {step && <div className="note" role="status"><FileText size={17} aria-hidden /><span>{t('os_step', step)}</span><Button small icon={Square} onClick={() => { halt.current = true }}>{t('os_stop')}</Button></div>}
    <div className="toolbar"><Segmented label={t('status')} value={view} onChange={setView} options={[{ value: 'todo', label: t('os_todo') }, { value: 'done', label: t('os_done') }]} />{view === 'done' && <Text className="search" type="search" placeholder={t('search')} aria-label={t('search')} value={q} onChange={setQ} />}</div>
    {view === 'todo' ? <>
      {!list.length && <Empty icon={PackageCheck} title={t('os_clear_t')} body={t('os_clear_b')} />}
      {look.length > 0 && <section><h2 className="sub">{t('os_look', { n: look.length })}</h2><div className="table-wrap"><table className="table bank"><tbody>{look.map((r) => <tr key={r.id}>{cells(r)}<td>
        {r.refunds.map((x) => <div key={x.ref} className="shop-todo"><span>{t(x.guess ? 'os_refund_guess' : x.less ? 'os_less' : 'os_refund', { a: fmtEur(x.gross), d: fmtDate(x.at), n: r.docNumber ?? '' })}</span><span className="row-actions">{x.draft === null ? <><Button small kind="primary" disabled={busy} onClick={() => (x.guess ? setAsk({ row: r, refund: x }) : void refund(r, x))}>{t('os_refund_go')}</Button>{!x.guess && <Button small kind="ghost" disabled={busy} onClick={() => void run(async () => go({ page: 'doc', id: await api.shopRefundDraft(r.id, x.ref) }))}>{t('os_edit')}</Button>}<IconButton icon={Ban} label={t('os_refund_skip')} disabled={busy} onClick={() => void run(() => api.shopRefundSkip(r.id, x.ref))} /></> : <Button small onClick={() => go({ page: 'doc', id: x.draft! })}>{t('os_draft')}</Button>}</span></div>)}
        {r.state === 'late' && <div className="shop-todo"><span>{r.more ? t('os_more', { n: r.docNumber ?? '', a: fmtEur(r.more) }) : t('os_late', { n: r.docNumber ?? '' })}</span><span className="row-actions"><Button small onClick={() => go({ page: 'doc', id: r.docId! })}>{t('os_open_doc')}</Button><Button small kind="ghost" onClick={() => void run(() => api.shopSettled(r.id))}>{t('os_settled')}</Button></span></div>}
        {r.delivery === 'failed' && <div className="shop-todo"><span>{t(r.shop === 'amazon' ? 'os_upload_bad' : 'os_mail_bad', { n: r.docNumber ?? '' })} {r.deliveryError && fault(r.deliveryError)}</span><span className="row-actions">{r.deliveryError?.code !== 'shop_vcs' && <Button small disabled={busy} onClick={() => void run(() => api.shopSend(r.id))}>{t('os_again')}</Button>}<Button small kind={r.deliveryError?.code === 'shop_vcs' ? 'plain' : 'ghost'} onClick={() => go({ page: 'doc', id: r.docId! })}>{t('os_open_doc')}</Button><Button small kind="ghost" onClick={() => void run(() => api.shopSettled(r.id))}>{t('os_settled')}</Button></span></div>}
        {['check', 'ready', 'draft'].includes(r.state) && <div className="shop-todo"><span>{r.state === 'draft' ? t(r.off === 'gone' ? 'os_gone' : 'os_has_draft') : r.why ? why(r) : r.error && fault(r.error)}</span><span className="row-actions">{r.state === 'draft' ? <Button small onClick={() => go({ page: 'doc', id: r.docId! })}>{t('os_draft')}</Button> : <>{r.why === 'oss' && <Button call="companySave" small kind="primary" disabled={busy} onClick={() => void run(async () => { await api.prefsSave({ oss: true }); toast.ok(t('os_oss_ok')) })}>{t('os_oss_go')}</Button>}{r.why !== 'currency' && r.why !== 'cash' && <Button small kind={r.why === 'oss' ? 'ghost' : 'plain'} disabled={busy} onClick={() => void open(r.id)}>{t('os_edit')}</Button>}<IconButton icon={Ban} label={t('os_skip')} disabled={busy} onClick={() => void skip([r.id])} /></>}</span></div>}
      </td></tr>)}</tbody></table></div></section>}
      {ready.length > 0 && <section><h2 className="sub">{t('os_ready', { n: ready.length })}</h2>{ready.some((r) => r.guessed) && <p className="muted shop-hint">{t('os_guess')}</p>}<div className="table-wrap"><table className="table bank"><thead><tr><th className="check"><input type="checkbox" aria-label={t('os_all')} checked={picked.length === ready.length} onChange={(e) => setOff(e.target.checked ? [] : ready.map((r) => r.id))} /></th><th>{t('os_order')}</th><th>{t('partner')}</th><th className="num">{t('amount')}</th><th>{t('os_shipped')}</th><th /></tr></thead><tbody>
        {ready.map((r) => <tr key={r.id}><td className="check"><input type="checkbox" aria-label={r.number} checked={!off.includes(r.id)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== r.id) : [...off, r.id])} /></td>{cells(r)}<td className="tight">{r.guessed === null ? r.sent && fmtDate(r.sent) : <SentDay r={r} />}</td><td className="tight"><span className="row-actions"><Button small kind="ghost" disabled={busy} onClick={() => setSee(r)}>{t('os_view')}</Button><IconButton icon={Ban} label={t('os_skip')} disabled={busy} onClick={() => void skip([r.id])} /></span></td></tr>)}
      </tbody></table></div><div className="shop-foot"><span className="muted">{t('os_picked', { n: picked.length, d: fmtEur(m2(total)) })}</span>{picked.length > 1 && <button type="button" className="link" disabled={busy} onClick={() => void skip(picked.map((r) => r.id))}>{t('os_skip_n', { n: picked.length })}</button>}</div></section>}
      {list.length > 0 && !look.length && !ready.length && s.links.length > 0 && <p className="muted shop-clear"><CheckCheck size={18} aria-hidden /> {t('os_clear')}</p>}
      {wait.length > 0 && <details className="more"><summary>{t('os_wait', { n: wait.length })}</summary><p className="muted">{t('os_wait_h')}</p><div className="table-wrap"><table className="table bank"><tbody>{wait.map((r) => <tr key={r.id}>{cells(r)}<td>{r.why && why(r)}</td><td className="tight"><span className="row-actions">{!r.why && <Button small disabled={busy} onClick={() => void bill([r.id], true)}>{t('os_early')}</Button>}<IconButton icon={Ban} label={t('os_skip')} disabled={busy} onClick={() => void skip([r.id])} /></span></td></tr>)}</tbody></table></div></details>}
    </> : !list.length ? <p className="muted">{t('os_nothing')}</p> : <div className="table-wrap"><table className="table bank"><thead><tr><th>{t('os_order')}</th><th>{t('partner')}</th><th className="num">{t('amount')}</th><th>{t('status')}</th><th /></tr></thead><tbody>
      {list.map((r) => <tr key={r.id}>{cells(r)}<td>{r.docNumber ? <button type="button" className="link" onClick={() => go({ page: 'doc', id: r.docId! })}>{r.docNumber}</button> : t(r.off === 'test' ? 'os_s_test' : r.off === 'theirs' ? 'os_s_theirs' : r.state === 'cancelled' ? 'os_s_cancelled' : 'os_s_skipped')}{(r.voided || r.delivery) && <small>{t(r.voided ? 'os_void' : (`os_d_${r.delivery}_${byMail(r.shop) ? 'mail' : 'amazon'}` as Key))}</small>}</td>
        <td className="tight"><span className="row-actions">{r.state === 'skipped' && !r.off && <Button small icon={Undo2} disabled={busy} onClick={() => void skip([r.id], false)}>{t('os_unskip')}</Button>}{r.state === 'billed' && r.shop === 'amazon' && !r.delivery && !r.voided && link('amazon') && <Button small disabled={busy} onClick={() => void run(() => api.shopSend(r.id))}>{t('os_upload')}</Button>}</span></td></tr>)}
    </tbody></table></div>}
    {state.prefs.oss && <OssReport />}
    {see && <ViewDialog row={see} busy={busy} onClose={() => setSee(null)} onEdit={() => void open(see.id)} onBill={() => { setSee(null); void bill([see.id]) }} />}
    {ask && <GuessDialog {...ask} busy={busy} onClose={() => setAsk(null)} onOk={(g) => void refund(ask.row, ask.refund, g)} />}
  </Page>
}
function ViewDialog({ row, busy, onClose, onEdit, onBill }: { row: ShopRow; busy: boolean; onClose: () => void; onEdit: () => void; onBill: () => void }) {
  const { t } = useT(), toast = useToast(), { data, error } = useLoad(async () => api.docPreview(await api.shopView(row.id)), [row.id], true)
  return <Modal wide title={`${t('os_order')} ${row.number}`} onClose={onClose} footer={<><Button className="left" onClick={onEdit} disabled={busy}>{t('os_edit')}</Button><Button onClick={onClose}>{t('close')}</Button><Button kind="primary" busy={busy} disabled={!data} onClick={onBill}>{t('os_bill_one')}</Button></>}>{error ? <p>{toast.text(error)}</p> : <div className="shop-view"><PdfView bytes={data} /></div>}</Modal>
}
function GuessDialog({ row, refund, busy, onClose, onOk }: { row: ShopRow; refund: ShopRefundRow; busy: boolean; onClose: () => void; onOk: (gross: string) => void }) {
  const { t } = useT(), [v, set] = useState(refund.gross), bad = !(Number(v) > 0) || Number(v) > Number(row.gross)
  return <Modal title={t('os_guess_t')} onClose={onClose} footer={<><Button onClick={onClose}>{t('cancel')}</Button><Button kind="primary" busy={busy} disabled={bad} onClick={() => onOk(v)}>{t('os_refund_go')}</Button></>}>
    <p>{t('os_guess_b', { n: row.number })}</p><Field label={t('os_guess_l')} error={Number(v) > Number(row.gross) ? t('os_guess_max', { d: fmtEur(row.gross) }) : undefined}>{(id) => <Num id={id} min={2} max={2} value={v} onChange={set} />}</Field>
  </Modal>
}
/** Was an der Verbindung hakt und wie es weitergeht */
function LinkNotes({ l, go }: { l: ShopLink; go: Go }) {
  const { t } = useT(), toast = useToast(), fault = useFault(), renew = l.error && !['shop_offline', 'shop_busy', 'shop_reply'].includes(l.error.code)
  return <>
    {l.error && <div className="note warn" role="status"><Unplug size={17} aria-hidden /><span>{SHOP_NAMES[l.shop]}: {fault(l.error)} {renew && <button type="button" className="link" onClick={() => go({ page: 'settings', tab: 'shops' })}>{t('os_fix')}</button>}</span></div>}
    {!l.error && l.hold && <div className="note warn" role="status"><Mail size={17} aria-hidden /><span>{t(byMail(l.shop) ? 'os_hold_mail' : 'os_hold_amazon')} {fault(l.hold)} <button type="button" className="link" onClick={() => go({ page: 'settings', tab: byMail(l.shop) ? 'mail' : 'shops' })}>{t(byMail(l.shop) ? 'os_no_mail_go' : 'os_fix')}</button></span></div>}
    {!l.error && l.blind && <div className="note warn"><Ban size={17} aria-hidden /><span>{t(l.shop === 'shopify' ? 'os_blind_shopify' : 'os_blind_amazon')} <button type="button" className="link" onClick={() => void api.openExternal(l.shop === 'shopify' ? LINKS.dashboard : LINKS.seller).catch(toast.fail)}>{t(l.shop === 'shopify' ? 'os_blind_go' : 'os_seller')}</button></span></div>}
  </>
}
function OssReport() {
  const { t, lang } = useT(), { run } = useBusy(), d = new Date(), last = d.getFullYear() * 4 + Math.floor(d.getMonth() / 3), [at, set] = useState(String(last - 1)), y = Math.floor(Number(at) / 4), quarter = Number(at) % 4 + 1, { data } = useLoad(() => api.oss(y, quarter), [at])
  return <details className="more"><summary>{t('os_oss_t')}</summary><p className="muted">{t('os_oss_b')}</p>
    <div className="toolbar"><Select className="auto" aria-label={t('os_quarter')} value={at} onChange={set} options={Array.from({ length: 9 }, (_, i) => last - i).map((n) => ({ value: String(n), label: `${t('os_quarter')} ${n % 4 + 1}/${Math.floor(n / 4)}` }))} /><Button icon={FileSpreadsheet} disabled={!data?.length} onClick={() => void run(() => api.ossSave(y, quarter))}>{t('os_csv')}</Button><Button kind="ghost" icon={ExternalLink} onClick={() => void run(() => api.openExternal(LINKS.oss))}>{t('os_oss_site')}</Button></div>
    {data && !data.length && <p>{t('os_oss_none')}</p>}
    {!!data?.length && <div className="table-wrap"><table className="table small"><thead><tr><th>{t('c_country')}</th><th className="num">{t('os_rate')}</th><th className="num">{t('net')}</th><th className="num">{t('tax')}</th></tr></thead><tbody>{data.map((r) => <tr key={`${r.country}${r.rate}${r.fixes}`}><td>{landName(r.country, lang)}{r.fixes && <small>{t('os_fixes', { d: r.fixes.replace(/^(\d+)-Q(\d)$/, '$2/$1') })}</small>}</td><td className="num">{fmtNum(r.rate, 0, 2)} %</td><td className="num">{fmtEur(r.net)}</td><td className="num">{fmtEur(r.tax)}</td></tr>)}</tbody></table></div>}
  </details>
}

// ---- Verbinden ----
export function CopyText({ value, children, prose }: { value: string; children?: ReactNode; /** Ein ganzer Text statt eines Codes */ prose?: boolean }) {
  const { t } = useT(), toast = useToast(), { run } = useBusy()
  return <div className={prose ? 'copy prose' : 'copy'}><code>{children ?? value}</code><Button small icon={Copy} onClick={() => void run(async () => { await copyText(value); toast.ok(t('ti_copied')) })}>{t('copy')}</Button></div>
}
const Secret = ({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) => <input id={id} className="input" type="password" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} />
/** Der Versandtag aus einem Bericht, der ihn nicht nennt. Gespeichert wird beim Verlassen des Feldes. */
function SentDay({ r }: { r: ShopRow }) {
  const { t } = useT(), toast = useToast(), [day, set] = useState(r.sent ?? '')
  const save = () => { if (day === r.sent) return; void api.shopSent(r.id, day).catch((e) => { set(r.sent ?? ''); toast.fail(e) }) }
  return <DateInput className={r.guessed ? 'sent-day guessed' : 'sent-day'} aria-label={t('os_shipped')} min={r.date} value={day} onChange={set} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
}
/** Welcher Shop soll verbunden werden? */
function PickShop({ list, onPick }: { list: readonly ShopId[]; onPick: (shop: ShopId) => void }) {
  const { t } = useT()
  return <div className="shop-pick">{list.map((x) => <button key={x} type="button" className="choice" onClick={() => onPick(x)}><b>{SHOP_NAMES[x]}</b><small>{t(`os_way_${x === 'gambio' || x === 'shopify' || x === 'amazon' ? x : 'file'}`)}</small></button>)}</div>
}
/** Führt Schritt für Schritt durch die Seiten des Anbieters. Getippt wird fast nichts, nur kopiert. */
function Connect({ shop, old, onClose, onDone, onFile }: { shop: ShopId; /** Nur der Zugang wird erneuert */ old?: ShopLink; onClose: () => void; onDone: () => void; onFile?: () => void }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), [x, set] = useState({ address: old?.address ?? '', id: old?.client ?? '', secret: '', refresh: '' }), [start, setStart] = useState<ShopStart>('today'), [who, setWho] = useState<'me' | 'amazon'>('me'), [saved, setSaved] = useState<string | null>(null), go = (url: string) => void run(() => api.openExternal(url))
  const send = (e: React.FormEvent) => { e.preventDefault(); void run(async () => { await api.shopConnect({ shop, ...x, start }); toast.ok(t('os_linked', { n: SHOP_NAMES[shop] })); onDone() }) }
  const last = (fields: ReactNode, ok: boolean) => <form className="grid" style={{ maxWidth: 460 }} onSubmit={send}>{fields}
    {!old && <Field label={t('os_from')} hint={t('os_from_h')}>{() => <Segmented<ShopStart> label={t('os_from')} value={start} onChange={setStart} options={(['today', 'month', 'days60'] as const).map((v) => ({ value: v, label: t(`os_from_${v}`) }))} />}</Field>}
    <div className="actions"><Button kind="primary" type="submit" icon={PlugZap} busy={busy} disabled={!ok}>{t('ti_connect')}</Button><Button disabled={busy} onClick={onClose}>{t('cancel')}</Button></div></form>
  if (shop === 'shopify') return <div className="connect wide"><h2>{t('os_with', { n: 'Shopify' })}</h2><p className="muted">{t('os_sf_h')}</p><ol className="steps">
    <li><b>{t('os_sf_1')}</b><p>{t('os_sf_1b')}</p><CopyText value="Neu-Rechnung" /><div><Button icon={ExternalLink} onClick={() => go(LINKS.dashboard)}>{t('os_sf_open')}</Button></div></li>
    <li><b>{t('os_sf_2')}</b><p>{t('os_sf_2b')}</p><CopyText value={SHOPIFY_SCOPES.join(',')} /></li>
    <li><b>{t('os_sf_3')}</b><p>{t('os_sf_3b')}</p></li>
    <li><b>{t('os_sf_4')}</b><p>{t('os_sf_4b')}</p>{last(<><Field label={t('os_sf_shop')} hint={t('os_sf_shop_h')}>{(id) => <Text id={id} placeholder="mein-shop.myshopify.com" value={x.address} onChange={(address) => set({ ...x, address })} />}</Field><Field label="Client ID">{(id) => <Text id={id} value={x.id} onChange={(v) => set({ ...x, id: v })} />}</Field><Field label="Client secret">{(id) => <Secret id={id} value={x.secret} onChange={(secret) => set({ ...x, secret })} />}</Field></>, !!(x.address.trim() && x.id.trim() && x.secret.trim()))}</li>
  </ol></div>
  if (shop === 'gambio') return <div className="connect wide"><h2>{t('os_with', { n: 'Gambio' })}</h2><p className="muted">{t('os_gx_h')}</p><ol className="steps">
    <li><b>{t('os_gx_1')}</b><p>{t('os_gx_1b')}</p></li>
    <li><b>{t('os_gx_2')}</b><p>{t('os_gx_2b')}</p>{last(<><Field label="API-Token">{(id) => <Secret id={id} value={x.secret} onChange={(secret) => set({ ...x, secret, address: x.address || (gambioUrl(secret) ?? '') })} />}</Field><Field label={t('os_sf_shop')} hint={t('os_url_h')}>{(id) => <Text id={id} placeholder="www.mein-shop.de" value={x.address} onChange={(address) => set({ ...x, address })} />}</Field></>, !!(x.address.trim() && x.secret.trim()))}</li>
  </ol></div>
  if (FILE_SHOPS.includes(shop)) return <div className="connect wide"><h2>{t('os_with', { n: SHOP_NAMES[shop] })}</h2><p className="muted">{t('os_fl_h')}</p><ol className="steps">
    <li><b>{t('os_fl_1')}</b><p>{t('os_fl_1b')}</p><div className="actions"><Button kind={saved ? 'plain' : 'primary'} icon={FileCode2} busy={busy} onClick={() => void run(async () => { const f = await api.shopLinkFile(shop); if (f.path) setSaved(f.name) })}>{t('os_fl_save')}</Button>{saved && <span className="muted">{t('os_fl_saved', { n: saved })}</span>}</div></li>
    <li><b>{t('os_fl_2')}</b><p>{t('os_fl_2b')}</p></li>
    <li><b>{t('os_fl_3')}</b><p>{t('os_fl_3b')}</p>{last(<Field label={t('os_sf_shop')} hint={t('os_url_h')}>{(id) => <Text id={id} placeholder="www.mein-shop.de" value={x.address} onChange={(address) => set({ ...x, address })} />}</Field>, !!x.address.trim())}</li>
  </ol></div>
  return <div className="connect wide"><h2>{t('os_with', { n: 'Amazon' })}</h2>
    {!old && <Field label={t('os_az_who')}>{() => <Segmented label={t('os_az_who')} value={who} onChange={setWho} options={[{ value: 'me', label: t('os_az_me') }, { value: 'amazon', label: t('os_az_them') }]} />}</Field>}
    {who === 'amazon' ? <><div className="note"><FileText size={17} aria-hidden /><span>{t('os_az_them_b')}</span></div><div><Button onClick={onClose}>{t('back')}</Button></div></> : <>
      {onFile && <section className="set flat"><header><h3>{t('os_az_file')}</h3><p>{t('os_az_file_b')}</p></header><div className="actions"><Button icon={FileSpreadsheet} onClick={onFile}>{t('os_file')}</Button><Button kind="ghost" icon={ExternalLink} onClick={() => go(LINKS.seller)}>{t('os_seller')}</Button></div></section>}
      <h3>{t('os_az_api')}</h3><p className="muted">{t('os_az_api_b')}</p><ol className="steps">
        <li><b>{t('os_az_1')}</b><p>{t('os_az_1b')}</p><CopyText value={PURPOSE} /><p className="muted">{t('os_az_rules')}</p><div className="actions"><Button icon={ExternalLink} onClick={() => go(LINKS.seller)}>{t('os_seller')}</Button><Button kind="ghost" icon={ExternalLink} onClick={() => go(LINKS.guide)}>{t('os_az_guide')}</Button></div></li>
        <li><b>{t('os_az_2')}</b><p>{t('os_az_2b')}</p></li>
        <li><b>{t('os_az_3')}</b><p>{t('os_az_3b')}</p>{last(<><Field label="Client ID (LWA)">{(id) => <Text id={id} placeholder="amzn1.application-oa2-client…" value={x.id} onChange={(v) => set({ ...x, id: v })} />}</Field><Field label="Client secret">{(id) => <Secret id={id} value={x.secret} onChange={(secret) => set({ ...x, secret })} />}</Field><Field label="Refresh token">{(id) => <Secret id={id} value={x.refresh} onChange={(refresh) => set({ ...x, refresh })} />}</Field></>, !!(x.id.trim() && x.secret.trim() && x.refresh.trim()))}</li>
      </ol></>}
  </div>
}

// ---- Einstellungen ----
export function ShopsTab({ state, go }: { state: AppState; go: Go }) {
  const { t } = useT(), toast = useToast(), { data: s } = useLoad(() => api.shops()), { run } = useBusy(), [form, setForm] = useState<ShopId | null>(null)
  if (!s) return null
  const linked = SHOPS.filter((x) => s.links.some((l) => l.shop === x)), rest = SHOPS.filter((x) => !linked.includes(x))
  return <div>
    {linked.map((shop) => <ShopSection key={shop} shop={shop} s={s} small={!!state.company?.smallBusiness} go={go} />)}
    {rest.length > 0 && <section className="set"><header><h2>{t('os_pick')}</h2><p>{t('os_pick_h')}</p></header><div>{form ? <Connect shop={form} onClose={() => setForm(null)} onDone={() => { setForm(null); go({ page: 'shops' }); void api.shopSync().catch(toast.fail) }} onFile={() => go({ page: 'shops' })} /> : <PickShop list={rest} onPick={setForm} />}</div></section>}
    <section className="set"><header><h2>{t('os_oss')}</h2><p>{t('os_oss_h')}</p></header><div><Switch checked={state.prefs.oss} onChange={(oss) => void run(() => api.prefsSave({ oss }))} label={t('os_oss_on')} hint={t('os_oss_on_h')} /><p className="muted">{t('os_store')}</p></div></section>
  </div>
}
/** Was die Status und Zahlungsarten des Shops bedeuten. Vorbelegt nach ihrem Namen. */
function Meanings({ l, busy, set }: { l: ShopLink; busy: boolean; set: (x: ShopChange) => void }) {
  const { t } = useT(), blank = l.missing.includes('sent'), pays = l.pays?.filter((q) => !isCashPay(q.id)) ?? []
  return <details className="more" open={blank || undefined}><summary>{t('os_mean')}</summary>
    {blank && <div className="note warn"><PackageCheck size={17} aria-hidden /><span>{t('os_mean_sent')}</span></div>}
    <p className="muted">{t('os_mean_h')}</p><div className="shop-mean">{l.statuses?.map((s) => <label key={s.id}><span>{s.name}</span><Select value={s.role} disabled={busy} onChange={(role) => set({ roles: { [s.id]: role as (typeof STATUS_ROLES)[number] } })} options={STATUS_ROLES.map((v) => ({ value: v, label: t(`os_r_${v}`) }))} /></label>)}</div>
    {pays.length > 0 && <><p className="muted">{t('os_pays_h')}</p><div className="shop-mean">{pays.map((q) => <label key={q.id}><span>{q.name || q.id}</span><Select value={q.later ? 'later' : 'before'} disabled={busy} onChange={(v) => set({ later: { [q.id]: v === 'later' } })} options={[{ value: 'before', label: t('os_p_before') }, { value: 'later', label: t('os_p_later') }]} /></label>)}</div></>}
  </details>
}
function ShopSection({ shop, s, small, go }: { shop: ShopId; s: ShopState; small: boolean; go: Go }) {
  const { t, locale } = useT(), toast = useToast(), { busy, run } = useBusy(), l = s.links.find((x) => x.shop === shop), name = SHOP_NAMES[shop], [open, setOpen] = useState(false), [off, setOff] = useState(false), set = (x: ShopChange) => void run(() => api.shopSet(shop, x))
  const at = l?.lastOk && new Date(l.lastOk).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
  if (!l) return null
  return <section className="set"><header><h2>{name}</h2><p>{t(shop === 'shopify' ? 'os_shopify_h' : shop === 'amazon' ? 'os_amazon_h' : 'os_status_h')}</p></header><div>
    {open ? <Connect shop={shop} old={l} onClose={() => setOpen(false)} onDone={() => { setOpen(false); go({ page: 'shops' }); void api.shopSync().catch(toast.fail) }} /> : <>
      <div className="device"><ShoppingBag size={20} aria-hidden /><div><b>{l.name}</b><small className="muted">{t('os_since', { d: fmtDate(l.from) })}{at && `. ${t('os_last', { d: at })}`}</small></div></div>
      <LinkNotes l={l} go={() => setOpen(true)} />
      {l.missing.length > 0 && !l.error && !l.statuses && <p className="muted">{shop === 'amazon' ? t('os_no_finance') : t('os_missing', { d: l.missing.join(', ') })}</p>}
      <Switch checked={l.send} onChange={(send) => set({ send })} label={t(byMail(shop) ? 'os_send_mail' : 'os_send_amazon')} hint={t(byMail(shop) ? 'os_send_mail_h' : 'os_send_amazon_h')} />
      <Switch checked={l.auto} onChange={(auto) => set({ auto })} label={t('os_auto')} hint={t('os_auto_h')} />
      {l.statuses && <Meanings l={l} busy={busy} set={set} />}
      <div className="actions">{shop === 'shopify' && l.missing.indexOf('read_products') < 0 && <Button busy={busy} onClick={() => void run(async () => { const r = await api.shopProducts(); toast.ok(t('os_products_done', { n: r.added, k: r.known })) })}>{t('os_products')}</Button>}<Button disabled={busy} onClick={() => setOpen(true)}>{t('os_renew')}</Button><Button kind="ghost" icon={Unplug} disabled={busy} onClick={() => setOff(true)}>{t('dv_off')}</Button></div>
      {shop === 'shopify' && <p className="muted">{t(small ? 'os_products_ku' : 'os_products_h')}</p>}
    </>}
    {off && <Modal title={t('os_off_t', { n: name })} onClose={() => setOff(false)} footer={<><Button onClick={() => setOff(false)}>{t('cancel')}</Button><Button kind="danger" busy={busy} onClick={() => void run(async () => { await api.shopOff(shop); setOff(false) })}>{t('dv_off')}</Button></>}><p>{t('os_off_b')}{FILE_SHOPS.includes(shop) && ` ${t('os_off_file')}`}</p></Modal>}
  </div></section>
}
