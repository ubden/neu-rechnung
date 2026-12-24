import type { Lang3 } from './types.ts'

/** Eine Kategorie gehört zu genau einer Zeile der Anlage EÜR. `row` ist die Zeile im Vordruck 2025, siehe rowIn(). */
export interface Category {
  label: Lang3
  dir: 'out' | 'in'
  group: 'buy' | 'office' | 'room' | 'travel' | 'people' | 'rest' | 'neutral' | 'income'
  row?: number
  /** Vorschlag für den Steuersatz. Ohne Angabe gibt es hier nie einen Vorsteuerabzug. */
  tax?: '19' | '7' | '0'
  /** Pauschale je Tag oder Kilometer */
  per?: { rate: string; unit: 'day' | 'km' }
  /** Braucht keinen fremden Beleg */
  free?: true
  /** Abziehbarer Anteil in Prozent, der Rest erscheint nur als Hinweis */
  share?: number
}
const l = (de: string, tr: string, en: string): Lang3 => ({ de, tr, en })
export const CATEGORIES = {
  goods: { group: 'buy', dir: 'out', row: 27, tax: '19', label: l('Waren und Material', 'Mal ve malzeme', 'Goods and materials') },
  services: { group: 'buy', dir: 'out', row: 29, tax: '19', label: l('Fremdleistungen, Subunternehmer', 'Dış hizmet, taşeron', 'Subcontracted services') },
  gwg: { group: 'buy', dir: 'out', row: 36, tax: '19', label: l('Geräte und Möbel bis 800 € netto', 'Net 800 €’ya kadar cihaz ve mobilya', 'Equipment up to €800 net') },
  asset: { group: 'buy', dir: 'out', row: 33, tax: '19', label: l('Anschaffung über 800 € netto (Abschreibung)', 'Net 800 € üzeri alım (amortisman)', 'Purchase over €800 net (depreciation)') },
  office: { group: 'office', dir: 'out', row: 51, tax: '19', label: l('Bürobedarf, Porto, Fachliteratur', 'Kırtasiye, posta, mesleki yayın', 'Office supplies, postage, books') },
  it: { group: 'office', dir: 'out', row: 50, tax: '19', label: l('Software und EDV', 'Yazılım ve bilişim', 'Software and IT') },
  telecom: { group: 'office', dir: 'out', row: 43, tax: '19', label: l('Telefon und Internet', 'Telefon ve internet', 'Phone and internet') },
  ads: { group: 'office', dir: 'out', row: 54, tax: '19', label: l('Werbung', 'Reklam', 'Advertising') },
  advice: { group: 'office', dir: 'out', row: 46, tax: '19', label: l('Steuerberatung, Recht, Buchführung', 'Mali müşavir, hukuk, muhasebe', 'Tax and legal advice, bookkeeping') },
  training: { group: 'office', dir: 'out', row: 45, tax: '19', label: l('Fortbildung', 'Mesleki eğitim', 'Training') },
  shipping: { group: 'office', dir: 'out', row: 53, tax: '19', label: l('Verpackung und Versand', 'Ambalaj ve kargo', 'Packaging and shipping') },
  rent: { group: 'room', dir: 'out', row: 39, tax: '0', label: l('Miete für Geschäftsräume', 'İşyeri kirası', 'Rent for business premises') },
  premises: { group: 'room', dir: 'out', row: 41, tax: '19', label: l('Strom, Heizung, Reinigung, Nebenkosten', 'Elektrik, ısıtma, temizlik, aidat', 'Power, heating, cleaning, utilities') },
  homeoffice: { group: 'room', dir: 'out', row: 66, per: { rate: '6', unit: 'day' }, free: true, label: l('Homeoffice-Pauschale (6 € je Tag)', 'Ev ofis götürü gideri (günde 6 €)', 'Home office allowance (€6 a day)') },
  repair: { group: 'room', dir: 'out', row: 48, tax: '19', label: l('Reparatur und Wartung (ohne Kfz)', 'Onarım ve bakım (araç hariç)', 'Repairs and maintenance (not vehicles)') },
  leasing: { group: 'room', dir: 'out', row: 47, tax: '19', label: l('Miete und Leasing von Geräten', 'Cihaz kirası ve leasing', 'Equipment rental and leasing') },
  waste: { group: 'room', dir: 'out', row: 52, tax: '19', label: l('Entsorgung', 'Atık bertarafı', 'Waste disposal') },
  car: { group: 'travel', dir: 'out', row: 70, tax: '19', label: l('Tanken, Werkstatt, Bahn, Flug, Taxi', 'Yakıt, servis, tren, uçak, taksi', 'Fuel, garage, train, flight, taxi') },
  car_tax: { group: 'travel', dir: 'out', row: 69, tax: '0', label: l('Kfz-Steuer, Kfz-Versicherung, Maut', 'Araç vergisi, sigortası, otoyol', 'Vehicle tax, insurance, tolls') },
  car_lease: { group: 'travel', dir: 'out', row: 68, tax: '19', label: l('Kfz-Leasing', 'Araç leasing', 'Vehicle leasing') },
  mileage: { group: 'travel', dir: 'out', row: 71, per: { rate: '0.30', unit: 'km' }, free: true, label: l('Dienstfahrt mit dem Privatwagen (0,30 € je km)', 'Özel araçla iş yolculuğu (km başına 0,30 €)', 'Business trip in a private car (€0.30 per km)') },
  hotel: { group: 'travel', dir: 'out', row: 44, tax: '7', label: l('Hotel und Reisenebenkosten', 'Otel ve seyahat yan giderleri', 'Hotel and incidental travel costs') },
  perdiem: { group: 'travel', dir: 'out', row: 64, free: true, label: l('Verpflegungspauschale auf Reisen', 'Seyahatte yemek götürü gideri', 'Meal allowance when travelling') },
  // Seit 1.1.2026 gilt für Speisen im Restaurant 7 Prozent, für Getränke weiterhin 19 Prozent.
  meals: { group: 'travel', dir: 'out', row: 63, tax: '7', share: 70, label: l('Bewirtung von Geschäftspartnern', 'İş ortaklarını ağırlama', 'Business meals') },
  staff: { group: 'people', dir: 'out', row: 30, free: true, label: l('Löhne, Gehälter, Sozialabgaben', 'Ücret, maaş, sosyal primler', 'Wages, salaries, social security') },
  gifts: { group: 'people', dir: 'out', row: 62, tax: '19', label: l('Geschenke bis 50 € je Person und Jahr', 'Kişi başı yılda 50 €’ya kadar hediye', 'Gifts up to €50 per person and year') },
  gifts_over: { group: 'people', dir: 'out', share: 0, label: l('Geschenke über 50 € (nicht abziehbar)', '50 € üzeri hediye (gider yazılamaz)', 'Gifts over €50 (not deductible)') },
  fees: { group: 'rest', dir: 'out', row: 49, tax: '0', label: l('Versicherungen, Beiträge, Gebühren', 'Sigorta, aidat, harçlar', 'Insurance, memberships, fees') },
  interest: { group: 'rest', dir: 'out', row: 56, free: true, label: l('Zinsen', 'Faiz', 'Interest') },
  other: { group: 'rest', dir: 'out', row: 60, tax: '19', label: l('Übrige Kosten, Kontogebühren', 'Diğer giderler, hesap ücretleri', 'Other costs, bank charges') },
  vat_paid: { group: 'rest', dir: 'out', row: 58, free: true, label: l('Umsatzsteuer an das Finanzamt', 'Vergi dairesine ödenen KDV', 'VAT paid to the tax office') },
  nondeduct: { group: 'rest', dir: 'out', share: 0, free: true, label: l('Gewerbesteuer, Bußgelder (nicht abziehbar)', 'Ticaret vergisi, para cezası (gider yazılamaz)', 'Trade tax, fines (not deductible)') },
  private: { group: 'neutral', dir: 'out', free: true, label: l('Privat (Entnahme oder Einlage)', 'Özel (çekiş veya koyuş)', 'Private (withdrawal or contribution)') },
  transfer: { group: 'neutral', dir: 'out', free: true, label: l('Umbuchung, Darlehen', 'Hesaplar arası aktarım, kredi', 'Transfer between accounts, loan') },
  income: { group: 'income', dir: 'in', row: 15, tax: '19', label: l('Andere Einnahme', 'Diğer gelir', 'Other income') },
  asset_sale: { group: 'income', dir: 'in', row: 19, tax: '19', label: l('Verkauf von Anlagegütern', 'Demirbaş satışı', 'Sale of fixed assets') },
  vat_refund: { group: 'income', dir: 'in', row: 18, free: true, label: l('Umsatzsteuer vom Finanzamt zurück', 'Vergi dairesinden KDV iadesi', 'VAT refund from the tax office') },
} as const satisfies Record<string, Category>
export type CategoryId = keyof typeof CATEGORIES
export const category = (id: CategoryId): Category => CATEGORIES[id]
export const isCategory = (s: unknown): s is CategoryId => typeof s === 'string' && Object.hasOwn(CATEGORIES, s)
export const GROUPS = ['buy', 'office', 'room', 'travel', 'people', 'rest', 'neutral', 'income'] as const

/** Vordrucke, deren Zeilen geprüft sind (BMF-Schreiben vom 29.08.2025 und 01.09.2026). */
export const FORMS = [2025, 2026] as const
export const formYear = (year: number): number => Math.min(Math.max(year, FORMS[0]), FORMS[FORMS.length - 1])
/** 2026 kam eine Zeile für die Landwirtschaft dazu: Waren stehen dort in Zeile 29, alle Ausgaben danach eine Zeile tiefer. Die Einnahmen blieben gleich. */
export const rowIn = (year: number, row: number): number => (formYear(year) < 2026 || row < 27 ? row : row === 27 ? 29 : row + 1)

/** Bekannte Namen im Verwendungszweck. Das Ergebnis ist immer nur ein Vorschlag. */
const WORDS: [RegExp, CategoryId, ('19' | '7' | '0')?][] = [
  [/finanzamt|finanzkasse|steuerkasse|landesoberkasse/, 'vat_paid'],
  [/kfz.?steuer|kraftfahrzeugsteuer|bundeskasse.*kraftf|toll collect|autobahn maut/, 'car_tax'],
  [/kfz.?versicherung|huk.?coburg|autoversicherung/, 'car_tax'],
  [/telekom|vodafone|telefonica|o2 online|1&1|1und1|congstar|freenet|sipgate|unitymedia|m.?net tele|netcologne|ewe tel|easybell/, 'telecom'],
  [/hetzner|strato|ionos|all.?inkl|netcup|microsoft|adobe|google cloud|google workspace|github|atlassian|dropbox|openai|anthropic|lexware|sevdesk|datev/, 'it'],
  [/google ads|meta platforms|facebook|instagram|linkedin|druckerei|flyeralarm|wirmachendruck|vistaprint/, 'ads'],
  [/db vertrieb|deutsche bahn|db fernverkehr|bvg|hvv|mvv|rmv|vrr|flixbus|flixtrain/, 'car', '7'],
  [/aral|shell|esso|total ?energies|jet tankstelle|tankstelle|avia|agip|eni deutschland|orlen|star tank|lufthansa|eurowings|ryanair|sixt|europcar|uber|free ?now|taxi|a\.?t\.?u\b/, 'car'],
  [/leasingrate|leasing bank|volkswagen leasing|bmw bank|mercedes.*leasing/, 'car_lease'],
  [/hotel|booking\.com|airbnb|motel one|ibis|accor/, 'hotel'],
  [/restaurant|gaststaette|gasthaus|trattoria|pizzeria/, 'meals'],
  [/dhl|dpd|hermes|gls |ups |fedex|versand|sendcloud/, 'shipping'],
  [/deutsche post/, 'office', '0'],
  [/staples|viking|boettcher|otto office|buerobedarf|schreibwaren|thalia/, 'office'],
  [/ihk|handwerkskammer|berufsgenossenschaft|bg bau|vbg|rundfunk|versicherung|allianz|axa|ergo|gothaer|hiscox|signal iduna|haftpflicht|innung|gema/, 'fees'],
  [/steuerberat|rechtsanwalt|notar|wirtschaftspruef|anwaltskanzlei/, 'advice'],
  [/lohn|gehalt|krankenkasse|aok|barmer|dak.?gesundheit|techniker|minijob|knappschaft|sozialvers|ikk|bkk/, 'staff'],
  [/stadtwerke|eon|e\.on|vattenfall|enbw|rwe|strom|gasabschlag|fernwaerme|wasserwerk|gebaeudereinigung/, 'premises'],
  [/miete|kaltmiete|pacht|immobilien|hausverwaltung/, 'rent'],
  [/kontofuehrung|entgeltabschluss|kontoabschluss|abschluss per|entgelt|girocard|sumup|paypal gebuehr|stripe/, 'other', '0'],
  [/zinsen|darlehenszins/, 'interest'],
  [/amtsgericht|bussgeld|gewerbesteuer|stadtkasse/, 'nondeduct'],
  [/seminar|weiterbildung|fortbildung|akademie/, 'training'],
  [/entsorgung|abfall|recycling/, 'waste'],
  [/hornbach|bauhaus|obi |toom|hagebau|grosshandel|metro |wuerth|conrad electronic/, 'goods'],
]
export const fold = (s: string): string => s.toLocaleLowerCase('de').replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').replaceAll('ß', 'ss').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i')
export function guessCategory(text: string, inflow = false): { category: CategoryId; tax: '19' | '7' | '0' } | null {
  const s = fold(text)
  if (inflow) return /finanzamt|finanzkasse|steuerkasse/.test(s) ? { category: 'vat_refund', tax: '0' } : null
  const hit = WORDS.find(([re]) => re.test(s))
  return hit ? { category: hit[1], tax: hit[2] ?? category(hit[1]).tax ?? '0' } : null
}

const LEGAL = /\b(gmbh|mbh|ag|kg|ug|ohg|gbr|ek|ev|eg|se|co|inc|ltd|haftungsbeschraenkt|und|and|the)\b/g
/** Name ohne Rechtsform und Satzzeichen, zum Vergleichen */
/** Überschrift eines Eintrags. Fahrten und Pauschalen haben keinen Lieferanten, dort steht Ziel oder Anlass. */
export const entryTitle = (e: { category: CategoryId; supplier: string; note: string }): string => ((category(e.category).per || e.category === 'perdiem') && e.note) || e.supplier
export const bareName = (s: string): string => fold(s).replace(/[^a-z0-9]+/g, ' ').replace(LEGAL, ' ').replace(/\s+/g, ' ').trim()

/** Zahlungen vom 22.12. bis 10.01. können zum Nachbarjahr gehören (§ 11 EStG, regelmäßig wiederkehrend). */
export const nearTurn = (date: string): { other: number } | null => { const y = Number(date.slice(0, 4)), md = date.slice(5); return md <= '01-10' ? { other: y - 1 } : md >= '12-22' ? { other: y + 1 } : null }
export const effectiveYear = (date: string, taxYear: number | null): number => (taxYear !== null && nearTurn(date)?.other === taxYear ? taxYear : Number(date.slice(0, 4)))
