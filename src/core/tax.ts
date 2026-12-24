import type { HomeTaxCase, OssCase, TaxCase } from './types.ts'

export interface TaxCaseDef {
  /** UNCL5305 */
  category: 'S' | 'Z' | 'E' | 'AE' | 'K' | 'G' | 'O'
  rate: string
  /** Pflichttext auf dem Beleg (BT-120) */
  noteDe?: string
  noteTr?: string
  vatex?: string
  labelDe: string
  labelTr: string
}

export const TAX: Record<HomeTaxCase, TaxCaseDef> = {
  S19: { category: 'S', rate: '19', labelDe: '19 % USt.', labelTr: '%19 KDV' },
  S7: { category: 'S', rate: '7', labelDe: '7 % USt.', labelTr: '%7 KDV' },
  Z0: {
    category: 'Z', rate: '0', labelDe: '0 % (Photovoltaik, § 12 Abs. 3)', labelTr: '%0 (fotovoltaik, § 12 Abs. 3)',
    noteDe: 'Umsatzsteuersatz 0 % gemäß § 12 Abs. 3 UStG', noteTr: '§ 12 Abs. 3 UStG gereği %0 KDV',
  },
  KU: {
    category: 'E', rate: '0', labelDe: 'Kleinunternehmer (§ 19)', labelTr: 'Küçük işletme (§ 19)',
    noteDe: 'Steuerfreier Umsatz gemäß § 19 Abs. 1 UStG (Kleinunternehmerregelung)', noteTr: '§ 19 UStG küçük işletme muafiyeti, KDV uygulanmaz',
  },
  RC13B: {
    category: 'AE', rate: '0', labelDe: 'Reverse Charge (§ 13b)', labelTr: 'Vergi alıcıda (§ 13b)', vatex: 'VATEX-EU-AE',
    noteDe: 'Steuerschuldnerschaft des Leistungsempfängers', noteTr: 'KDV borçlusu hizmeti alandır (§ 13b UStG)',
  },
  RC_EU: {
    category: 'AE', rate: '0', labelDe: 'Leistung an EU-Unternehmen (§ 3a Abs. 2)', labelTr: 'AB işletmesine hizmet (§ 3a Abs. 2)', vatex: 'VATEX-EU-AE',
    noteDe: 'Steuerschuldnerschaft des Leistungsempfängers', noteTr: 'KDV borçlusu hizmeti alandır (AB)',
  },
  IC: {
    category: 'K', rate: '0', labelDe: 'Innergemeinschaftliche Lieferung', labelTr: 'AB içi teslim', vatex: 'VATEX-EU-IC',
    noteDe: 'Steuerfreie innergemeinschaftliche Lieferung (§ 4 Nr. 1b i. V. m. § 6a UStG)', noteTr: 'AB içi teslim, KDV\'den muaf',
  },
  EX: {
    category: 'G', rate: '0', labelDe: 'Ausfuhr (Drittland)', labelTr: 'İhracat (AB dışı)', vatex: 'VATEX-EU-G',
    noteDe: 'Steuerfreie Ausfuhrlieferung (§ 4 Nr. 1a i. V. m. § 6 UStG)', noteTr: 'İhracat teslimi, KDV\'den muaf',
  },
  E4: {
    category: 'E', rate: '0', labelDe: 'Steuerfrei nach § 4 UStG', labelTr: '§ 4 UStG muafiyeti',
    noteDe: 'Steuerfreier Umsatz gemäß § 4 UStG', noteTr: '§ 4 UStG gereği KDV\'den muaf',
  },
  MARGIN_USED: {
    category: 'E', rate: '0', labelDe: 'Differenzbesteuerung: Gebrauchtgegenstände (§ 25a)', labelTr: 'Fark vergilendirmesi: ikinci el (§ 25a)', vatex: 'VATEX-EU-F',
    noteDe: 'Gebrauchtgegenstände/Sonderregelung', noteTr: 'İkinci el eşya, özel düzenleme (§ 25a)',
  },
  MARGIN_ART: {
    category: 'E', rate: '0', labelDe: 'Differenzbesteuerung: Kunstgegenstände (§ 25a)', labelTr: 'Fark vergilendirmesi: sanat eseri (§ 25a)', vatex: 'VATEX-EU-I',
    noteDe: 'Kunstgegenstände/Sonderregelung', noteTr: 'Sanat eseri, özel düzenleme (§ 25a)',
  },
  MARGIN_ANTIQUE: {
    category: 'E', rate: '0', labelDe: 'Differenzbesteuerung: Sammlungsstücke und Antiquitäten (§ 25a)', labelTr: 'Fark vergilendirmesi: antika (§ 25a)', vatex: 'VATEX-EU-J',
    noteDe: 'Sammlungsstücke und Antiquitäten/Sonderregelung', noteTr: 'Koleksiyon ve antika, özel düzenleme (§ 25a)',
  },
  TRAVEL: {
    category: 'E', rate: '0', labelDe: 'Reiseleistungen (§ 25)', labelTr: 'Seyahat hizmeti (§ 25)', vatex: 'VATEX-EU-D',
    noteDe: 'Sonderregelung für Reisebüros', noteTr: 'Seyahat acenteleri özel düzenlemesi (§ 25)',
  },
  TRIANGLE: {
    category: 'AE', rate: '0', labelDe: 'Innergemeinschaftliches Dreiecksgeschäft (§ 25b)', labelTr: 'AB üçgen işlemi (§ 25b)', vatex: 'VATEX-EU-AE',
    noteDe: 'Innergemeinschaftliches Dreiecksgeschäft (§ 25b UStG). Steuerschuldnerschaft des letzten Abnehmers', noteTr: 'AB üçgen işlemi, KDV borçlusu son alıcıdır',
  },
  O: {
    category: 'O', rate: '0', labelDe: 'Nicht steuerbar in Deutschland', labelTr: 'Almanya\'da vergiye tabi değil', vatex: 'VATEX-EU-O',
    noteDe: 'Nicht im Inland steuerbare Leistung', noteTr: 'Almanya\'da KDV\'ye tabi olmayan hizmet',
  },
}

export const ossCase = (land: string, rate: string): OssCase => `OSS:${land}:${rate}`
/** Land und Satz eines Fernverkaufs, sonst nichts */
export const ossOf = (t: string): { land: string; rate: string } | undefined => { const m = /^OSS:([A-Z]{2}):(\d+(?:\.\d+)?)$/.exec(t); return m ? { land: m[1], rate: m[2] } : undefined }
const names = new Map<string, Intl.DisplayNames>()
export const landName = (code: string, lang: 'de' | 'en' | 'tr' = 'de'): string => { let n = names.get(lang); if (!n) names.set(lang, n = new Intl.DisplayNames([lang], { type: 'region' })); try { return n.of(code) ?? code } catch { return code } }
/** Regeln eines Steuerfalls. Fernverkäufe in andere EU-Länder entstehen aus Land und Satz. */
export function taxOf(t: TaxCase): TaxCaseDef {
  const o = ossOf(t)
  if (!o) return TAX[t as HomeTaxCase]
  const de = o.rate.replace('.', ',')
  return {
    category: 'S', rate: o.rate, labelDe: `${de} % USt. ${landName(o.land)} (OSS)`, labelTr: `%${de} KDV, ${landName(o.land, 'tr')} (OSS)`,
    noteDe: `Umsatzsteuer des Bestimmungslandes ${landName(o.land)}, gemeldet über das One-Stop-Shop-Verfahren (§ 18j UStG)`, noteTr: `Varış ülkesi ${landName(o.land, 'tr')} KDV'si, One-Stop-Shop ile beyan edilir (§ 18j UStG)`,
  }
}

export const needsPartnerVatId = (t: TaxCase) => ['RC13B', 'RC_EU', 'IC', 'TRIANGLE'].includes(t)
