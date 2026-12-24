/** Was die Kasse von einer Technischen Sicherheitseinrichtung braucht. Weitere Anbieter erfüllen dieselbe Schnittstelle. */
export interface TseInfo {
  /** Seriennummer in Hexadezimalschreibweise */ serial: string; publicKey: string; algorithm: string; timeFormat: string; encoding: string; certificate: string
  /** Zertifizierungsnummer des BSI, etwa BSI-K-TR-0717-2025. Sie gehört in die Kassenmeldung. */ certId: string
  /** Zugang zum Ausprobieren: Signaturen gelten nicht */ test: boolean
}
export interface TseReply { tx: number; start: string; end: string; counter: number; signature: string; qr: string }
export interface Tse {
  /** Beginnt einen Vorgang. `id` vergibt die Kasse, eine Wiederholung ist gefahrlos. */
  start(id: string): Promise<{ tx: number; start: string }>
  /** Schließt den Vorgang ab und liefert die Signatur. Eine Wiederholung liefert dieselbe Antwort. */
  finish(id: string, type: string, data: string): Promise<TseReply>
  info(): Promise<TseInfo>
  /** Gesicherte Protokolldaten als TAR-Archiv */
  export(): Promise<Uint8Array>
}
