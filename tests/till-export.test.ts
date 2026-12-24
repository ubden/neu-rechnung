import { writeFileSync, mkdirSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DtdValidator, XmlDocument, XmlDtd } from 'libxml2-wasm'
import Big from 'big.js'
import { localToday } from '../src/core/calc.ts'
import type { App } from '../src/service/app.ts'
import { archiveExport, datevExport } from '../src/service/exports.ts'
import { saleCancel, saleLines, saleReturn, sell } from '../src/service/sale.ts'
import { tillClose, tillMove, tillRetry, tillSetup, tillSettle, tillStart, tillClear, tillUndo } from '../src/service/till.ts'
import { closingPdf, slipPdf, tillExport, tillNotice } from '../src/service/tillexport.ts'
import { doc, line } from './helpers.ts'
import { fakeFiskaly, type FakeTse } from './fake-fiskaly.ts'
import { newApp, unzip } from './service-helpers.ts'

/** Aufbau laut veröffentlichter index.xml zur DSFinV-K 2.4, hier unabhängig vom Programm notiert */
const SPEC: Record<string, string> = {
  'cashpointclosing.csv': 'Z_BUCHUNGSTAG:A25 TAXONOMIE_VERSION:A10 Z_START_ID:A40 Z_ENDE_ID:A40 NAME:A60 STRASSE:A60 PLZ:A10 ORT:A62 LAND:A3 STNR:A20 USTID:A15 Z_SE_ZAHLUNGEN:N2 Z_SE_BARZAHLUNGEN:N2',
  'location.csv': 'LOC_NAME:A60 LOC_STRASSE:A60 LOC_PLZ:A10 LOC_ORT:A62 LOC_LAND:A3 LOC_USTID:A15',
  'cashregister.csv': 'KASSE_BRAND:A50 KASSE_MODELL:A50 KASSE_SERIENNR:A70 KASSE_SW_BRAND:A50 KASSE_SW_VERSION:A50 KASSE_BASISWAEH_CODE:A3 KEINE_UST_ZUORDNUNG:A1',
  'slaves.csv': 'TERMINAL_ID:A50 TERMINAL_BRAND:A50 TERMINAL_MODELL:A50 TERMINAL_SERIENNR:A70 TERMINAL_SW_BRAND:A50 TERMINAL_SW_VERSION:A50',
  'pa.csv': 'AGENTUR_ID:N AGENTUR_NAME:A60 AGENTUR_STRASSE:A60 AGENTUR_PLZ:A10 AGENTUR_ORT:A62 AGENTUR_LAND:A3 AGENTUR_STNR:A20 AGENTUR_USTID:A15',
  'tse.csv': 'TSE_ID:N TSE_SERIAL:A68 TSE_SIG_ALGO:A21 TSE_ZEITFORMAT:A31 TSE_PD_ENCODING:A5 TSE_PUBLIC_KEY:A512 TSE_ZERTIFIKAT_I:A1000 TSE_ZERTIFIKAT_II:A1000',
  'vat.csv': 'UST_SCHLUESSEL:N UST_SATZ:N2 UST_BESCHR:A55',
  'businesscases.csv': 'GV_TYP:A30 GV_NAME:A40 AGENTUR_ID:N UST_SCHLUESSEL:N Z_UMS_BRUTTO:N5 Z_UMS_NETTO:N5 Z_UST:N5',
  'payment.csv': 'ZAHLART_TYP:A25 ZAHLART_NAME:A60 Z_ZAHLART_BETRAG:N2', 'cash_per_currency.csv': 'ZAHLART_WAEH:A3 ZAHLART_BETRAG_WAEH:N2',
  'transactions.csv': 'BON_ID:A40 BON_NR:N BON_TYP:A30 BON_NAME:A60 TERMINAL_ID:A50 BON_STORNO:A1 BON_START:A30 BON_ENDE:A30 BEDIENER_ID:A50 BEDIENER_NAME:A50 UMS_BRUTTO:N2 KUNDE_NAME:A50 KUNDE_ID:A50 KUNDE_TYP:A50 KUNDE_STRASSE:A60 KUNDE_PLZ:A10 KUNDE_ORT:A62 KUNDE_LAND:A3 KUNDE_USTID:A15 BON_NOTIZ:A255',
  'datapayment.csv': 'BON_ID:A40 ZAHLART_TYP:A25 ZAHLART_NAME:A60 ZAHLWAEH_CODE:A3 ZAHLWAEH_BETRAG:N2 BASISWAEH_BETRAG:N2',
  'lines.csv': 'BON_ID:A40 POS_ZEILE:A50 GUTSCHEIN_NR:A50 ARTIKELTEXT:A255 POS_TERMINAL_ID:A50 GV_TYP:A30 GV_NAME:A40 INHAUS:A1 P_STORNO:A1 AGENTUR_ID:N ART_NR:A50 GTIN:A50 WARENGR_ID:A40 WARENGR:A50 MENGE:N3 FAKTOR:N3 EINHEIT:A50 STK_BR:N5',
  'itemamounts.csv': 'BON_ID:A40 POS_ZEILE:A50 TYP:A20 UST_SCHLUESSEL:N PF_BRUTTO:N5 PF_NETTO:N5 PF_UST:N5',
  'subitems.csv': 'BON_ID:A40 POS_ZEILE:A50 ZI_ART_NR:A50 ZI_GTIN:A50 ZI_NAME:A60 ZI_WARENGR_ID:A40 ZI_WARENGR:A50 ZI_MENGE:N3 ZI_FAKTOR:N3 ZI_EINHEIT:A50 ZI_UST_SCHLUESSEL:N ZI_BASISPREIS_BRUTTO:N5 ZI_BASISPREIS_NETTO:N5 ZI_BASISPREIS_UST:N5',
  'transactions_tse.csv': 'BON_ID:A40 TSE_ID:N TSE_TANR:N TSE_TA_START:A30 TSE_TA_ENDE:A30 TSE_TA_VORGANGSART:A30 TSE_TA_SIGZ:N TSE_TA_SIG:A512 TSE_TA_FEHLER:A200 TSE_VORGANGSDATEN:A1000',
  'transactions_vat.csv': 'BON_ID:A40 UST_SCHLUESSEL:N BON_BRUTTO:N5 BON_NETTO:N5 BON_UST:N5', 'lines_vat.csv': 'BON_ID:A40 POS_ZEILE:A50 UST_SCHLUESSEL:N POS_BRUTTO:N5 POS_NETTO:N5 POS_UST:N5',
  'allocation_groups.csv': 'BON_ID:A40 ABRECHNUNGSKREIS:A50', 'references.csv': 'BON_ID:A40 POS_ZEILE:A50 REF_TYP:A20 REF_NAME:A40 REF_DATUM:A30 REF_Z_KASSE_ID:A50 REF_Z_NR:N REF_BON_ID:A40',
}
const str = (b: Uint8Array) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(b)
// Das Zertifikat der nachgebauten TSE ist länger als 2000 Zeichen und braucht deshalb die dritte Spalte.
SPEC['tse.csv'] += ' TSE_ZERTIFIKAT_III:A1000'
/** Liest eine Datei so, wie es die index.xml beschreibt */
const parse = (s: string): Record<string, string>[] => { const [h, ...l] = s.split('\r\n').slice(0, -1), split = (x: string) => [...x.matchAll(/("(?:[^"]|"")*"|[^;]*)(?:;|$)/g)].map((m) => m[1]).slice(0, h.split(';').length); return l.map((x) => Object.fromEntries(split(x).map((v, i) => [h.split(';')[i], v.startsWith('"') ? v.slice(1, -1).replaceAll('""', '"') : v]))) }
const n = (v: string) => new Big((v || '0').replace(',', '.')), add = (l: Record<string, string>[], k: string) => l.reduce((s, r) => s.plus(n(r[k])), new Big(0))

let fake: FakeTse, app: App, files: Record<string, string>, raw: Record<string, Uint8Array>
beforeAll(async () => {
  fake = await fakeFiskaly(); app = newApp({ tseUrl: fake.url }); app.savePrefs({ modules: [...app.prefs().modules, 'till'], receiptPaper: 80, datev: { ...app.prefs().datev, consultant: '1001', client: '1' } }); await tillSetup(app, fake.key, fake.secret)
  const { id: p } = app.saveProduct({ name: 'Apfelsaft "Bio"; 1 l', unit: 'C62', price: '1.86', gross: '1.99', taxCase: 'S7', deposit: '0.15', gtin: '4006381333931', group: 'Getränke' } as never)
  await tillMove(app, { kind: 'bank_in', amount: '150' })
  const a = await sell(app, { lines: [{ productId: p, name: '', qty: '3' }, { name: 'Tasse', qty: '1', gross: '9.99', taxCase: 'S19', discountPct: '10' }], pay: 'cash', given: '20' })
  const b = await sell(app, { lines: [{ name: 'Lampe', qty: '1', gross: '49.90', taxCase: 'S19' }], pay: 'card' }); await sell(app, { lines: [{ name: 'Regal', qty: '1', gross: '89.00', taxCase: 'S19' }], pay: 'giro' })
  await tillMove(app, { kind: 'expense', amount: '12.50', text: 'Blumen Meyer', rate: '7' }); const x = await tillMove(app, { kind: 'bank_out', amount: '40' }); await tillUndo(app, x); await tillStart(app); await tillClear(app, null)
  await tillClose(app, { counted: '151', withdraw: '100' })
  await saleCancel(app, a.id).catch(() => undefined); await saleReturn(app, b.id, [{ line: saleLines(app, b.id).lines[0].id, qty: '1' }], { restock: true, refund: true, how: 'card' })
  const inv = await app.finalize(app.saveDraft(doc({ date: localToday(), dueDate: localToday(), lines: [line({ qty: '1', unitPrice: '50', taxCase: 'S19' })] }))); await tillSettle(app, inv, '59.50')
  await tillStart(app); fake.mode = 'down'; await sell(app, { lines: [{ name: 'Kerze', qty: '2', gross: '2.50', taxCase: 'S19' }], pay: 'cash' }); fake.mode = 'ok'; await tillRetry(app)
  await tillClose(app, {})
  const out = await tillExport(app, localToday(), localToday(), true); expect(out).toMatchObject({ count: 2, tse: true })
  raw = unzip(out.zip); files = Object.fromEntries(Object.entries(raw).filter(([k]) => k.startsWith('DSFinV-K/')).map(([k, v]) => [k.slice(9), str(v)]))
  if (process.env.NR_OUT) { mkdirSync(process.env.NR_OUT, { recursive: true }); for (const [k, v] of Object.entries(raw)) writeFileSync(`${process.env.NR_OUT}/${k.replaceAll('/', '_')}`, v); for (const d of [a.artifactId]) writeFileSync(`${process.env.NR_OUT}/bon.pdf`, app.artifact(d).bytes); writeFileSync(`${process.env.NR_OUT}/slip.pdf`, (await slipPdf(app, 6)).bytes) }
})
afterAll(() => fake.stop())

describe('Export der Kasse', () => {
  it('liefert alle 20 Dateien mit den veröffentlichten Spalten und einer gültigen index.xml', () => {
    expect(Object.keys(files).sort()).toEqual([...Object.keys(SPEC), 'gdpdu-01-09-2004.dtd', 'index.xml'].sort())
    for (const [f, cols] of Object.entries(SPEC)) { const head = ['Z_KASSE_ID', 'Z_ERSTELLUNG', 'Z_NR', ...cols.split(' ').map((c) => c.split(':')[0])]; expect(files[f].split('\r\n')[0], f).toBe(head.join(';')); expect(files[f].charCodeAt(0), f).not.toBe(0xfeff) }
    using x = XmlDocument.fromString(files['index.xml']), v = new DtdValidator(XmlDtd.fromString(files['gdpdu-01-09-2004.dtd'])); v.validate(x)
    expect(x.find('//Table').length).toBe(20)
    for (const [f, cols] of Object.entries(SPEC)) expect(x.find(`//Table[URL='${f}']/VariableLength/VariableColumn`).slice(3).map((c) => { const get = (q: string) => (c as unknown as { get(p: string): { content: string } | null }).get(q); return `${get('Name')!.content}:${get('AlphaNumeric') ? `A${get('MaxLength')!.content}` : `N${get('Numeric/Accuracy')?.content ?? ''}`}` }).join(' '), f).toBe(cols)
  })
  it('hält Feldlängen und Zahlenformate ein', () => {
    for (const [f, cols] of Object.entries(SPEC)) for (const r of parse(files[f])) for (const c of cols.split(' ')) {
      const [name, t] = c.split(':'), v = r[name]
      if (t[0] === 'A') expect(v.length, `${f} ${name}`).toBeLessThanOrEqual(Number(t.slice(1))); else if (v) expect(v, `${f} ${name}`).toMatch(t === 'N' ? /^-?\d+$/ : new RegExp(`^-?\\d+,\\d{${t.slice(1)}}$`))
      expect(v, `${f} ${name}`).toBe(v.trim())
    }
    expect(parse(files['lines.csv']).find((r) => r.ART_NR || r.GTIN)).toMatchObject({ ARTIKELTEXT: 'Apfelsaft "Bio"; 1 l', GTIN: '4006381333931', WARENGR: 'Getränke', MENGE: '3,000', STK_BR: '1,99000' })
  })
  it('geht über alle Dateien hinweg auf', () => {
    const t = Object.fromEntries(Object.keys(SPEC).map((f) => [f, parse(files[f])]))
    expect(t['cashpointclosing.csv'].map((r) => [r.Z_NR, r.Z_START_ID, r.TAXONOMIE_VERSION, r.LAND])).toEqual([['1', '1', '2.4', 'DEU'], ['2', expect.any(String), '2.4', 'DEU']])
    const ids = t['transactions.csv'].map((r) => Number(r.BON_ID)); expect(ids).toEqual(ids.map((_, i) => i + 1))
    for (const z of t['cashpointclosing.csv']) {
      const mine = (f: string) => t[f].filter((r) => r.Z_NR === z.Z_NR), real = new Set(mine('transactions.csv').filter((r) => r.BON_TYP === 'Beleg').map((r) => r.BON_ID)), of = (f: string) => mine(f).filter((r) => real.has(r.BON_ID))
      expect(Number(z.Z_ENDE_ID) - Number(z.Z_START_ID) + 1).toBe(mine('transactions.csv').length)
      const sum = add(of('datapayment.csv'), 'BASISWAEH_BETRAG').toFixed(2)
      for (const v of [add(mine('payment.csv'), 'Z_ZAHLART_BETRAG'), add(mine('businesscases.csv'), 'Z_UMS_BRUTTO'), add(of('transactions.csv'), 'UMS_BRUTTO'), add(of('transactions_vat.csv'), 'BON_BRUTTO'), add(of('lines_vat.csv'), 'POS_BRUTTO'), n(z.Z_SE_ZAHLUNGEN)]) expect(v.toFixed(2)).toBe(sum)
      expect(z.Z_SE_BARZAHLUNGEN).toBe(mine('cash_per_currency.csv')[0].ZAHLART_BETRAG_WAEH); expect(add(of('datapayment.csv').filter((r) => r.ZAHLART_TYP === 'Bar'), 'BASISWAEH_BETRAG').toFixed(2)).toBe(n(z.Z_SE_BARZAHLUNGEN).toFixed(2))
      const keys = new Set(mine('vat.csv').map((r) => r.UST_SCHLUESSEL)); for (const f of ['lines_vat.csv', 'transactions_vat.csv', 'businesscases.csv', 'itemamounts.csv']) for (const r of mine(f)) expect(keys.has(r.UST_SCHLUESSEL)).toBe(true)
      for (const r of [...mine('lines_vat.csv')]) expect(n(r.POS_NETTO).plus(n(r.POS_UST)).eq(n(r.POS_BRUTTO))).toBe(true)
      expect(mine('transactions_tse.csv').map((r) => r.BON_ID)).toEqual(mine('transactions.csv').map((r) => r.BON_ID))
      for (const r of mine('transactions_tse.csv')) { expect(r.TSE_TA_SIG).toBeTruthy(); expect(r.TSE_TA_ENDE).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/); expect(r.TSE_VORGANGSDATEN).toMatch(/^(Beleg|AVBelegabbruch)\^/) }
      // Rabatt: Grundpreis und Abzug ergeben den Zeilenbetrag
      for (const l of mine('itemamounts.csv').filter((r) => r.TYP === 'base_amount')) { const same = (r: Record<string, string>) => r.BON_ID === l.BON_ID && r.POS_ZEILE === l.POS_ZEILE; expect(add(mine('itemamounts.csv').filter(same), 'PF_BRUTTO').eq(add(mine('lines_vat.csv').filter(same), 'POS_BRUTTO'))).toBe(true) }
    }
    expect(t['transactions.csv'].filter((r) => r.BON_STORNO === '1').length).toBeGreaterThan(0)
    for (const r of t['transactions.csv'].filter((x) => x.BON_STORNO === '1')) expect(t['references.csv'].some((x) => x.BON_ID === r.BON_ID && x.REF_TYP === 'Transaktion' && x.REF_Z_NR && x.REF_DATUM)).toBe(true)
    const old = t['references.csv'].find((r) => r.Z_NR === '2' && r.REF_Z_NR === '1')!; expect(old.REF_DATUM).toBe(t['cashpointclosing.csv'][0].Z_ERSTELLUNG)
    expect(t['references.csv'].find((r) => r.REF_TYP === 'ExterneRechnung')!.REF_BON_ID).toBeTruthy(); expect(t['transactions_tse.csv'].filter((r) => r.TSE_TA_FEHLER).length).toBe(1)
  })
  it('bucht nur die Bewegungen der Kasse in DATEV, ohne Erlöse doppelt zu zählen', () => {
    const d = datevExport(app, localToday(), localToday(), false), z = unzip(d.zip), name = d.files.find((f) => f.includes('_Kasse_'))!, rows = new TextDecoder('windows-1252').decode(z[name]).split('\r\n').slice(2, -1).map((r) => r.split(';'))
    expect(d.cash).toBe(rows.length); expect(rows.every((r) => r[6] === '1000')).toBe(true); expect([...new Set(rows.map((r) => r[7]))].sort()).toEqual(['10000', '1360', '1590', '4900'])
    // Die Buchungen ergeben den Bestand der Kasse.
    expect(rows.reduce((s, r) => s.plus(n(r[0]).times(r[1] === '"S"' ? 1 : -1)), new Big(0)).toFixed(2)).toBe(n(parse(files['cashpointclosing.csv'])[1].Z_SE_BARZAHLUNGEN).toFixed(2))
  })
  it('legt Abschlüsse, TSE-Daten und Archiv bei und nennt die Angaben fürs Finanzamt', async () => {
    expect(Object.keys(raw).filter((k) => /Tagesabschluesse\/.*\.pdf$|\.tar$/.test(k))).toHaveLength(3); expect(Object.keys(unzip(archiveExport(app, localToday(), localToday()).zip)).filter((k) => k.startsWith('Kasse/DSFinV-K/'))).toHaveLength(22)
    expect((await closingPdf(app, 1)).name).toMatch(/^Tagesabschluss_0001_/); expect(str((await slipPdf(app, 1)).bytes.subarray(0, 5))).toBe('%PDF-')
    expect(tillNotice(app)[0].rows.map((r) => r[0])).toEqual(['tn_tax', 'tn_place', 'tn_kind', 'tn_register', 'tn_start', 'tn_tse', 'tn_cert', 'tn_tsekind']); expect(app.db.verify().problems).toEqual([])
  })
})
