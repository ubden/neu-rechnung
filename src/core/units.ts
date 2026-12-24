/** Häufige Einheiten nach UN/ECE Rec. 20/21 */
export const UNITS: { code: string; de: string; tr: string }[] = [
  { code: 'C62', de: 'Stück', tr: 'Adet' }, { code: 'HUR', de: 'Std.', tr: 'Saat' }, { code: 'DAY', de: 'Tag(e)', tr: 'Gün' },
  { code: 'MON', de: 'Monat(e)', tr: 'Ay' }, { code: 'ANN', de: 'Jahr(e)', tr: 'Yıl' }, { code: 'LS', de: 'pauschal', tr: 'Götürü' },
  { code: 'KGM', de: 'kg', tr: 'kg' }, { code: 'GRM', de: 'g', tr: 'g' }, { code: 'TNE', de: 't', tr: 't' },
  { code: 'MTR', de: 'm', tr: 'm' }, { code: 'MTK', de: 'm²', tr: 'm²' }, { code: 'MTQ', de: 'm³', tr: 'm³' },
  { code: 'LTR', de: 'l', tr: 'l' }, { code: 'KMT', de: 'km', tr: 'km' }, { code: 'KWH', de: 'kWh', tr: 'kWh' },
  { code: 'XPK', de: 'Paket', tr: 'Paket' }, { code: 'SET', de: 'Set', tr: 'Set' }, { code: 'PR', de: 'Paar', tr: 'Çift' },
  { code: 'MIN', de: 'Min.', tr: 'Dk.' }, { code: 'WEE', de: 'Woche(n)', tr: 'Hafta' }, { code: 'P1', de: '%', tr: '%' },
]
export const unitLabel = (code: string, lang: 'de' | 'tr' = 'de'): string => UNITS.find((u) => u.code === code)?.[lang] ?? code
