/**
 * Für alle nachgebauten Dienste. Sie laufen im selben Prozess wie der Test. Rechnet der länger als fünf Sekunden, ohne den Dienst zu fragen,
 * schließt Node die ruhende Verbindung genau dann, wenn die nächste Anfrage schon auf ihr unterwegs ist (ECONNRESET). So bleibt sie offen.
 */
export const PATIENT = { keepAliveTimeout: 120_000 }
