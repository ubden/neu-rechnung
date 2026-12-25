import type { DocData, Party } from '../core/types.ts'
import { dec, localToday, m2, r2 } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import { fmtDate } from '../core/format.ts'
import { sha256 } from '../db/db.ts'
import { renderPdf, type DunningInfo } from '../pdf/render.ts'
import { payeeOf } from './accounts.ts'
import type { App } from './app.ts'

export interface DunningInput { docIds: number[]; level: 1 | 2 | 3; date: string; newDue: string; withInterest: boolean; fee: string; text?: string }
const TITLES = ['', 'Zahlungserinnerung', '1. Mahnung', '2. Mahnung und letzte Zahlungsaufforderung']
const TEXTS = ['',
  'Guten Tag,\n\nsicher haben Sie es nur übersehen: Für die folgenden Rechnungen konnten wir noch keinen vollständigen Zahlungseingang feststellen. Bitte überweisen Sie den offenen Betrag bis zum {DATUM}. Falls sich Ihre Zahlung mit diesem Schreiben überschneidet, betrachten Sie es bitte als gegenstandslos.',
  'Guten Tag,\n\ntrotz unserer Zahlungserinnerung sind die folgenden Rechnungen noch offen. Bitte zahlen Sie den Gesamtbetrag bis spätestens {DATUM}.',
  'Guten Tag,\n\ndie folgenden Rechnungen sind trotz mehrfacher Aufforderung noch nicht bezahlt. Wir fordern Sie letztmalig auf, den Gesamtbetrag bis zum {DATUM} zu zahlen. Danach behalten wir uns vor, ohne weitere Ankündigung rechtliche Schritte einzuleiten.',
]
const days = (a: string, b: string) => Math.max(0, Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000))

function prepare(app: App, i: DunningInput): { info: DunningInfo; partner: Party; data: DocData } {
  if (!i.docIds.length || ![1, 2, 3].includes(i.level)) throw new AppError('dunning_empty')
  const list = app.listDocs({ status: 'final' }).filter((d) => i.docIds.includes(d.id))
  if (list.length !== i.docIds.length || list.some((d) => !['open', 'overdue', 'partial'].includes(d.payStatus) || d.kind === 'self_billing')) throw new AppError('dunning_not_open')
  if (new Set(list.map((d) => d.partner)).size > 1) throw new AppError('dunning_partners')
  const base = app.getDoc(list[0].id).data, partner = base.partner
  let interest = dec(0)
  if (i.withInterest) {
    const rate = app.prefs().baseRate
    if (rate === '') throw new AppError('base_rate_missing')
    // § 288 BGB: 9 Prozentpunkte über dem Basiszinssatz, bei Verbrauchern 5
    const pct = dec(rate).plus(partner.isPrivate ? 5 : 9)
    for (const d of list) if (d.dueDate) interest = interest.plus(r2(dec(d.open).times(pct).div(100).times(days(d.dueDate, i.date)).div(365)))
  }
  const open = list.reduce((s, d) => s.plus(dec(d.open)), dec(0)), fee = r2(dec(i.fee))
  const info: DunningInfo = {
    level: i.level, title: TITLES[i.level], interest: m2(interest), fee: m2(fee), total: m2(open.plus(interest).plus(fee)), newDue: i.newDue,
    text: (i.text?.trim() || TEXTS[i.level]).replaceAll('{DATUM}', fmtDate(i.newDue)),
    items: list.sort((a, b) => a.date.localeCompare(b.date)).map((d) => ({ number: d.number!, date: d.date, dueDate: d.dueDate ?? '', gross: d.gross, paid: m2(dec(d.gross).minus(dec(d.open))), open: d.open })),
  }
  return { info, partner, data: { ...base, kind: 'invoice', date: i.date, lines: [], preceding: undefined, intro: undefined, closing: undefined, skonto: undefined, shipping: undefined, docDiscountPct: undefined, payment: 'transfer' } }
}
export async function previewDunning(app: App, i: DunningInput): Promise<Uint8Array> {
  const { info, data } = prepare(app, i)
  return renderPdf({ data, company: payeeOf(app, i.docIds[0]), number: 'ENTWURF', template: app.template(app.prefs().defaultTemplate), fontsDir: app.opt.fontsDir, draft: true, dunning: info })
}
export function createDunning(app: App, i: DunningInput): Promise<number> {
  return app.lock(async () => {
    const { info, partner, data } = prepare(app, i)
    const num = app.peekNumber('dunning', i.date)
    const bytes = await renderPdf({ data, company: payeeOf(app, i.docIds[0]), number: num.number, template: app.template(app.prefs().defaultTemplate), fontsDir: app.opt.fontsDir, dunning: info })
    return app.db.tx(() => {
      app.takeNumber(num)
      const id = app.db.run('INSERT INTO dunnings (number, level, date, new_due, partner, doc_ids, total, sha256, bytes, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)', num.number, i.level, i.date, i.newDue, partner.name, JSON.stringify(i.docIds), info.total, sha256(bytes), bytes, new Date().toISOString())
      app.db.audit('dunning', 'dunning', id, { number: num.number, level: i.level, docs: i.docIds, total: info.total })
      return id
    })
  })
}
export const listDunnings = (app: App) => app.db.all<{ id: number; number: string; level: number; date: string; new_due: string; partner: string; doc_ids: string; total: string }>('SELECT id, number, level, date, new_due, partner, doc_ids, total FROM dunnings ORDER BY id DESC')
export function dunningFile(app: App, id: number) {
  const d = app.db.get<{ number: string; date: string; level: number; bytes: Uint8Array; doc_ids: string; partner: string; total: string }>('SELECT number, date, level, bytes, doc_ids, partner, total FROM dunnings WHERE id = ?', id)
  if (!d) throw new AppError('not_found')
  return { ...d, name: `${app.fileName(d.level > 1 ? 'Mahnung' : 'Zahlungserinnerung', d.number, d.date, { name: d.partner, country: 'DE' })}.pdf`, title: TITLES[d.level], mime: 'application/pdf' }
}
export const todayPlus = (n: number) => { const d = new Date(`${localToday()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
