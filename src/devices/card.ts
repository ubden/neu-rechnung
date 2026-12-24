import type { CardNote, SlipLine } from '../core/types.ts'

/** Kartengeräte: eine Sprache für Geräte im eigenen Netz (ZVT) und für SumUp über das Internet. */
export type CardStep = 'connect' | 'amount' | 'card' | 'pin' | 'choose' | 'remove' | 'wait' | 'retry' | 'device'
export type CardKind = 'giro' | 'credit' | 'other'
export type { SlipLine }
/** Was das Gerät zu einem Vorgang gemeldet hat */
export interface CardReply {
  ok: boolean; /** Ergebniscode des Geräts */ code: string; amount?: string; /** Uhrzeit des Geräts, Ortszeit */ at?: string
  brand?: string; kind?: CardKind; /** Kartennummer, vom Gerät verkürzt */ pan?: string; tid?: string; trace?: string; receipt?: string; /** Kennung beim Anbieter */ ref?: string; auth?: string
  /** Kundenbeleg, wenn das Gerät nicht selbst druckt */ slip?: SlipLine[]; /** Händlerbeleg, nur wenn der Kunde darauf unterschreibt */ sign?: SlipLine[]
}
export interface CardHooks {
  step(s: CardStep): void
  /** Der Auftrag geht jetzt hinaus. Ab hier ist der Ausgang offen, bis das Gerät antwortet. */ sent(ref?: string): void
  /** Das Gerät hat genehmigt. Wird gesichert, bevor es die Bestätigung bekommt. */ approved(r: CardReply): void
  signal: AbortSignal
}
/** Ein Vorgang, dessen Antwort verloren ging */
export interface CardCase { amount: string; /** Beginn in Millisekunden */ started: number; ref?: string; reply?: CardReply; /** Letzte Vorgangsnummer davor */ before?: string }
export interface Verdict { is: 'paid' | 'not' | 'unsure'; reply?: CardReply }
/** `offline`: nicht erreichbar. Sonst was das Gerät braucht. */
export type CardNeed = 'ok' | 'offline' | 'attention'
export interface CardTerminal {
  pay(amount: string, h: CardHooks): Promise<CardReply>
  /** Nimmt eine Zahlung zurück. Ganz am selben Tag als Storno, sonst als Gutschrift. */ refund(amount: string, was: CardReply | undefined, whole: boolean, h: CardHooks): Promise<CardReply>
  /** Fragt, wie ein abgerissener Vorgang ausging */ check(c: CardCase): Promise<Verdict>
  state(): Promise<{ need: CardNeed; tid?: string }>
  /** Kassenschnitt. SumUp braucht keinen. */ close?(): Promise<void>
}

/** Gründe, die der Verkäufer versteht. Alles andere heißt `declined`. */
export type CardReason = 'declined' | 'canceled' | 'unreadable' | 'expired' | 'pin' | 'unsupported' | 'limit' | 'small' | 'busy' | 'network' | 'paper' | 'attention' | 'batch' | 'reversed' | 'impossible' | 'denied'
const GIRO = new Set(['GIROCARD', 'EC', 'ELV', 'MAESTRO', 'VPAY', 'VISA_VPAY', 'VISA_ELECTRON'])
/** Was davon auf Beleg und Kassenbeleg gehört */
export const noteOf = ({ brand, kind, pan, tid, trace, receipt, at, auth, slip }: CardReply): CardNote => JSON.parse(JSON.stringify({ brand, kind, pan, tid, trace, receipt, at, auth, slip })) as CardNote
export const kindOf = (brand: string | undefined, id?: number): CardKind | undefined => {
  if (id !== undefined && id > 0) return [2, 5, 9].includes(id) ? 'giro' : [6, 8, 10, 12, 14, 198, 232].includes(id) ? 'credit' : 'other'
  const b = brand?.toUpperCase() ?? ''
  return !b ? undefined : b.includes('GIROCARD') || GIRO.has(b) ? (b.includes('GIROCARD') || b === 'EC' || b === 'ELV' ? 'giro' : 'other') : /VISA|MASTER|AMEX|AMERICAN|DINERS|JCB|DISCOVER|CUP|UNION/.test(b) ? 'credit' : 'other'
}
