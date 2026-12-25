/** Wer hinter dem Programm steht. Name und Adressen stehen nur hier. */
export const BRAND = 'Ubden®', WEBSITE = 'https://www.ubden.com/', SUPPORT = 'support@ubden.com'
/** Hier liegen die fertigen Versionen. Dieselbe Angabe steht unter `publish` in electron-builder.yml. */
export const REPO = 'ubden/neu-rechnung', RELEASES = `https://github.com/${REPO}/releases`
export const COPYRIGHT = `Copyright © 2026 ${BRAND}`
/** Fertige E-Mail an den Support. Sie nennt nur Version und Betriebssystem, keine Daten des Nutzers. */
export const supportMail = (subject: string, info: string) => `mailto:${SUPPORT}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`\r\n\r\n${info}`)}`
export const SUPPORT_MAIL = /^mailto:support@ubden\.com\?subject=[\w.!~*'()%-]*&body=[\w.!~*'()%-]*$/
