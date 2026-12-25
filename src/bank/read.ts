import type Big from 'big.js'
import type { XmlElement } from 'libxml2-wasm'
import { dec, m2 } from '../core/calc.ts'
import { decodeText, norm, parseNumbers, scan } from '../core/csv.ts'
import { AppError } from '../core/errors.ts'
import { cleanIban, isIban } from '../core/ids.ts'
import { isZip, openZip } from '../service/unzip.ts'
import { readXlsx } from '../service/xlsx.ts'

/** Ein gebuchter Umsatz. `amount` trägt das Vorzeichen aus Sicht des Kontos, `account` ist leer, wenn die Datei das Konto nicht nennt. */
export interface RawTx { account: string; date: string; amount: string; name: string; iban: string; purpose: string; ref: string }
/** Stand eines Kontos am Ende eines Tages */
export interface RawBalance { account: string; date: string; amount: string }
/** Was der Auszug über das Konto selbst verrät */
export interface RawAccount { key: string; bic?: string; bankName?: string; holder?: string }
export interface BankFile { format: 'camt' | 'mt940' | 'csv'; tx: RawTx[]; balances?: RawBalance[]; accounts?: RawAccount[]; /** vorgemerkt, noch nicht gebucht */ pending: number; /** andere Währung als Euro */ foreign: number }

const tidy = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
const noRef = (s: string) => (/^(notprovided|nonref|not provided)$/i.test(s) ? '' : s)

/** Erkennt das Format am Inhalt. Die Dateiendung spielt keine Rolle. */
export async function readBankFile(bytes: Uint8Array): Promise<BankFile> {
  if (isZip(bytes)) {
    const z = openZip(bytes)
    if (z.names.includes('xl/workbook.xml')) return table(readXlsx(bytes))
    const parts: BankFile[] = []
    for (const n of z.names.filter((x) => /\.(xml|c5[0-9]|sta|mt940|txt|csv)$/i.test(x)).slice(0, 2000)) parts.push(await readBankFile(z.read(n)!))
    if (!parts.length) throw new AppError('bank_format')
    return { format: parts[0].format, tx: parts.flatMap((p) => p.tx), balances: parts.flatMap((p) => p.balances ?? []), accounts: parts.flatMap((p) => p.accounts ?? []), pending: parts.reduce((s, p) => s + p.pending, 0), foreign: parts.reduce((s, p) => s + p.foreign, 0) }
  }
  const text = decodeText(bytes).replace(/^\ufeff/, '')
  if (/^\s*</.test(text)) { if (!/BkToCstmr|BkToCstmrStmt|BankToCustomer/.test(text)) throw new AppError('bank_format'); return camt(bytes) }
  if (/^:61:/m.test(text) && /^:(20|25|60[FM]):/m.test(text)) return mt940(text)
  const count = (s: string) => { const r = scan(text, s, 60), most = r.reduce((m, x) => Math.max(m, x.length), 0); return most > 2 ? most * r.filter((x) => x.length >= most - 1).length : 0 }
  const sep = [';', ',', '\t', '|'].map((s) => ({ s, n: count(s) })).sort((a, b) => b.n - a.n)[0]
  if (!sep.n) throw new AppError('bank_format')
  return table(scan(text, sep.s))
}

// ---- CAMT.052, .053 und .054 in jeder Fassung ----
const path = (p: string) => p.split('/').map((n) => `*[local-name()='${n}']`).join('/')
async function camt(bytes: Uint8Array): Promise<BankFile> {
  const { XmlDocument } = await import('libxml2-wasm')
  let doc: InstanceType<typeof XmlDocument>
  try { doc = XmlDocument.fromBuffer(bytes) } catch { throw new AppError('bank_format') }
  try {
    const all = (e: XmlElement, p: string) => e.find(path(p)) as XmlElement[]
    const val = (e: XmlElement | undefined, ...ps: string[]) => { for (const p of ps) { const v = e && tidy((e.get(path(p)) as XmlElement | null)?.content); if (v) return v } return '' }
    const day = (e: XmlElement, p: string) => val(e, `${p}/Dt`, `${p}/DtTm`).slice(0, 10)
    const out: BankFile = { format: 'camt', tx: [], pending: 0, foreign: 0, balances: [], accounts: [] }, ccyOf = (e: XmlElement | null) => (e?.get('@Ccy') as { content: string } | null)?.content ?? 'EUR'
    for (const st of doc.find(`//*[local-name()='Stmt' or local-name()='Rpt' or local-name()='Ntfctn']`) as XmlElement[]) {
      const account = cleanIban(val(st, 'Acct/Id/IBAN', 'Acct/Id/Othr/Id'))
      if (account) out.accounts!.push({ key: account, bic: val(st, 'Acct/Svcr/FinInstnId/BICFI', 'Acct/Svcr/FinInstnId/BIC') || undefined, bankName: val(st, 'Acct/Svcr/FinInstnId/Nm') || undefined, holder: val(st, 'Acct/Ownr/Nm') || undefined })
      for (const b of all(st, 'Bal')) if (val(b, 'Tp/CdOrPrtry/Cd') === 'CLBD') { const a = b.get(path('Amt')) as XmlElement | null, date = day(b, 'Dt'), v = tidy(a?.content); if (date && v && ccyOf(a) === 'EUR') out.balances!.push({ account, date, amount: m2(val(b, 'CdtDbtInd') === 'DBIT' ? dec(v).neg() : dec(v)) }) }
      for (const n of all(st, 'Ntry')) {
        const status = val(n, 'Sts/Cd', 'Sts')
        if (status && status !== 'BOOK') { out.pending++; continue }
        const amt = n.get(path('Amt')) as XmlElement | null, ccy = ccyOf
        if (ccy(amt) !== 'EUR') { out.foreign++; continue }
        const credit = val(n, 'CdtDbtInd') === 'CRDT', total = dec(tidy(amt?.content)), date = day(n, 'BookgDt') || day(n, 'ValDt'), parts = all(n, 'NtryDtls/TxDtls')
        const own = (d: XmlElement) => { const a = (d.get(path('Amt')) ?? d.get(path('AmtDtls/TxAmt/Amt'))) as XmlElement | null; return a && ccy(a) === 'EUR' ? dec(tidy(a.content)) : null }
        // Sammelbuchung: einzeln übernehmen, wenn die Teile zusammen genau den gebuchten Betrag ergeben.
        const sums = parts.map(own), split = parts.length > 1 && sums.every((x) => x !== null) && sums.reduce((s, x) => s.plus(x!), dec(0)).eq(total) && parts.every((d) => { const c = val(d, 'CdtDbtInd'); return !c || (c === 'CRDT') === credit })
        for (const [i, d] of (split ? parts : [parts[0] as XmlElement | undefined]).entries()) {
          const back = val(n, 'RvslInd') === 'true', far = credit !== back ? 'Dbtr' : 'Cdtr'
          const name = val(d, `RltdPties/Ultmt${far}/Pty/Nm`, `RltdPties/Ultmt${far}/Nm`), main = val(d, `RltdPties/${far}/Pty/Nm`, `RltdPties/${far}/Nm`)
          const purpose = [...(d ? all(d, 'RmtInf/Ustrd').map((x) => tidy(x.content)) : []), ...(d ? all(d, 'RmtInf/Strd/CdtrRefInf/Ref').map((x) => tidy(x.content)) : [])].filter(Boolean).join(' ')
          const value = split ? sums[i]! : total
          if (!date || value.eq(0)) continue
          out.tx.push({ account, date, amount: m2(credit ? value : value.neg()), name: [main, name && name !== main ? name : ''].filter(Boolean).join(' / '), iban: cleanIban(val(d, `RltdPties/${far}Acct/Id/IBAN`)), purpose: purpose || val(d, 'AddtlTxInf') || val(n, 'AddtlNtryInf'), ref: noRef(val(d, 'Refs/EndToEndId')) })
        }
      }
    }
    return out
  } finally { doc.dispose() }
}

// ---- MT940 ----
const TAGS = /(EREF|KREF|MREF|CRED|DEBT|COAM|OAMT|SVWZ|ABWA|ABWE|IBAN|BIC|PURP)\+/
function germanIban(account: string): string {
  const m = /(\d{8})\/(\d{1,10})/.exec(account)
  if (!m) return cleanIban(/[A-Z]{2}\d{2}[A-Z0-9]{11,30}/.exec(account.toUpperCase())?.[0] ?? '')
  const bban = m[1] + m[2].padStart(10, '0'), check = 98n - (BigInt(`${bban}131400`) % 97n)
  return `DE${String(check).padStart(2, '0')}${bban}`
}
function mt940(text: string): BankFile {
  const out: BankFile = { format: 'mt940', tx: [], pending: 0, foreign: 0, balances: [] }, fields: { tag: string; value: string }[] = []
  for (const line of text.split(/\r?\n/)) {
    const m = /^:(\d{2}[A-Z]?):(.*)$/.exec(line)
    if (m) fields.push({ tag: m[1], value: m[2] }); else if (fields.length && line !== '-' && !line.startsWith('{') && !line.startsWith('-}')) fields[fields.length - 1].value += `\n${line}`
  }
  let account = '', currency = 'EUR'
  for (const [i, f] of fields.entries()) {
    if (f.tag === '25') account = germanIban(f.value)
    if (f.tag === '60F' || f.tag === '60M') currency = /^[CD]\d{6}([A-Z]{3})/.exec(f.value)?.[1] ?? 'EUR'
    if (f.tag === '62F') { const b = /^([CD])(\d{2})(\d{2})(\d{2})EUR(\d+,\d*)/.exec(f.value); if (b) out.balances!.push({ account, date: `20${b[2]}-${b[3]}-${b[4]}`, amount: m2(dec(b[5].replace(/,$/, '')).times(b[1] === 'C' ? 1 : -1)) }) }
    if (f.tag !== '61') continue
    const m = /^(\d{2})(\d{2})(\d{2})(\d{4})?(R?[CD])([A-Z])?(\d+,\d*)/.exec(f.value)
    if (!m) continue
    if (currency !== 'EUR') { out.foreign++; continue }
    // Buchungstag steht nur als MMTT da, das Jahr folgt aus der Wertstellung.
    let y = 2000 + Number(m[1])
    const val = `${y}-${m[2]}-${m[3]}`
    if (m[4]) { const d = Number(m[4].slice(0, 2)) - Number(m[2]); if (d > 6) y--; else if (d < -6) y++ }
    const date = m[4] ? `${y}-${m[4].slice(0, 2)}-${m[4].slice(2)}` : val, credit = m[5] === 'C' || m[5] === 'RD', amount = m2(dec(m[7].replace(/,$/, '')).times(credit ? 1 : -1))
    const raw = fields[i + 1]?.tag === '86' ? fields[i + 1].value : '', sub = new Map<string, string>()
    const sep = /^\d{3}([^\w\s])/.exec(raw)?.[1]
    if (sep) for (const p of raw.replace(/\n/g, '').slice(3).split(sep).slice(1)) sub.set(p.slice(0, 2), (sub.get(p.slice(0, 2)) ?? '') + p.slice(2))
    const joined = sep ? [...sub].filter(([k]) => /^(2\d|6[0-3])$/.test(k)).map(([, v]) => v).join('') : raw.replace(/\n/g, ' '), tag: Record<string, string> = {}
    const bits = joined.split(TAGS); for (let k = 1; k < bits.length; k += 2) tag[bits[k]] = tidy(bits[k + 1])
    const spaced = sep ? [...sub].filter(([k]) => /^(2\d|6[0-3])$/.test(k)).map(([, v]) => v).join(' ') : joined
    out.tx.push({
      account, date, amount, name: tidy([sub.get('32'), sub.get('33')].filter(Boolean).join('')) || tag.ABWA || tag.ABWE || '', iban: isIban(sub.get('31') ?? '') ? cleanIban(sub.get('31')) : isIban(tag.IBAN) ? cleanIban(tag.IBAN) : '',
      purpose: tag.SVWZ ?? (tidy(bits.length > 1 ? bits[0] : spaced) || tidy(sub.get('00'))), ref: noRef(tag.EREF ?? tag.KREF ?? ''),
    })
  }
  return out
}

// ---- Tabellen der Banken ----
const WORDS = {
  date: 'buchungstag buchungsdatum buchung bookingdate datum completeddate transactiondate date tarih wertstellung valutadatum valuta valuedate',
  amount: 'betrag betrageur umsatz umsatzineur amount amounteur betragineur tutar', debit: 'soll sollbetrag belastung debit', credit: 'haben habenbetrag gutschrift credit',
  name: 'namezahlungsbeteiligter beguenstigterzahlungspflichtiger auftraggeberempfaenger beguenstigterauftraggeber empfaengerauftraggeber empfaengerzahlungspflichtiger partnername counterpartyname payee empfaenger1 empfaenger name auftraggeber',
  payer: 'zahlungspflichtiger', payee: 'zahlungsempfaengerin zahlungsempfaenger', iban: 'ibanzahlungsbeteiligter kontonummeriban ibankontonummer partneriban gegeniban ibandesbeteiligten iban',
  purpose: 'verwendungszweck paymentreference reference zweck buchungstext description vorgang aciklama', own: 'auftragskonto ibanauftragskonto ibanauftraggeberkonto kontonummer', ref: 'kundenreferenzendtoend kundenreferenz endtoendreferenz', status: 'status info', currency: 'waehrung currency', balance: 'saldo saldonachbuchung saldonachumsatz kontostand saldoineur saldoeur balance runningbalance',
} as const
type Col = keyof typeof WORDS
const isoDate = (s: string): string => {
  const a = /^(\d{1,2})[./](\d{1,2})[./](\d{4}|\d{2})\b/.exec(s.trim()); if (a) return `${a[3].length === 2 ? `20${a[3]}` : a[3]}-${a[2].padStart(2, '0')}-${a[1].padStart(2, '0')}`
  const b = /^(\d{4})-(\d{2})-(\d{2})/.exec(s.trim()); if (b) return b[0]
  // Excel speichert Tage seit 1899
  return /^4\d{4}$|^5\d{4}$/.test(s.trim()) ? new Date(Date.UTC(1899, 11, 30) + Number(s) * 864e5).toISOString().slice(0, 10) : ''
}
const money = (list: string[]) => parseNumbers(list.map((v) => { const s = v.trim(); return /-$/.test(s) ? `-${s.slice(0, -1)}` : /[SD]$/.test(s) ? `-${s.slice(0, -1)}` : s.replace('−', '-') }))
function table(rows: string[][]): BankFile {
  let head = -1, col = {} as Partial<Record<Col, number>>
  for (const [i, r] of rows.slice(0, 40).entries()) {
    const c = r.map(norm), found: Partial<Record<Col, number>> = {}
    for (const k of Object.keys(WORDS) as Col[]) for (const w of WORDS[k].split(' ')) { const at = c.indexOf(w); if (at >= 0) { found[k] = at; break } }
    if (found.date !== undefined && (found.amount !== undefined || (found.debit !== undefined && found.credit !== undefined))) { head = i; col = found; break }
  }
  if (head < 0) { col = byContent(rows); if (col.date === undefined || col.amount === undefined) throw new AppError('bank_format') }
  const pre = rows.slice(0, Math.max(head, 0)).flat().map((x) => /[A-Z]{2}\d{2}[A-Z0-9 ]{11,40}/.exec(x.toUpperCase())?.[0] ?? '').find(isIban)
  const body = rows.slice(head + 1), cell = (r: string[], k: Col) => (col[k] === undefined ? '' : tidy(r[col[k]!]))
  const amount = money(body.map((r) => cell(r, 'amount'))), debit = money(body.map((r) => cell(r, 'debit'))), credit = money(body.map((r) => cell(r, 'credit'))), after = money(body.map((r) => cell(r, 'balance'))), out: BankFile = { format: 'csv', tx: [], pending: 0, foreign: 0, balances: [] }, seen: { at: string; v: Big; bal: Big | null; account: string }[] = []
  for (const [i, r] of body.entries()) {
    const date = isoDate(cell(r, 'date')), a = amount[i] ?? (credit[i] ? m2(dec(credit[i]).abs()) : debit[i] ? m2(dec(debit[i]).abs().neg()) : null)
    if (/vorgemerkt|pending/i.test(cell(r, 'status'))) { out.pending++; continue }
    if (!date || a === null || dec(a).eq(0)) continue
    const cur = cell(r, 'currency').toUpperCase(); if (cur && cur !== 'EUR' && cur !== '€') { out.foreign++; continue }
    const own = cleanIban(cell(r, 'own')), payer = cell(r, 'payer'), payee = cell(r, 'payee'), iban = cleanIban(cell(r, 'iban'))
    out.tx.push({ account: isIban(own) ? own : cleanIban(pre ?? ''), date, amount: m2(dec(a)), name: cell(r, 'name') || (dec(a).gt(0) ? payer : payee) || payee || payer, iban: isIban(iban) && iban !== own ? iban : '', purpose: cell(r, 'purpose'), ref: noRef(cell(r, 'ref')) })
    seen.push({ at: date, v: dec(a), bal: after[i] ? dec(after[i]) : null, account: out.tx.at(-1)!.account })
  }
  // Der Saldo steht je Zeile. Ob die neueste oben oder unten steht, zeigt die Rechnung selbst. Geht sie nicht auf, bleibt der Stand offen.
  for (const [last, prev] of [[seen[0], seen[1]], [seen.at(-1), seen.at(-2)]]) if (last?.bal && (prev ? prev.bal && last.at >= prev.at && last.account === prev.account && last.bal.minus(last.v).eq(prev.bal) : true)) { out.balances!.push({ account: last.account, date: last.at, amount: m2(last.bal) }); break }
  if (!out.tx.length && !out.pending && !out.foreign) throw new AppError('bank_format')
  return out
}
/** Unbekannte Überschriften: Spalten am Inhalt erkennen. */
function byContent(rows: string[][]): Partial<Record<Col, number>> {
  const sample = rows.slice(0, 60), width = Math.max(...sample.map((r) => r.length)), share = (f: (s: string) => boolean, i: number) => { const v = sample.map((r) => r[i] ?? '').filter(Boolean); return v.length ? v.filter(f).length / Math.max(v.length, sample.length / 2) : 0 }
  const cols = Array.from({ length: width }, (_, i) => i), date = cols.find((i) => share((s) => !!isoDate(s), i) > 0.6), num = cols.filter((i) => share((s) => /^[+-−]?[\d.,]+[.,]\d{2}\s?(€|EUR)?-?$/.test(s), i) > 0.6)
  const amount = num.find((i) => sample.some((r) => /^[-−]|-$/.test(r[i] ?? ''))) ?? num[0], text = cols.filter((i) => i !== date && !num.includes(i) && share((s) => !isoDate(s) && /[a-zäöü]{3}/i.test(s), i) > 0.4)
  const len = (i: number) => sample.reduce((s, r) => s + (r[i] ?? '').length, 0), purpose = [...text].sort((a, b) => len(b) - len(a))[0]
  return { date, amount, purpose, name: text.find((i) => i !== purpose), iban: cols.find((i) => share((s) => isIban(s), i) > 0.3) }
}
