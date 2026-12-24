import { useEffect, useRef, useState } from 'react'
import { Ban, CircleCheck, CreditCard, Printer, RefreshCw, TriangleAlert } from 'lucide-react'
import type { AppState, CardInput, CardOp } from '../service/types.ts'
import { dec, m2 } from '../core/calc.ts'
import { api, CallError, changed, onChange } from './api.ts'
import { usePrint } from './print.tsx'
import { Button, cx, fmtEur, Modal, useBusy, useToast } from './ui.tsx'
import { isKey, useT } from './i18n/index.ts'

export const MOVING: ReadonlySet<CardOp['state']> = new Set(['run', 'check', 'book'])
/** Hier liegt es an der Karte. Den Betrag von Hand einzutippen hilft dann nicht. */
const CUSTOMER = new Set(['declined', 'canceled', 'unreadable', 'expired', 'pin', 'unsupported', 'limit', 'small', 'reversed'])
/** Offene Fenster zum Kartengerät. Solange eines offen ist, schweigt der Hinweis in der Kopfzeile. */
let shown = 0
/** Fragt so lange nach, bis der Vorgang steht oder eine Entscheidung braucht. */
function usePoll(op: CardOp | null, set: (o: CardOp) => void, ms: number): void {
  useEffect(() => { if (!op || !MOVING.has(op.state)) return; const t = setTimeout(() => { void api.cardOp(op.id).then(set, () => set({ ...op })) }, ms); return () => clearTimeout(t) }, [op])
}

/** Zahlung am Kartengerät. Der Betrag geht von selbst hin, dieses Fenster zeigt nur, was gerade passiert. */
export function CardDialog({ input, op: from, state, onStart, onDone, onClose, other }: { input?: CardInput; op?: CardOp; state: AppState; onStart?: (id: number) => void; onDone: (op: CardOp) => void; /** Ist der Vorgang noch offen, kommt er mit. */ onClose: (op: CardOp | null) => void; /** Ausweg, wenn es am Gerät nicht klappt */ other?: { label: string; run: () => void } }) {
  const { t } = useT(), toast = useToast(), { busy, run } = useBusy(), [op, set] = useState<CardOp | null>(from ?? null), [error, setError] = useState<unknown>(null), once = useRef(false), told = useRef(false), /** Hier selbst abgebrochen, das muss niemand noch einmal wegklicken. */ ended = useRef(false), printer = usePrint(state.prefs.printers.receipts)
  const begin = () => { setError(null); set(null); ended.current = false; api.cardStart(input!).then((o) => { onStart?.(o.id); set(o) }, setError) }
  useEffect(() => { shown++; return () => { shown--; changed() } }, [])
  useEffect(() => { if (once.current) return; once.current = true; if (!from) begin() }, [])
  usePoll(op, set, 350)
  useEffect(() => { if (op?.state === 'failed' && op.reason === 'canceled' && ended.current) onClose(op) }, [op])
  const signed = () => { if (op) onDone(op) }, slip = () => void printer.print((name) => api.cardSlipPrint(op!.id, true, name))
  useEffect(() => { if (op?.state !== 'done' || told.current) return; told.current = true; if (!op.sign) onDone(op); else if (state.prefs.printers.receipts) slip() }, [op])
  const s = error ? 'error' : op?.state ?? 'run', amount = op ? fmtEur(m2(dec(op.amount).abs())) : '', back = !!op && op.amount.startsWith('-'), answer = (ok: boolean) => void run(async () => { const o = await api.cardAnswer(op!.id, ok); if (o.state === 'failed' && !input) onClose(o); else set(o) })
  const why = (r: string | null) => { const k = `cf_${r ?? 'declined'}`; return isKey(k) ? t(k) : toast.text(new CallError({ code: r ?? 'unexpected' })) }
  const close = () => { if (s === 'run' || s === 'book') { if (op?.stop) { ended.current = true; void api.cardStop(op.id).then(set, toast.fail) } return } onClose(op) }
  const again = <Button kind="primary" icon={RefreshCw} onClick={begin}>{t('cd_again')}</Button>, way = other && (s === 'error' || back || !CUSTOMER.has(op?.reason ?? '')) && <Button className="left" kind="ghost" onClick={other.run}>{other.label}</Button>
  return <Modal title={t(back ? 'cd_back_t' : 'cd_t')} onClose={close} footer={
    s === 'run' ? <Button icon={Ban} disabled={!op?.stop} onClick={close}>{t('cancel')}</Button>
      : s === 'ask' ? <><Button className="left" icon={RefreshCw} busy={busy} onClick={() => void run(async () => set(await api.cardCheck(op!.id)))}>{t('cd_check')}</Button><Button disabled={busy} onClick={() => answer(false)}>{t('cd_no')}</Button><Button kind="primary" icon={CircleCheck} disabled={busy} onClick={() => answer(true)}>{t('cd_yes')}</Button></>
        : s === 'stuck' ? <><Button className="left" kind="ghost" disabled={busy} onClick={() => answer(false)}>{t('cd_given')}</Button><Button kind="primary" icon={RefreshCw} busy={busy} onClick={() => answer(true)}>{t('cd_book')}</Button></>
          : s === 'failed' || s === 'error' ? <>{way}<Button onClick={() => onClose(op)}>{t('close')}</Button>{input && again}</>
            : s === 'done' && op?.sign ? <><Button icon={Printer} busy={printer.busy} onClick={slip}>{t('cd_sign_print')}</Button><Button kind="primary" onClick={signed}>{t('next')}</Button></> : undefined}>
    {amount && <p className="huge num">{amount}</p>}
    <div className={cx('card-step', (s === 'failed' || s === 'error') && 'bad', (s === 'ask' || s === 'stuck') && 'warn', s === 'done' && 'good')} role="status" aria-live="polite">
      {s === 'failed' || s === 'error' || s === 'ask' || s === 'stuck' ? <TriangleAlert size={26} aria-hidden /> : s === 'done' ? <CircleCheck size={26} aria-hidden /> : <CreditCard size={26} className="pulse" aria-hidden />}
      <div>{s === 'run' ? <b>{t(`cs_${op?.step ?? 'connect'}`)}</b>
        : s === 'check' ? <><b>{t('cd_checking')}</b><p>{t('cd_checking_b')}</p></>
          : s === 'book' ? <b>{t('cd_booking')}</b>
            : s === 'ask' ? <><b>{t('cd_ask')}</b><p>{t(back ? 'cd_ask_back' : 'cd_ask_b')}</p></>
              : s === 'stuck' ? <><b>{t('cd_stuck')}</b><p>{why(op!.reason)} {t('cd_stuck_b')}</p></>
                : s === 'error' ? <><b>{t('cd_failed')}</b><p>{toast.text(error)}</p></>
                  : s === 'failed' ? <><b>{t(back ? 'cd_failed_back' : 'cd_failed')}</b><p>{why(op!.reason)}</p></>
                    : <><b>{t('cd_paid')}</b><p>{t('cd_sign')}</p></>}</div>
    </div>
    {printer.dialog}
  </Modal>
}

/** Hinweis über allen Seiten, wenn eine Kartenzahlung ohne Ergebnis blieb, etwa nach einem Absturz. */
export function PendingCard({ state }: { state: AppState }) {
  const { t } = useT(), toast = useToast(), [op, set] = useState<CardOp | null>(null), [open, setOpen] = useState<CardOp | null>(null), tried = useRef(0)
  const load = () => { if (shown) { set(null); return } void api.cardPending().then((o) => { if (shown) return; set(o); if (o?.state === 'ask' && tried.current !== o.id) { tried.current = o.id; void api.cardCheck(o.id).then(set, () => undefined) } }, () => undefined) }
  useEffect(() => { load(); return onChange(load) }, [])
  usePoll(open || shown ? null : op, (o) => { if (shown) { set(null); return } set(o); if (o.state === 'done' || o.state === 'failed') tell(o) }, 700)
  const tell = (o: CardOp) => { set(null); if (o.state === 'done') toast.ok(t('cd_late', { d: fmtEur(m2(dec(o.amount).abs())) })); else if (o.state === 'failed') toast.ok(t('cd_late_no')); changed() }
  const d = op && fmtEur(m2(dec(op.amount).abs()))
  return <>{op && d && !shown && <div className={cx('note pending', op.state === 'ask' || op.state === 'stuck' ? 'warn' : '')} role="status"><CreditCard size={17} aria-hidden /><span>{t(op.state === 'ask' ? 'cd_open' : op.state === 'stuck' ? 'cd_open_book' : 'cd_open_wait', { d })}</span>{!MOVING.has(op.state) && <Button small onClick={() => setOpen(op)}>{t('cd_solve')}</Button>}</div>}
    {open && <CardDialog op={open} state={state} onDone={(o) => { setOpen(null); tell(o) }} onClose={(o) => { setOpen(null); if (o?.state === 'failed') tell(o) }} />}</>
}
