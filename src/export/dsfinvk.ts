/**
 * Digitale Schnittstelle der Finanzverwaltung für Kassensysteme (DSFinV-K 2.4). Reine Umformung ohne Datenbank.
 * 20 Dateien mit Semikolon und Dezimalkomma, dazu index.xml und die DTD des Beschreibungsstandards, damit Prüfprogramme alles von selbst einlesen.
 */
import type { Company } from '../core/types.ts'
import { dec } from '../core/calc.ts'
import { DSFINVK, NO_VAT, PROCESS_TYPE, VAT_KEYS, type Bon, type BonTse, type TillSums } from '../core/till.ts'
import type { TseInfo } from '../tse/tse.ts'
import { KEYS, TABLES, type Column } from './dsfinvk-schema.ts'

export type ExportCompany = Pick<Company, 'name' | 'street' | 'zip' | 'city' | 'country' | 'taxNumber' | 'vatId'>
export interface ExportClosing {
  nr: number; created: string; day: string; first: number; last: number; register: string; sw: string; company: ExportCompany; tses: { id: number; info: TseInfo }[]; sums: TillSums
  receipts: { nr: number; bon: Bon; tse: BonTse }[]
}
/** Abschluss, zu dem ein früherer Bon gehört */
export type Locate = (bon: number) => { nr: number; created: string; register: string } | undefined
type Row = Record<string, string | number | undefined>

/** Alle Länder, in die ein Kunde des Programms gehören kann, als ISO-Kürzel mit drei Buchstaben */
const A3 = 'AT:AUT BE:BEL BG:BGR CH:CHE CY:CYP CZ:CZE DE:DEU DK:DNK EE:EST ES:ESP FI:FIN FR:FRA GB:GBR GR:GRC HR:HRV HU:HUN IE:IRL IS:ISL IT:ITA LI:LIE LT:LTU LU:LUX LV:LVA MT:MLT NL:NLD NO:NOR PL:POL PT:PRT RO:ROU SE:SWE SI:SVN SK:SVK TR:TUR UA:UKR US:USA RS:SRB BA:BIH MK:MKD AL:ALB ME:MNE CA:CAN CN:CHN JP:JPN AE:ARE IN:IND'
const alpha3 = (c = 'DE') => new RegExp(`${c}:(\\w{3})`).exec(A3)?.[1] ?? ''
/** Text ohne Umbrüche und Leerzeichen am Rand, gekürzt auf die Feldlänge */
const text = (v: string, max: number) => `"${v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max).trim().replace(/"/g, '""')}"`
function cell(v: string | number | undefined, type: string): string {
  if (v === undefined || v === '') return ''
  return type[0] === 'A' ? text(String(v), Number(type.slice(1))) : dec(String(v)).toFixed(Number(type.slice(1) || 0)).replace('.', ',')
}
const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']

function rows(c: ExportClosing, locate: Locate): Record<string, Row[]> {
  const out: Record<string, Row[]> = Object.fromEntries(TABLES.map(([, name]) => [name, []])), add = (name: string, r: Row) => out[name].push(r), k = c.company
  const place = { STRASSE: k.street, PLZ: k.zip, ORT: k.city, LAND: alpha3(k.country) }, sw = { KASSE_SW_BRAND: 'Neu-Rechnung', KASSE_SW_VERSION: c.sw }
  add('Stamm_Abschluss', { ...(c.day === c.created.slice(0, 10) ? {} : { Z_BUCHUNGSTAG: c.day }), TAXONOMIE_VERSION: DSFINVK, Z_START_ID: c.first, Z_ENDE_ID: c.last, NAME: k.name, ...place, STNR: k.taxNumber, USTID: k.vatId, Z_SE_ZAHLUNGEN: c.sums.total, Z_SE_BARZAHLUNGEN: c.sums.cash })
  add('Stamm_Orte', { LOC_NAME: k.name, LOC_STRASSE: k.street, LOC_PLZ: k.zip, LOC_ORT: k.city, LOC_LAND: alpha3(k.country), LOC_USTID: k.vatId })
  add('Stamm_Kassen', { KASSE_BRAND: 'Neu-Rechnung', KASSE_MODELL: 'Neu-Rechnung Kasse', KASSE_SERIENNR: c.register, ...sw, KASSE_BASISWAEH_CODE: 'EUR', KEINE_UST_ZUORDNUNG: '0' })
  for (const { id, info } of c.tses) {
    const cert = info.certificate.replace(/\s/g, '')
    add('Stamm_TSE', { TSE_ID: id, TSE_SERIAL: info.serial, TSE_SIG_ALGO: info.algorithm, TSE_ZEITFORMAT: info.timeFormat, TSE_PD_ENCODING: info.encoding, TSE_PUBLIC_KEY: info.publicKey, ...Object.fromEntries((cert.match(/.{1,1000}/g) ?? []).map((p, i) => [`TSE_ZERTIFIKAT_${ROMAN[i]}`, p])) })
  }
  const keys = new Set([NO_VAT, ...c.receipts.flatMap((r) => r.bon.lines.flatMap((l) => [...l.vat, ...(l.parts ?? [])].map((v) => v.key)))])
  for (const key of [...keys].sort((a, b) => a - b)) add('Stamm_USt', { UST_SCHLUESSEL: key, UST_SATZ: VAT_KEYS[key].rate, UST_BESCHR: VAT_KEYS[key].text })
  for (const s of c.sums.cases) add('Z_GV_Typ', { GV_TYP: s.gv, GV_NAME: s.name, AGENTUR_ID: 0, UST_SCHLUESSEL: s.key, Z_UMS_BRUTTO: s.gross, Z_UMS_NETTO: s.net, Z_UST: s.tax })
  for (const p of c.sums.pays) add('Z_Zahlart', { ZAHLART_TYP: p.type, ZAHLART_NAME: p.name, Z_ZAHLART_BETRAG: p.amount })
  add('Z_Waehrungen', { ZAHLART_WAEH: 'EUR', ZAHLART_BETRAG_WAEH: c.sums.cash })
  for (const { nr, bon: b, tse } of c.receipts) {
    const id = { BON_ID: nr }, p = b.partner
    add('Bonkopf', {
      ...id, BON_NR: nr, BON_TYP: b.type, BON_STORNO: b.storno ? '1' : '0', BON_START: b.start, BON_ENDE: b.end, BEDIENER_ID: '1', BEDIENER_NAME: b.operator, UMS_BRUTTO: b.gross, BON_NOTIZ: [b.number && `Beleg ${b.number}`, b.note].filter(Boolean).join(', '),
      ...(p ? { KUNDE_NAME: p.name, KUNDE_ID: p.id, KUNDE_TYP: p.isPrivate ? 'Privatkunde' : 'Kunde', KUNDE_STRASSE: p.street, KUNDE_PLZ: p.zip, KUNDE_ORT: p.city, KUNDE_LAND: alpha3(p.country), KUNDE_USTID: p.vatId } : {}),
    })
    for (const v of b.vat) add('Bonkopf_USt', { ...id, UST_SCHLUESSEL: v.key, BON_BRUTTO: v.gross, BON_NETTO: v.net, BON_UST: v.tax })
    if (b.type !== 'Beleg' || !b.pays.length) add('Bonkopf_Zahlarten', { ...id, ZAHLART_TYP: 'Keine', BASISWAEH_BETRAG: '0' })
    else for (const x of b.pays) add('Bonkopf_Zahlarten', { ...id, ZAHLART_TYP: x.card ?? x.type, ZAHLART_NAME: x.name, BASISWAEH_BETRAG: x.amount })
    b.lines.forEach((l, i) => {
      const pos = { ...id, POS_ZEILE: i + 1 }
      add('Bonpos', { ...pos, ARTIKELTEXT: l.text, GV_TYP: l.gv, GV_NAME: l.name, INHAUS: '0', P_STORNO: '0', AGENTUR_ID: 0, ART_NR: l.articleNo, GTIN: l.gtin, WARENGR: l.group, WARENGR_ID: l.group, MENGE: l.qty, FAKTOR: 1, EINHEIT: l.unit, STK_BR: l.price })
      for (const v of l.vat) add('Bonpos_USt', { ...pos, UST_SCHLUESSEL: v.key, POS_BRUTTO: v.gross, POS_NETTO: v.net, POS_UST: v.tax })
      for (const v of l.parts ?? []) add('Bonpos_Preisfindung', { ...pos, TYP: v.type, UST_SCHLUESSEL: v.key, PF_BRUTTO: v.gross, PF_NETTO: v.net, PF_UST: v.tax })
    })
    for (const r of b.refs) {
      const at = r.bon === undefined ? undefined : r.bon >= c.first && r.bon <= c.last ? c : locate(r.bon)
      if (r.bon !== undefined) add('Bon_Referenzen', { ...id, REF_TYP: 'Transaktion', REF_DATUM: at?.created, REF_Z_KASSE_ID: at?.register, REF_Z_NR: at?.nr, REF_BON_ID: r.bon })
      else add('Bon_Referenzen', { ...id, REF_TYP: 'ExterneRechnung', REF_BON_ID: r.invoice })
    }
    add('TSE_Transaktionen', { ...id, TSE_ID: tse.tseId, TSE_TANR: tse.tx, TSE_TA_START: tse.start, TSE_TA_ENDE: tse.end, TSE_TA_VORGANGSART: tse.type ?? PROCESS_TYPE, TSE_TA_SIGZ: tse.counter, TSE_TA_SIG: tse.signature, TSE_TA_FEHLER: tse.error && (tse.signature ? `TSE war ausgefallen (${tse.error}), Vorgang nachträglich beendet` : `TSE ausgefallen (${tse.error})`), TSE_VORGANGSDATEN: tse.data })
  }
  return out
}

/** Baut alle Dateien für die gewählten Abschlüsse. */
export function dsfinvk(list: ExportClosing[], locate: Locate): { name: string; data: string }[] {
  const byTable = new Map<string, string[]>(TABLES.map(([, name]) => [name, []]))
  // Reicht ein Zertifikat über zwei Felder hinaus, sieht die Schnittstelle weitere Spalten vor.
  const parts = Math.max(2, ...list.flatMap((c) => c.tses.map((t) => Math.ceil(t.info.certificate.replace(/\s/g, '').length / 1000))))
  const columns = (name: string, cols: readonly Column[]): readonly Column[] => [...KEYS, ...cols, ...(name === 'Stamm_TSE' ? ROMAN.slice(2, parts).map((r): Column => [`TSE_ZERTIFIKAT_${r}`, 'A1000', 'Weitere Zeichen des Zertifikats der TSE']) : [])]
  for (const c of list) {
    const key = { Z_KASSE_ID: c.register, Z_ERSTELLUNG: c.created, Z_NR: c.nr }, all = rows(c, locate)
    for (const [, name, cols] of TABLES) for (const r of all[name]) { const full: Row = { ...key, ...r }; byTable.get(name)!.push(columns(name, cols).map(([n, t]) => cell(full[n], t)).join(';')) }
  }
  const files = TABLES.map(([url, name, cols]) => ({ name: url, data: [columns(name, cols).map(([n]) => n).join(';'), ...byTable.get(name)!].join('\r\n') + '\r\n' }))
  const k = list[0]?.company
  const col = ([n, t, d]: Column) => `        <VariableColumn>\n          <Name>${n}</Name>\n          <Description>${xml(d)}</Description>\n${t[0] === 'A' ? `          <AlphaNumeric/>\n          <MaxLength>${t.slice(1)}</MaxLength>` : t.length > 1 ? `          <Numeric>\n            <Accuracy>${t.slice(1)}</Accuracy>\n          </Numeric>` : '          <Numeric/>'}\n        </VariableColumn>`
  const table = ([url, name, cols]: (typeof TABLES)[number]) => `    <Table>\n      <URL>${url}</URL>\n      <Name>${name}</Name>\n      <Description>${url}</Description>\n      <UTF8/>\n      <DecimalSymbol>,</DecimalSymbol>\n      <DigitGroupingSymbol>.</DigitGroupingSymbol>\n      <Range>\n        <From>2</From>\n      </Range>\n      <VariableLength>\n        <ColumnDelimiter>;</ColumnDelimiter>\n        <RecordDelimiter>&#xD;&#xA;</RecordDelimiter>\n        <TextEncapsulator>"</TextEncapsulator>\n${columns(name, cols).map(col).join('\n')}\n      </VariableLength>\n    </Table>`
  const index = `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE DataSet SYSTEM "gdpdu-01-09-2004.dtd">\n<DataSet>\n  <Version>1.0</Version>\n  <DataSupplier>\n    <Name>${xml(k?.name ?? '')}</Name>\n    <Location>${xml(`${k?.zip ?? ''} ${k?.city ?? ''}`.trim())}</Location>\n    <Comment>DSFinV-K ${DSFINVK}, erstellt mit Neu-Rechnung</Comment>\n  </DataSupplier>\n  <Media>\n    <Name>Kassendaten</Name>\n${TABLES.map(table).join('\n')}\n  </Media>\n</DataSet>\n`
  return [{ name: 'index.xml', data: index }, { name: 'gdpdu-01-09-2004.dtd', data: DTD }, ...files]
}

const TEXTS = 'Version Location Comment Length References From To AcceptNoTables MaxLength TextEncapsulator Accuracy ImpliedAccuracy Format DecimalSymbol DigitGroupingSymbol Command URL Description Name Epoch ColumnDelimiter RecordDelimiter SkipNumBytes'
const MODELS: [string, string][] = [
  ['DataSet', '(Extension*, Version, DataSupplier?, Command*, Media+, Command*)'], ['Extension', '(Name, URL)'], ['DataSupplier', '(Name, Location, Comment)'], ['Media', '(Name, Command*, (Table+, Command*)?, AcceptNoTables?)'],
  ['Table', '(URL, Name?, Description?, Validity?, (ANSI | Macintosh | OEM | UTF16 | UTF7 | UTF8)?, (DecimalSymbol, DigitGroupingSymbol)?, SkipNumBytes?, Range?, Epoch?, (VariableLength | FixedLength))'],
  ['Validity', '(Range, Format?)'], ['Range', '(From, (To | Length)?)'], ['ANSI', 'EMPTY'], ['Macintosh', 'EMPTY'], ['OEM', 'EMPTY'], ['UTF16', 'EMPTY'], ['UTF7', 'EMPTY'], ['UTF8', 'EMPTY'],
  ['VariableLength', '(ColumnDelimiter?, RecordDelimiter?, TextEncapsulator?, ((VariablePrimaryKey+, VariableColumn*) | (VariableColumn+)), ForeignKey*)'], ['FixedLength', '((Length | RecordDelimiter)?, ((FixedPrimaryKey+, FixedColumn*) | (FixedColumn+)), ForeignKey*)'],
  ...['VariablePrimaryKey', 'VariableColumn'].map((n): [string, string] => [n, '(Name, Description?, (Numeric | (AlphaNumeric, MaxLength?) | Date), Map*)']), ...['FixedPrimaryKey', 'FixedColumn'].map((n): [string, string] => [n, '(Name, Description?, (Numeric | AlphaNumeric | Date), Map*, FixedRange)']),
  ['FixedRange', '(From, (To | Length))'], ['AlphaNumeric', 'EMPTY'], ['Date', '(Format?)'], ['Numeric', '((ImpliedAccuracy | Accuracy)?)'], ['Map', '(Description?, From, To)'], ['ForeignKey', '(Name+, References, Alias*)'], ['Alias', '(From, To)'],
]
/** Grammatik des Beschreibungsstandards für die Datenträgerüberlassung. Prüfprogramme erwarten sie neben der index.xml. `Media` ist gleichbedeutend, aber eindeutig formuliert, weil strenge XML-Prüfer die übliche Fassung ablehnen. */
export const DTD = [...MODELS.map(([n, m]) => `<!ELEMENT ${n} ${m}>`), ...TEXTS.split(' ').map((n) => `<!ELEMENT ${n} (#PCDATA)>`)].join('\r\n') + '\r\n'
