import { cleanCode } from './barcode.ts'
import { dec, m2, plain } from './calc.ts'
import type { ContentUnit, Goods } from './goods.ts'
import type { TaxCase } from './types.ts'
import { clean } from './clean.ts'
import { UNITS } from './units.ts'

/** Excel speichert je nach Einstellung UTF-8, UTF-16 oder Windows-1252. */
export function decodeText(b: Uint8Array): string {
  const as = (label: string, fatal = false) => clean(new TextDecoder(label, { fatal }).decode(b))
  if (b[0] === 0xff && b[1] === 0xfe) return as('utf-16le')
  if (b[0] === 0xfe && b[1] === 0xff) return as('utf-16be')
  try { return as('utf-8', true) } catch { return as('windows-1252') }
}
const SEPS = [';', ',', '\t', '|']
export function scan(text: string, sep: string, max = Infinity): string[][] {
  const rows: string[][] = []
  let row: string[] = [], cur = '', quoted = false
  const endRow = () => { row.push(cur.trim()); cur = ''; if (row.some((c) => c)) rows.push(row); row = [] }
  for (let i = 0; i < text.length && rows.length < max; i++) {
    const c = text[i]
    if (quoted) { if (c !== '"') cur += c; else if (text[i + 1] === '"') { cur += '"'; i++ } else quoted = false }
    else if (c === '"' && !cur.trim()) { cur = ''; quoted = true }
    else if (c === sep) { row.push(cur.trim()); cur = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; endRow() }
    else cur += c
  }
  if (rows.length < max && (cur || row.length)) endRow()
  return rows
}
/** Liest eine Tabelle. Das Trennzeichen ist das, bei dem die ersten Zeilen gleich viele und möglichst viele Spalten haben. */
export function parseCsv(input: string): { head: string[]; rows: string[][] } {
  let text = input.replace(/^\ufeff/, '')
  const given = /^sep=(.)\r?\n/i.exec(text)
  if (given) text = text.slice(given[0].length)
  const score = (s: string) => { const r = scan(text, s, 12), n = r[0]?.length ?? 0; return n > 1 ? r.filter((x) => x.length === n).length / r.length * 100 + n : 0 }
  const sep = given?.[1] ?? SEPS.map((s) => ({ s, n: score(s) })).sort((a, b) => b.n - a.n)[0].s
  const [head = [], ...rows] = scan(text, sep)
  return { head, rows: rows.map((r) => head.map((_, i) => r[i] ?? '')) }
}

export const norm = (s: string) => s.toLocaleLowerCase('de').replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').replaceAll('ß', 'ss').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i').replace(/[^a-z0-9%]/g, '')
/** Übliche Spaltennamen in Deutsch, Englisch und Türkisch, das genauere Wort zuerst. */
export const COLUMNS = {
  contact: {
    customerNo: 'kundennummer kundennr kdnr kundenid debitor debitorennummer customernumber customerno customerid musterino nummer nr no', name: 'firma firmenname unternehmen organisation organization company companyname firmaname name1 kunde kundenname customer customername unvan firmaadi musteri name ad',
    firstName: 'vorname firstname givenname isim', lastName: 'nachname familienname lastname surname soyad soyisim', contactName: 'ansprechpartner kontaktperson kontakt contactperson contactname contact ilgilikisi yetkili',
    street: 'strasse strassehausnummer strassenr anschrift adresse street address address1 streetaddress cadde adres', houseNo: 'hausnummer hausnr hnr housenumber', street2: 'adresszusatz zusatz adresse2 address2 street2 adreseki', zip: 'plz postleitzahl zip zipcode postcode postalcode postakodu', city: 'ort stadt city town sehir il',
    country: 'land laendercode landcode country countrycode ulke', email: 'email emailadresse mail emailaddress eposta epostaadresi', phone: 'telefon telefonnummer tel telefon1 phone phonenumber mobil mobile telefonno', vatId: 'ustidnr ustid umsatzsteuerid umsatzsteueridentnummer vatid vatnumber vat ustidentnr kdvno', taxNumber: 'steuernummer steuernr taxnumber taxid vergino', iban: 'iban', bic: 'bic swift swiftbic', leitwegId: 'leitwegid leitweg', note: 'notiz bemerkung bemerkungen notizen kommentar note notes comment not',
  },
  product: {
    name: 'bezeichnung artikelbezeichnung artikelname produktname artikel produkt leistung titel name title productname product item urun urunadi hizmet ad', articleNo: 'artikelnummer artikelnr artnr produktnummer sku articlenumber itemnumber productnumber urunno stokkodu nummer nr', description: 'beschreibung langtext artikelbeschreibung description aciklama',
    unit: 'einheit mengeneinheit me unit birim', price: 'preisnetto nettopreis vknetto verkaufspreisnetto einzelpreisnetto netto netprice unitprice netfiyat verkaufspreis vk einzelpreis preis price fiyat', grossPrice: 'preisbrutto bruttopreis vkbrutto verkaufspreisbrutto einzelpreisbrutto brutto grossprice brutfiyat', tax: 'ust ustsatz mwst mwstsatz umsatzsteuer steuersatz steuer ust% mwst% vatrate vat taxrate tax kdv kdvorani',
    gtin: 'gtin ean eancode ean13 barcode strichcode upc gtin13 barkod', stock: 'bestand lagerbestand lagermenge menge anzahl stock quantity qty onhand stok stokadedi stokmiktari', minStock: 'mindestbestand meldebestand minbestand minstock reorderpoint reorderlevel asgaristok minstok', cost: 'einkaufspreis ek eknetto einkaufspreisnetto einstandspreis cost costprice purchaseprice alisfiyati maliyet',
    content: 'inhalt fuellmenge packungsgroesse grundpreismenge content packsize netcontent icerik', group: 'warengruppe kategorie gruppe category group producttype productgroup urungrubu kategori', deposit: 'pfand deposit depozito',
  },
} as const
export type ImportKind = keyof typeof COLUMNS
export type Field<K extends ImportKind> = keyof (typeof COLUMNS)[K] & string
export type Mapping = Record<string, number>

/** Ordnet Spalten zu. Jede Spalte wird höchstens einmal verwendet, -1 bedeutet: nicht vorhanden. */
export function guessMapping(kind: ImportKind, head: string[]): Mapping {
  const cols = head.map(norm), used = new Set<number>(), out: Mapping = {}, fields = Object.entries(COLUMNS[kind]) as [string, string][]
  const take = (f: string, i: number) => { if (i >= 0 && !(f in out)) { out[f] = i; used.add(i) } }
  // Zuerst genaue Treffer in der Reihenfolge der Genauigkeit, danach Wortanfänge wie "Straße (Rechnung)".
  for (let rank = 0; rank < 24; rank++) for (const [f, words] of fields) { const w = words.split(' ')[rank]; if (w && !(f in out)) take(f, cols.findIndex((c, i) => c === w && !used.has(i))) }
  for (const [f, words] of fields) if (!(f in out)) for (const w of words.split(' ')) if (w.length > 3 && !(f in out)) take(f, cols.findIndex((c, i) => !used.has(i) && c.startsWith(w)))
  for (const [f] of fields) out[f] ??= -1
  return out
}

/** Preise einer Spalte: Kommt irgendwo ein Komma als Dezimalzeichen vor, trennt der Punkt Tausender. */
export function parseNumbers(values: string[]): (string | null)[] {
  const raw = values.map((v) => v.replace(/[^\d.,+-]/g, '')), comma = raw.some((v) => /,\d{1,2}$/.test(v) || /\.\d{3},/.test(v)), dots = raw.filter((v) => v.includes('.') && !v.includes(','))
  const thousands = comma || (dots.length > 0 && dots.every((v) => /^[+-]?\d{1,3}(\.\d{3})+$/.test(v)))
  return raw.map((v) => {
    if (!/\d/.test(v)) return null
    const x = /,\d{3}\.\d+$/.test(v) ? v.replaceAll(',', '') : thousands ? v.replaceAll('.', '').replace(',', '.') : v.replace(',', '.')
    return /^[+-]?\d*\.?\d+$/.test(x) || /^[+-]?\d+\.$/.test(x) ? plain(dec(x)) : null
  })
}
const UNIT_WORDS: Record<string, string> = { stk: 'C62', stck: 'C62', stueck: 'C62', st: 'C62', piece: 'C62', pieces: 'C62', pcs: 'C62', adet: 'C62', h: 'HUR', std: 'HUR', stunde: 'HUR', stunden: 'HUR', hour: 'HUR', hours: 'HUR', saat: 'HUR', tag: 'DAY', tage: 'DAY', day: 'DAY', monat: 'MON', monate: 'MON', month: 'MON', jahr: 'ANN', pauschal: 'LS', pauschale: 'LS', psch: 'LS', qm: 'MTK', m2: 'MTK', cbm: 'MTQ', m3: 'MTQ', liter: 'LTR', ltr: 'LTR', meter: 'MTR', lfm: 'MTR', lfdm: 'MTR', kilogramm: 'KGM', gramm: 'GRM', pkt: 'XPK', paket: 'XPK', packung: 'XPK', pack: 'XPK', satz: 'SET', paar: 'PR', minute: 'MIN', minuten: 'MIN', min: 'MIN', woche: 'WEE' }
export function parseUnit(s: string): string {
  const v = s.trim().replace('²', '2').replace('³', '3'), n = norm(v)
  return UNITS.find((u) => u.code === v.toUpperCase() || [u.de, u.en, u.tr].some((l) => norm(l.replace('²', '2').replace('³', '3')) === n))?.code ?? UNIT_WORDS[n] ?? 'C62'
}
let regions: Map<string, string> | undefined
export function parseCountry(s: string): string {
  const v = s.trim()
  if (!v) return 'DE'
  if (/^[A-Za-z]{2}$/.test(v)) return v.toUpperCase()
  if (!regions) {
    regions = new Map([['d', 'DE'], ['a', 'AT'], ['brd', 'DE'], ['deu', 'DE'], ['aut', 'AT'], ['che', 'CH']])
    const A = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
    for (const l of ['de', 'en', 'tr']) { const d = new Intl.DisplayNames([l], { type: 'region', fallback: 'none' }); for (const a of A) for (const b of A) { const n = d.of(a + b); if (n && !['EU', 'EZ', 'UN', 'ZZ'].includes(a + b)) regions.set(norm(n), a + b) } }
  }
  return regions.get(norm(v)) ?? 'DE'
}

export interface ContactRow { name: string; country: string; [k: string]: string | undefined }
export interface ProductRow extends Goods { description?: string; group?: string; cost?: string; minStock?: string; stock?: boolean; /** Bestand aus der Liste */ onHand?: string }
const cell = (r: string[], m: Mapping, f: string) => (m[f] >= 0 ? (r[m[f]] ?? '').trim() : '')
/** Liest Packungsinhalte wie "250 g", "0,75 l" oder "1.5 L". */
export function parseContent(s: string): { qty: string; unit: ContentUnit } | undefined {
  const x = /^([\d.,]+)\s*(kg|g|gr|ml|l|ltr|liter|cm|m|m2|m²|qm|m3|m³)\.?$/i.exec(s.trim()), n = x && parseNumbers([x[1]])[0]
  if (!x || !n || !dec(n).gt(0)) return undefined
  const unit = ({ kg: 'KGM', g: 'GRM', gr: 'GRM', ml: 'MLT', l: 'LTR', ltr: 'LTR', liter: 'LTR', cm: 'CMT', m: 'MTR', m2: 'MTK', 'm²': 'MTK', qm: 'MTK', m3: 'MTQ', 'm³': 'MTQ' } as const)[x[2].toLowerCase()]
  return unit && { qty: n, unit }
}
/** Zeilen ohne Namen werden ausgelassen und gezählt. */
export function toContacts(rows: string[][], m: Mapping): { list: ContactRow[]; skipped: number } {
  const list = rows.flatMap((r): ContactRow[] => {
    const v = (f: Field<'contact'>) => cell(r, m, f), person = [v('firstName'), v('lastName')].filter(Boolean).join(' '), name = v('name') || person
    if (!name) return []
    const c: ContactRow = { name, country: parseCountry(v('country')), contactName: v('contactName') || (v('name') && person !== name ? person : ''), street: [v('street'), v('houseNo')].filter(Boolean).join(' ') }
    for (const f of ['customerNo', 'street2', 'zip', 'city', 'email', 'phone', 'vatId', 'taxNumber', 'iban', 'bic', 'leitwegId', 'note'] as const) c[f] = v(f)
    // Excel macht aus 01067 die Zahl 1067.
    if (c.country === 'DE' && /^\d{4}$/.test(c.zip!)) c.zip = `0${c.zip}`
    return [Object.fromEntries(Object.entries(c).filter(([, x]) => x)) as ContactRow]
  })
  return { list, skipped: rows.length - list.length }
}
export function toProducts(rows: string[][], m: Mapping, small: boolean): { list: ProductRow[]; skipped: number } {
  const nums = (f: Field<'product'>) => parseNumbers(rows.map((r) => cell(r, m, f))), net = nums('price'), gross = nums('grossPrice'), stock = nums('stock'), min = nums('minStock'), cost = nums('cost'), deposit = nums('deposit')
  const list = rows.flatMap((r, i): ProductRow[] => {
    const v = (f: Field<'product'>) => cell(r, m, f), name = v('name'), rate = parseNumbers([v('tax')])[0]
    if (!name) return []
    const pct = rate === null ? null : dec(rate).gt(0) && dec(rate).lt(1) ? dec(rate).times(100) : dec(rate)
    const taxCase: TaxCase = small ? 'KU' : pct?.eq(7) ? 'S7' : pct?.eq(0) ? 'E4' : 'S19', factor = taxCase === 'S19' ? '1.19' : taxCase === 'S7' ? '1.07' : '1'
    const price = net[i] ?? (gross[i] === null ? '0' : plain(dec(gross[i]).div(factor).round(4)))
    const code = cleanCode(v('gtin')), content = parseContent(v('content'))
    // Aus einer langen Nummer macht Excel gern 4,00638E+12. Das ist keine GTIN mehr.
    return [{ name, unit: parseUnit(v('unit')), price, taxCase, ...(gross[i] !== null ? { gross: m2(dec(gross[i])) } : net[i] !== null ? { gross: undefined } : {}), ...(code && !/e\+/i.test(code) ? { gtin: code } : {}), ...(content ? { content } : {}), ...(v('group') ? { group: v('group') } : {}), ...(deposit[i] !== null && dec(deposit[i]).gt(0) ? { deposit: m2(dec(deposit[i])) } : {}), ...(cost[i] !== null ? { cost: cost[i]! } : {}), ...(min[i] !== null ? { minStock: min[i]!, stock: true } : {}), ...(stock[i] !== null && !dec(stock[i]).lt(0) ? { onHand: stock[i]!, stock: true } : {}), ...(v('description') ? { description: v('description') } : {}), ...(v('articleNo') ? { articleNo: v('articleNo') } : {}) }]
  })
  return { list, skipped: rows.length - list.length }
}
