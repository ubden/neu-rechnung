/** Häufige Einheiten nach UN/ECE Rec. 20/21 */
export const UNITS: { code: string; de: string; en: string; tr: string }[] = [
  { code: 'C62', de: 'Stück', en: 'pcs', tr: 'Adet' }, { code: 'HUR', de: 'Std.', en: 'hrs', tr: 'Saat' }, { code: 'DAY', de: 'Tag(e)', en: 'day(s)', tr: 'Gün' },
  { code: 'MON', de: 'Monat(e)', en: 'month(s)', tr: 'Ay' }, { code: 'ANN', de: 'Jahr(e)', en: 'year(s)', tr: 'Yıl' }, { code: 'LS', de: 'pauschal', en: 'flat rate', tr: 'Götürü' },
  { code: 'KGM', de: 'kg', en: 'kg', tr: 'kg' }, { code: 'GRM', de: 'g', en: 'g', tr: 'g' }, { code: 'TNE', de: 't', en: 't', tr: 't' },
  { code: 'MTR', de: 'm', en: 'm', tr: 'm' }, { code: 'MTK', de: 'm²', en: 'm²', tr: 'm²' }, { code: 'MTQ', de: 'm³', en: 'm³', tr: 'm³' },
  { code: 'LTR', de: 'l', en: 'l', tr: 'l' }, { code: 'MLT', de: 'ml', en: 'ml', tr: 'ml' }, { code: 'CMT', de: 'cm', en: 'cm', tr: 'cm' }, { code: 'KMT', de: 'km', en: 'km', tr: 'km' }, { code: 'KWH', de: 'kWh', en: 'kWh', tr: 'kWh' },
  { code: 'XPK', de: 'Paket', en: 'package', tr: 'Paket' }, { code: 'SET', de: 'Set', en: 'set', tr: 'Set' }, { code: 'PR', de: 'Paar', en: 'pair', tr: 'Çift' },
  { code: 'MIN', de: 'Min.', en: 'min', tr: 'Dk.' }, { code: 'WEE', de: 'Woche(n)', en: 'week(s)', tr: 'Hafta' }, { code: 'P1', de: '%', en: '%', tr: '%' },
]
export const unitLabel = (code: string, lang: 'de' | 'en' | 'tr' = 'de'): string => UNITS.find((u) => u.code === code)?.[lang] ?? code
