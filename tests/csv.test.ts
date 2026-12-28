import { describe, expect, it } from 'vitest'
import { decodeText, guessMapping, parseCsv, parseNumbers, toProducts } from '../src/core/csv.ts'
import { AppError } from '../src/core/errors.ts'
import { importCsv, previewCsv } from '../src/service/csvimport.ts'
import { readXlsx } from '../src/service/xlsx.ts'
import { zip } from '../src/service/zip.ts'
import { newApp, onPg } from './service-helpers.ts'

const b = (s: string) => new TextEncoder().encode(s)
/** Speichert wie Excel in Westeuropa. */
const ansi = (s: string) => Uint8Array.from([...s], (c) => (c === '€' ? 0x80 : c.charCodeAt(0)))
const code = (f: () => unknown): string => { try { f(); return 'ok' } catch (e) { return e instanceof AppError ? e.code : (e as Error).message } }

const KUNDEN = 'Kundennummer;Firma;Vorname;Nachname;Straße;Hausnr.;PLZ;Ort;Land;E-Mail;USt-IdNr.;Bemerkung\r\n10007;Müller & Söhne GmbH;Eva;Müller;Hauptstr.;5a;01067;Dresden;Deutschland;info@mueller.example;DE123456788;"Zahlt gern; pünktlich"\r\n;;Ali;Öztürk;Ring;3;1010;Wien;Österreich;ali@example.org;;\r\n;;;;;;;;;;;\r\n;;;;Ohne Name;1;12345;Ort;;;;\r\n'

describe('Listen lesen', () => {
  it('erkennt Zeichensatz, Trennzeichen und Anführungszeichen', () => {
    for (const bytes of [b(KUNDEN), ansi(KUNDEN), b(`\ufeff${KUNDEN}`), new Uint8Array(Buffer.from(`\ufeff${KUNDEN}`, 'utf16le'))]) {
      const { head, rows } = parseCsv(decodeText(bytes))
      expect(head[4]).toBe('Straße'); expect(rows).toHaveLength(3); expect(rows[0][11]).toBe('Zahlt gern; pünktlich')
    }
    expect(parseCsv('name,price\n"Tisch ""Oslo"", groß",10.5').rows).toEqual([['Tisch "Oslo", groß', '10.5']])
    expect(parseCsv('sep=|\na|b\n1|2')).toEqual({ head: ['a', 'b'], rows: [['1', '2']] })
  })
  it('liest Zahlen in deutscher und englischer Schreibweise', () => {
    expect(parseNumbers(['1.234,50 €', '12,5', '1.000', 'abc'])).toEqual(['1234.5', '12.5', '1000', null])
    expect(parseNumbers(['1234.50', '12.5', '1,234.56'])).toEqual(['1234.5', '12.5', '1234.56'])
    expect(parseNumbers(['1.234', '12.000'])).toEqual(['1234', '12000'])
    expect(parseNumbers(['1.234', '12.5'])).toEqual(['1.234', '12.5'])
  })
  it('rechnet Bruttopreise um und erkennt Einheit und Steuersatz', () => {
    const { head, rows } = parseCsv('Artikelnr;Bezeichnung;Einheit;VK brutto;MwSt\nA1;Tisch;Stk;119,00;19 %\nA2;Buch;Stück;10,70;7\nA3;Beratung;Std.;;19')
    expect(toProducts(rows, guessMapping('product', head), false).list.map((p) => [p.articleNo, p.unit, Number(p.price), p.taxCase])).toEqual([['A1', 'C62', 100, 'S19'], ['A2', 'C62', 10, 'S7'], ['A3', 'HUR', 0, 'S19']])
    expect(toProducts(rows, guessMapping('product', head), true).list.every((p) => p.taxCase === 'KU')).toBe(true)
  })
})

/** Kleinste Excel-Datei mit den Eigenheiten echter Dateien: gemeinsame Texte, Inline-Texte, Lücken, Zahlen als Double. */
const xlsx = () => {
  const x = (body: string) => b(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${body}`)
  return zip([
    { name: 'xl/workbook.xml', data: x('<workbook xmlns:r="r"><sheets><sheet name="Artikel" sheetId="7" r:id="rId3"/><sheet name="Alt" sheetId="1" r:id="rId1"/></sheets></workbook>') },
    { name: 'xl/_rels/workbook.xml.rels', data: x('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId3" Target="worksheets/sheet2.xml"/></Relationships>') },
    { name: 'xl/sharedStrings.xml', data: x('<sst><si><t>Artikelnummer</t></si><si><t>Bezeichnung</t></si><si><r><t>Preis </t></r><r><rPr><b/></rPr><t>netto</t></r></si><si><t xml:space="preserve">Schrauben &amp; D&#252;bel </t></si><si/></sst>') },
    { name: 'xl/worksheets/sheet1.xml', data: x('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>falsches Blatt</t></is></c></row></sheetData></worksheet>') },
    { name: 'xl/worksheets/sheet2.xml', data: x('<worksheet><sheetData><row r="1" spans="1:4"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="s"><v>2</v></c></row><row r="2"><c r="A2"><v>100200</v></c><c r="B2" t="s"><v>3</v></c><c r="C2" s="4"/><c r="D2" s="1"><v>1.2349999999999999</v></c></row><row r="3"/><row r="4"><c r="B4" t="inlineStr"><is><t>Lampe</t></is></c><c r="D4" t="str"><f>A1</f><v>9.5</v></c></row></sheetData></worksheet>') },
  ].map((f) => ({ ...f })))
}
describe('Excel', () => {
  it('liest das erste Blatt der Mappe', () => {
    expect(readXlsx(xlsx())).toEqual([['Artikelnummer', 'Bezeichnung', '', 'Preis netto'], ['100200', 'Schrauben & Dübel', '', '1,235'], ['', 'Lampe', '', '9.5']])
    const p = previewCsv(newApp(), 'product', xlsx())
    expect(p).toMatchObject({ count: 2, known: 0, skipped: 0, mapping: { name: 1, articleNo: 0, price: 3, unit: -1 } })
    expect(p.sample[0]).toMatchObject({ articleNo: '100200', price: '1.235', unit: 'C62' })
  })
  it('meldet Dateien ohne Tabelle verständlich', () => {
    const app = newApp()
    expect([b(''), b('nur eine Zeile'), Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0])].map((f) => code(() => previewCsv(app, 'contact', f)))).toEqual(['csv_empty', 'csv_empty', 'csv_empty'])
  })
})

describe('Übernahme', () => {
  it('legt Kunden an, erkennt vorhandene wieder und vergibt keine Nummer doppelt', () => {
    const app = newApp()
    // Diese Nummer bekäme sonst ein automatisch nummerierter Kunde.
    app.saveContact({ name: 'Schon da', country: 'DE', zip: '10115', note: 'bleibt', eformat: 'zugferd' })
    const p = previewCsv(app, 'contact', ansi(KUNDEN))
    expect(p).toMatchObject({ count: 2, known: 0, skipped: 1 })
    expect(importCsv(app, 'contact', ansi(KUNDEN), p.mapping, true)).toEqual({ added: 2, updated: 0, skipped: 1 })
    const [m, o] = ['Müller & Söhne GmbH', 'Ali Öztürk'].map((n) => app.listContacts().find((c) => c.name === n)!)
    expect(m).toMatchObject({ customerNo: '10007', street: 'Hauptstr. 5a', zip: '01067', country: 'DE', contactName: 'Eva Müller', vatId: 'DE123456788', note: 'Zahlt gern; pünktlich' })
    expect(o).toMatchObject({ country: 'AT', zip: '1010', city: 'Wien' })
    const nos = app.listContacts().map((c) => c.customerNo); expect(new Set(nos).size).toBe(nos.length)
    // Zweiter Durchlauf: nichts doppelt, eigene Angaben bleiben, neue kommen dazu.
    app.saveContact({ ...m, eformat: 'xrechnung-cii', cc: 'buchhaltung@mueller.example' })
    const again = 'Kundennummer;Firma;Telefon\n10007;Müller & Söhne GmbH;0351 1234', q = previewCsv(app, 'contact', b(again))
    expect(q).toMatchObject({ count: 1, known: 1 })
    expect(importCsv(app, 'contact', b(again), q.mapping, false)).toEqual({ added: 0, updated: 0, skipped: 1 })
    expect(importCsv(app, 'contact', b(again), q.mapping, true)).toEqual({ added: 0, updated: 1, skipped: 0 })
    expect(app.listContacts().find((c) => c.id === m.id)).toMatchObject({ phone: '0351 1234', street: 'Hauptstr. 5a', eformat: 'xrechnung-cii', cc: 'buchhaltung@mueller.example' })
  })
  it('vergibt freie Kundennummern auch neben übernommenen', () => {
    const app = newApp()
    importCsv(app, 'contact', b('Name;Kundennummer\nA;10003\nB;10002'), guessMapping('contact', ['Name', 'Kundennummer']), true)
    expect(app.saveContact({ name: 'C', country: 'DE' }).customerNo).toBe('10004')
  })
  it('aktualisiert Preise von Artikeln und übernimmt 3000 Zeilen zügig', () => {
    const app = newApp(), f = (price: string) => b(`Artikelnummer;Bezeichnung;Beschreibung;Preis netto\n${Array.from({ length: 3000 }, (_, i) => `A-${i};Artikel ${i};Text;${price}`).join('\n')}`)
    const m = previewCsv(app, 'product', f('5,00')).mapping, t = Date.now()
    expect(importCsv(app, 'product', f('5,00'), m, true).added).toBe(3000)
    expect(importCsv(app, 'product', f('6,50'), m, true).updated).toBe(3000)
    expect(app.listProducts().every((p) => Number(p.price) === 6.5)).toBe(true)
    // Auf PostgreSQL geht jeder der rund 27.000 Befehle einzeln zum Server und zurück. Die eingebaute Testdatenbank läuft zudem als WebAssembly.
    expect(Date.now() - t).toBeLessThan(!onPg ? 8000 : process.env.NR_PG ? 20_000 : 40_000)
  })
})
