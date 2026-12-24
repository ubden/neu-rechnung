/** Was die Kasse von einer Technischen Sicherheitseinrichtung braucht. Weitere Anbieter erfüllen dieselbe Schnittstelle. */
export interface TseInfo {
  /** Seriennummer in Hexadezimalschreibweise */ serial: string; publicKey: string; algorithm: string; timeFormat: string; encoding: string; certificate: string
  /** Zertifizierungsnummer des BSI, etwa BSI-K-TR-0717-2025. Sie gehört in die Kassenmeldung. */ certId: string
  /** Zugang zum Ausprobieren: Signaturen gelten nicht */ test: boolean
  /** Bauform, ohne Angabe eine Cloud-TSE */ form?: 'usb' | 'sd'; /** Das Zertifikat gilt bis zu diesem Tag, danach braucht es eine neue TSE */ until?: string
}
export interface Begun { tx: number; start: string }
export interface TseReply { tx: number; start: string; end: string; counter: number; signature: string; qr: string }
export interface Tse {
  /** Beginnt einen Vorgang. `id` vergibt die Kasse, eine Wiederholung ist gefahrlos. */
  start(id: string): Promise<Begun>
  /** Schließt den Vorgang ab und liefert die Signatur. Eine Wiederholung liefert dieselbe Antwort. */
  finish(id: string, type: string, data: string, begun: Begun): Promise<TseReply>
  info(): Promise<TseInfo>
  /** Gesicherte Protokolldaten als TAR-Archiv. Geräte verlangen dafür die Admin-PIN. */
  export(pin?: string): Promise<Uint8Array>
  /** Nur bei Geräten: Vorgänge, die dort noch offen sind. `began` sagt, wann einer davon begann. */
  started?(): Promise<number[]>
  began?(tx: number): Promise<Begun>
  close?(): void
}
