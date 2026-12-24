/** Umsatzsteuersätze der EU-Länder, der Regelsatz zuerst. Quelle: Europäische Kommission, europa.eu, Stand Juli 2026. */
export const EU_RATES: Record<string, readonly string[]> = {
  AT: ['20', '13', '10'], BE: ['21', '12', '6'], BG: ['20', '9'], CY: ['19', '9', '5', '3'], CZ: ['21', '12'], DE: ['19', '7'], DK: ['25'], EE: ['24', '9'], ES: ['21', '10', '4'], FI: ['25.5', '13.5', '10'],
  FR: ['20', '10', '5.5', '2.1'], GR: ['24', '13', '6', '17', '4'], HR: ['25', '13', '5'], HU: ['27', '18', '5'], IE: ['23', '13.5', '9'], IT: ['22', '10', '5', '4'], LT: ['21', '12', '5'], LU: ['17', '14', '8', '3'],
  LV: ['21', '12', '5'], MT: ['18', '12', '7', '5'], NL: ['21', '9'], PL: ['23', '8', '5'], PT: ['23', '13', '6'], RO: ['21', '11'], SE: ['25', '12', '6'], SI: ['22', '9.5', '5'], SK: ['23', '19', '5'],
}
export const inEu = (land: string | undefined): boolean => !!land && land in EU_RATES
/** Anderes EU-Land: Dort gelten eigene Sätze, wenn an Privatkunden verschickt wird. */
export const abroadInEu = (land: string | undefined): land is string => inEu(land) && land !== 'DE'
