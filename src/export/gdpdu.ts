/**
 * Beschreibungsstandard für die Datenträgerüberlassung: index.xml und DTD zu Listen im CSV-Format. Prüfprogramme der Finanzverwaltung lesen die Listen damit von selbst ein.
 */
import { dec } from '../core/calc.ts'

/** Typ: A = Text mit Höchstlänge, N = Zahl mit Nachkommastellen (ohne Angabe: ganze Zahl), D = Tag als JJJJ-MM-TT */
export type Column = readonly [name: string, type: string, text: string]
export interface TableInfo { file: string; name: string; text: string; columns: readonly Column[] }
export const DTD_NAME = 'gdpdu-01-09-2004.dtd'

export const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
/** Text ohne Umbrüche, die Zeilen einer Liste sonst zerreißen würden */
export const quoted = (v: string) => `"${v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/"/g, '""')}"`
const type = (t: string) => (t[0] === 'A' ? `          <AlphaNumeric/>\n          <MaxLength>${t.slice(1)}</MaxLength>` : t === 'D' ? '          <Date>\n            <Format>YYYY-MM-DD</Format>\n          </Date>' : t.length > 1 ? `          <Numeric>\n            <Accuracy>${t.slice(1)}</Accuracy>\n          </Numeric>` : '          <Numeric/>')
const col = ([n, t, d]: Column) => `        <VariableColumn>\n          <Name>${xml(n)}</Name>\n          <Description>${xml(d)}</Description>\n${type(t)}\n        </VariableColumn>`
const table = (t: TableInfo) => `    <Table>\n      <URL>${xml(t.file)}</URL>\n      <Name>${xml(t.name)}</Name>\n      <Description>${xml(t.text)}</Description>\n      <UTF8/>\n      <DecimalSymbol>,</DecimalSymbol>\n      <DigitGroupingSymbol>.</DigitGroupingSymbol>\n      <Range>\n        <From>2</From>\n      </Range>\n      <VariableLength>\n        <ColumnDelimiter>;</ColumnDelimiter>\n        <RecordDelimiter>&#xD;&#xA;</RecordDelimiter>\n        <TextEncapsulator>"</TextEncapsulator>\n${t.columns.map(col).join('\n')}\n      </VariableLength>\n    </Table>`
export const indexXml = (o: { company?: { name?: string; zip?: string; city?: string }; comment: string; media: string; tables: TableInfo[] }): string =>
  `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE DataSet SYSTEM "${DTD_NAME}">\n<DataSet>\n  <Version>1.0</Version>\n  <DataSupplier>\n    <Name>${xml(o.company?.name ?? '')}</Name>\n    <Location>${xml(`${o.company?.zip ?? ''} ${o.company?.city ?? ''}`.trim())}</Location>\n    <Comment>${xml(o.comment)}</Comment>\n  </DataSupplier>\n  <Media>\n    <Name>${xml(o.media)}</Name>\n${o.tables.map(table).join('\n')}\n  </Media>\n</DataSet>\n`

export type Cell = string | number | null | undefined
/** Liste für das Archiv. Bei den Spaltentypen ergibt sich die Länge von `A` und die Zahl der Nachkommastellen von `N*` aus den Daten. */
export interface List extends TableInfo { rows: Cell[][] }
export function describe(l: List): TableInfo {
  const places = (v: Cell) => (v === null || v === undefined || v === '' ? 0 : (dec(String(v)).toFixed().split('.')[1] ?? '').length), max = (i: number, f: (v: Cell) => number) => l.rows.reduce((m, r) => Math.max(m, f(r[i])), 0)
  return { file: l.file, name: l.name, text: l.text, columns: l.columns.map(([n, t, d], i): Column => [n, t === 'A' ? `A${Math.max(1, max(i, (v) => String(v ?? '').length))}` : t === 'N*' ? `N${max(i, places) || ''}` : t, d]) }
}
/** Die Kopfzeile steht für Menschen darin, Prüfprogramme beginnen laut index.xml in der zweiten Zeile. */
export function listCsv(l: List): string {
  const { columns } = describe(l), cell = (v: Cell, t: string) => (v === null || v === undefined || v === '' ? '' : t[0] === 'A' ? quoted(String(v)) : t === 'D' ? String(v).slice(0, 10) : dec(String(v)).toFixed(Number(t.slice(1) || 0)).replace('.', ','))
  return `\ufeff${[columns.map(([n]) => quoted(n)).join(';'), ...l.rows.map((r) => columns.map(([, t], i) => cell(r[i], t)).join(';'))].join('\r\n')}\r\n`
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
