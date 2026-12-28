/** Welche Adressen das Programm öffnet. Alles andere bleibt zu, auch wenn es aus einer Datei oder vom Shop kommt. */
import { SUPPORT_MAIL } from './about.ts'

/** E-Mail an die Stelle, die FinTS-Programme registriert */
const FINTS_MAIL = /^mailto:registrierung@hbci-zka\.de\?subject=[\w.!~*'()%-]*&body=[\w.!~*'()%-]*$/
const LINKS = /^https:\/\/(hub\.fiskaly\.com|www\.elster\.de|www\.fints\.org|www\.idee\.bayern\.de|github\.com|www\.gesetze-im-internet\.de|www\.bundesbank\.de|e-rechnung-bund\.de|xeinkauf\.de|www\.datev\.de|docs\.(hetzner|ionos|ovhcloud|wasabi)\.com|docs\.aws\.amazon\.com|me\.sumup\.com|www\.epson\.de|(dev|admin)\.shopify\.com|shopify\.dev|sellercentral(-europe)?\.amazon\.(de|com)|solutionproviderportal\.amazon\.com|developer-docs\.amazon|www\.bzst\.de|www\.ubden\.com)\//
export const linkOk = (url: string): boolean => LINKS.test(url) || SUPPORT_MAIL.test(url) || FINTS_MAIL.test(url)
