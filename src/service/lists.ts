import { computeTotals, dec, m2 } from '../core/calc.ts'
import { category, type CategoryId } from '../core/categories.ts'
import { DOC_TYPES } from '../core/doctypes.ts'
import { taxOf } from '../core/tax.ts'
import type { Company, DocData, DocKind } from '../core/types.ts'
import { unitLabel } from '../core/units.ts'
import { KIND_LABEL, type VatKind } from '../core/vat.ts'
import type { Cell, Column, List } from '../export/gdpdu.ts'
import { accountNames, accounts } from './accounts.ts'
import type { App } from './app.ts'
import { cashRows } from './cashbook.ts'
import { lateness } from './closing.ts'
import { rules } from './defaults.ts'
import { measureRows } from './measures.ts'
import { timesRows } from './times.ts'
import type { Contact, EntryTax, Product } from './types.ts'

type Raw = Record<string, string | number | null>
const c = (name: string, type: string, text = name): Column => [name, type, text]
const yes = (x: unknown): string => (x ? 'ja' : '')
const LATE = c('Nacherfasst', 'A', 'ja, wenn der Monat beim Erfassen schon abgeschlossen war')

/** Alle Listen eines Zeitraums für Betriebsprüfung und Archiv. Leere Listen entfallen. `papers` nennt zu jeder Ausgabe ihre Dateien. */
export function archiveLists(app: App, from: string, to: string, papers: Map<number, string>): List[] {
  const out: List[] = [], late = lateness(app), names = accountNames(app)
  const add = (file: string, name: string, text: string, columns: Column[], rows: Cell[][], always = false) => { if (rows.length || always) out.push({ file, name, text, columns, rows }) }
  const span = (sql: string) => app.db.all<Raw>(sql, from, to)

  // ---- Belege ----
  const docs = app.listDocs({ status: 'final', from, to }).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id), full = new Map(app.db.all<{ id: number; kind: DocKind; data: string; tax: string; finalized_at: string; contact_id: number | null; company: string }>("SELECT id, kind, data, tax, finalized_at, contact_id, company FROM documents WHERE status = 'final' AND date BETWEEN ? AND ?", from, to).map((d) => [d.id, d]))
  const refs = new Map<number, string[]>(); for (const l of app.db.all<{ doc_id: number; number: string }>('SELECT l.doc_id, d.number FROM doc_links l JOIN documents d ON d.id = l.ref_id')) refs.set(l.doc_id, [...(refs.get(l.doc_id) ?? []), l.number])
  add('ausgangsbelege.csv', 'Ausgangsbelege', 'Festgeschriebene Rechnungen, Angebote, Aufträge und Lieferscheine. Die Originale liegen im Ordner Ausgang.',
    [c('Nummer', 'A'), c('Belegart', 'A'), c('Datum', 'D', 'Belegdatum'), c('Faellig', 'D', 'Fälligkeit'), c('Partner', 'A', 'Name des Kunden'), c('Netto', 'N2'), c('Brutto', 'N2'), c('Offen', 'N2', 'Heute noch offener Betrag'), c('Status', 'A', 'Zahlungsstand heute'), c('Steuer', 'N2', 'Umsatzsteuer'), c('Kundennummer', 'A'), c('Bezug', 'A', 'Belege, auf die sich dieser bezieht'), c('Festgeschrieben', 'A', 'Zeitpunkt der Ausstellung in UTC'), LATE],
    docs.map((d) => { const f = full.get(d.id)!; return [d.number, DOC_TYPES[d.kind].titleDe, d.date, d.dueDate, d.partner, d.net, d.gross, d.open, d.payStatus, f.tax, (JSON.parse(f.data) as DocData).partner.customerNo, refs.get(d.id)?.join(', '), f.finalized_at, yes(late(d.date, f.finalized_at))] }), true)
  add('positionen.csv', 'Positionen', 'Einzelne Positionen der Ausgangsbelege',
    [c('Nummer', 'A', 'Nummer des Belegs'), c('Position', 'N'), c('Bezeichnung', 'A'), c('Beschreibung', 'A'), c('Artikelnummer', 'A'), c('Menge', 'N*'), c('Einheit', 'A'), c('Einzelpreis', 'N*', 'Preis je Einheit, netto oder brutto laut Spalte Preisart'), c('Preisart', 'A'), c('Netto', 'N2', 'Nettobetrag der Position nach Rabatt der Position'), c('Steuersatz', 'N*', 'Steuersatz in Prozent'), c('Steuerkategorie', 'A', 'Kategorie nach EN 16931')],
    docs.flatMap((d) => { const x = JSON.parse(full.get(d.id)!.data) as DocData, net = new Map(computeTotals(x).lines.map((l) => [l.id, l.net])); return x.lines.map((l, i): Cell[] => [d.number, i + 1, l.name, l.description, l.articleNo, l.qty, unitLabel(l.unit), l.unitPrice, x.prices === 'gross' ? 'brutto' : 'netto', net.get(l.id), taxOf(l.taxCase).rate, taxOf(l.taxCase).category]) }))
  add('versand.csv', 'E-Mail-Versand', 'Per E-Mail verschickte Belege und Mahnungen', [c('Beleg', 'A'), c('Mahnung', 'A'), c('An', 'A'), c('Kopie', 'A'), c('Betreff', 'A'), c('Gesendet', 'A', 'Zeitpunkt in UTC')],
    span("SELECT d.number, m.number AS dunning, l.to_addr, l.cc, l.subject, l.sent_at FROM mail_log l LEFT JOIN documents d ON d.id = l.doc_id LEFT JOIN dunnings m ON m.id = l.dunning_id WHERE substr(l.sent_at, 1, 10) BETWEEN ? AND ? ORDER BY l.id").map((r) => Object.values(r)))
  const numbers = new Map(app.db.all<{ id: number; number: string }>("SELECT id, number FROM documents WHERE status = 'final'").map((d) => [d.id, d.number]))
  add('mahnungen.csv', 'Mahnungen', 'Verschickte Mahnungen. Die Originale liegen im Ordner Mahnungen.', [c('Nummer', 'A'), c('Stufe', 'N'), c('Datum', 'D'), c('Neue Frist', 'D'), c('Partner', 'A'), c('Rechnungen', 'A'), c('Betrag', 'N2')],
    span('SELECT number, level, date, new_due, partner, doc_ids, total FROM dunnings WHERE date BETWEEN ? AND ? ORDER BY id').map((r) => [r.number, r.level, r.date, r.new_due, r.partner, (JSON.parse(String(r.doc_ids)) as number[]).map((i) => numbers.get(i) ?? i).join(', '), r.total]))
  add('eingangsbelege.csv', 'Eingangsbelege', 'Empfangene Rechnungen. Die Originale liegen im Ordner Eingang.', [c('Lieferant', 'A'), c('Nummer', 'A'), c('Datum', 'D'), c('Brutto', 'N2'), c('Status', 'A', 'new = neu, checked = geprüft, rejected = abgelehnt, ignored = keine Rechnung'), c('Empfangen', 'A', 'Zeitpunkt in UTC'), c('SHA-256', 'A', 'Prüfsumme der Datei'), c('Datei', 'A')],
    span("SELECT supplier, number, date, gross, status, received_at, sha256, id || '_' || name AS file FROM incoming WHERE coalesce(date, substr(received_at, 1, 10)) BETWEEN ? AND ?").map((r) => Object.values(r)), true)

  // ---- Geld ----
  // Eine Gegenbuchung steht als eigene Zeile da und nennt in „Hebt auf“, welche Zeile sie aufhebt.
  add('zahlungen.csv', 'Zahlungen', 'Zahlungen zu Rechnungen und Ausgaben', [c('Rechnung', 'A', 'Nummer des Ausgangsbelegs'), c('Datum', 'D'), c('Betrag', 'N2'), c('Art', 'A', 'payment = Zahlung, skonto = Skonto, writeoff = Ausbuchung'), c('Notiz', 'A'), c('Storniert', 'N', '1 = entfernt, bevor der Monat abgeschlossen war'), c('Konto', 'A'), c('ID', 'N'), c('Ausgabe', 'N', 'ID in der Liste Ausgaben'), c('Kontoumsatz', 'N', 'ID in der Liste Kontoumsätze'), c('Hebt auf', 'N', 'ID der Zahlung, die diese Gegenbuchung aufhebt'), c('Erfasst', 'A', 'Zeitpunkt in UTC'), LATE],
    app.db.all<Raw & { account: string | null; tx: string | null; date: string; created_at: string }>('SELECT d.number, p.date, p.amount, p.type, p.note, p.voided, p.cash, p.account, t.account tx, p.id, p.entry_id, p.bank_tx, p.undoes, p.created_at FROM payments p LEFT JOIN documents d ON d.id = p.doc_id LEFT JOIN bank_tx t ON t.id = p.bank_tx WHERE p.date BETWEEN ? AND ? ORDER BY p.date, p.id', from, to)
      .map((p) => [p.number, p.date, p.amount, p.type, p.note, p.voided, p.cash ? 'Kasse' : names(p)?.label, p.id, p.entry_id, p.bank_tx, p.undoes, p.created_at, yes(late(p.date, p.created_at))]), true)
  add('kassenbuch.csv', 'Kassenbuch', 'Bargeld ohne elektronische Kasse', [c('Nr', 'N'), c('Datum', 'D'), c('Beleg', 'A', 'Nummer der Quittung'), c('Vorgang', 'A'), c('Einnahme', 'N2'), c('Ausgabe', 'N2'), c('Bestand', 'N2'), c('Storno zu', 'N', 'Nummer der aufgehobenen Zeile'), c('Erfasst', 'A', 'Zeitpunkt in UTC')], cashRows(app, from, to))
  // Eine Ausgabe zählt mit, wenn der Beleg oder seine Zahlung in den Zeitraum fällt.
  add('ausgaben.csv', 'Ausgaben', 'Ausgaben und Einnahmen ohne eigene Rechnung. Die Belege liegen in den Ordnern Ausgaben und Eingang.', [c('ID', 'N'), c('Lieferant', 'A'), c('Nummer', 'A'), c('Datum', 'D', 'Belegdatum'), c('Kategorie', 'A'), c('Brutto', 'N2'), c('Steuer', 'A', 'Steuer je Satz'), c('Bezahlt am', 'A'), c('Notiz', 'A'), c('Entfernt', 'N', '1 = entfernt, bevor der Monat abgeschlossen war'), c('Datei', 'A'), c('Steuerbetrag', 'N2', 'Summe der Steuer ohne Einfuhrumsatzsteuer'), c('Hebt auf', 'N', 'ID des Eintrags, den diese Gegenbuchung aufhebt'), c('Erfasst', 'A', 'Zeitpunkt in UTC'), LATE],
    app.db.all<{ id: number; supplier: string; number: string; date: string; category: CategoryId; gross: string; taxes: string; vat: VatKind | ''; paid: string | null; note: string; voided: number; incoming_id: number | null; undoes: number | null; created_at: string }>("SELECT e.*, (SELECT string_agg(p.date, ' ') FROM live_payments p WHERE p.entry_id = e.id) paid FROM entries e WHERE e.date BETWEEN ?1 AND ?2 OR EXISTS (SELECT 1 FROM payments p WHERE p.entry_id = e.id AND p.voided = 0 AND p.date BETWEEN ?1 AND ?2) ORDER BY e.date, e.id", from, to).map((e) => {
      const taxes = JSON.parse(e.taxes) as EntryTax[]
      return [e.id, e.supplier, e.number, e.date, category(e.category).label.de, e.gross, e.vat ? KIND_LABEL[e.vat].de : taxes.map((t) => `${t.rate === 'import' ? 'Einfuhr' : `${t.rate} %`}: ${t.tax}`).join(', '), e.paid, e.note, e.voided, papers.get(e.id) ?? (e.incoming_id === null ? '' : `Eingang/${e.incoming_id}`), m2(taxes.filter((t) => t.rate !== 'import').reduce((s, t) => s.plus(t.tax), dec(0))), e.undoes, e.created_at, yes(late(e.date, e.created_at))]
    }))
  add('kontoumsaetze.csv', 'Kontoumsaetze', 'Eingelesene Umsätze der Konten', [c('ID', 'N'), c('Konto', 'A'), c('Datum', 'D'), c('Betrag', 'N2'), c('Name', 'A'), c('IBAN', 'A'), c('Verwendungszweck', 'A'), c('Referenz', 'A'), c('Importdatei', 'A'), c('SHA-256', 'A', 'Prüfsumme der eingelesenen Datei'), c('Zugeordnet', 'A', 'Belege und Ausgaben, zu denen der Umsatz gehört')],
    span("SELECT t.id, t.account, t.date, t.amount, t.name, t.iban, t.purpose, t.ref, i.name AS file, i.sha256, (SELECT string_agg(coalesce(d.number, 'Ausgabe ' || p.entry_id), ' ') FROM live_payments p LEFT JOIN documents d ON d.id = p.doc_id WHERE p.bank_tx = t.id) AS used FROM bank_tx t JOIN bank_imports i ON i.id = t.import_id WHERE t.date BETWEEN ? AND ? ORDER BY t.date, t.id").map((r) => Object.values(r)))
  add('umsatzsteuer.csv', 'Umsatzsteuer', 'Abgegebene Umsatzsteuer-Voranmeldungen mit ihren Kennzahlen', [c('ID', 'N'), c('Zeitraum', 'A'), c('Abgegeben', 'A', 'Als abgegeben vermerkt, Zeitpunkt in UTC'), c('Berichtigt', 'A'), c('Zurueckgenommen', 'A', 'ja, wenn der Vermerk zurückgenommen wurde'), c('Kennzahl', 'A'), c('Wert', 'N2')],
    span('SELECT id, period, at, corrected, voided, data FROM vat_returns WHERE substr(at, 1, 10) BETWEEN ? AND ? ORDER BY id').flatMap((r) => { const d = JSON.parse(String(r.data)) as { kz: Record<string, string>; result: string }, row = (k: string, v: string): Cell[] => [r.id, r.period, r.at, yes(r.corrected), yes(r.voided), k, v]; return [...Object.entries(d.kz).map(([k, v]) => row(k, v)), row('Ergebnis', d.result)] }))
  add('elster.csv', 'ELSTER', 'Meldungen, die das Programm direkt an ELSTER gesendet hat. Nachricht, Antwort und Protokoll liegen im Ordner ELSTER.', [c('ID', 'N'), c('Art', 'A'), c('Zeitraum', 'A'), c('Gesendet', 'A', 'Zeitpunkt in UTC'), c('Stand', 'A', 'sent = angekommen, failed = nicht angekommen, unknown = noch ungeklärt'), c('Transferticket', 'A', 'Nummer der Übertragung bei ELSTER'), c('Test', 'A', 'ja, wenn ELSTER die Daten nur geprüft hat'), c('Grund', 'A'), c('SHA-256', 'A', 'Prüfsumme des Protokolls'), c('Voranmeldung', 'N', 'ID in der Liste Umsatzsteuer')],
    span("SELECT id, kind, period, sent_at, state, ticket, test, reason, sha256, return_id FROM elster_ops WHERE sent_at IS NOT NULL AND substr(sent_at, 1, 10) BETWEEN ? AND ? ORDER BY id").map((r) => [r.id, r.kind === 'return' ? 'Voranmeldung' : r.kind === 'special' ? 'Sondervorauszahlung' : 'Antrag auf Dauerfristverlängerung', r.period, r.sent_at, r.state, r.ticket, yes(r.test), r.reason, r.sha256, r.return_id]))

  // ---- Lager, Zeiten, Aufmaß ----
  add('lagerbuchungen.csv', 'Lagerbuchungen', 'Zu- und Abgänge der Artikel mit Bestand', [c('ID', 'N'), c('Datum', 'D'), c('Artikel', 'A'), c('GTIN', 'A'), c('Art', 'A'), c('Menge', 'N*'), c('Gezaehlt', 'N*'), c('Einkaufspreis', 'N*'), c('Beleg', 'A'), c('Lieferantenrechnung', 'A'), c('Hebt auf', 'N'), c('Notiz', 'A'), c('Erfasst', 'A', 'Zeitpunkt in UTC')],
    span("SELECT m.id, m.date, p.name, json_extract(p.data, '$.gtin') gtin, m.kind, m.qty, m.counted, m.cost, d.number, i.number incoming, m.undo_of, m.note, m.created_at FROM stock_moves m JOIN products p ON p.id = m.product_id LEFT JOIN documents d ON d.id = m.doc_id LEFT JOIN incoming i ON i.id = m.incoming_id WHERE m.date BETWEEN ? AND ? ORDER BY m.id").map((r) => Object.values(r)))
  add('arbeitszeiten.csv', 'Arbeitszeiten', 'Für Kunden erfasste Zeiten', ['ID:N', 'Datum:D', 'Beginn:A', 'Ende:A', 'Pause (Min.):N', 'Dauer (Std:Min):A', 'Dauer (Std.):N*', 'Kunde:A', 'Projekt:A', 'Taetigkeit:A', 'Notiz:A', 'Wer:A', 'Stundensatz netto:N*', 'Berechnen:A', 'Rechnung:A'].map((x) => { const i = x.lastIndexOf(':'); return c(x.slice(0, i), x.slice(i + 1)) }), timesRows(app, from, to))
  add('aufmasse.csv', 'Aufmasse', 'Aufmaße mit Rechenweg', [c('ID', 'N'), c('Datum', 'D'), c('Kunde', 'A'), c('Baustelle', 'A'), c('Auftrag', 'A'), c('Position', 'A'), c('Raum oder Bauteil', 'A'), c('Flaeche', 'A'), c('Formel', 'A'), c('Ergebnis', 'N*'), c('Einheit', 'A')], measureRows(app, from, to))

  // ---- Stammdaten ----
  // Nur Kunden, für die es im Zeitraum einen Beleg gibt. Mehr braucht eine Prüfung nicht.
  const met = new Set([...full.values()].map((d) => d.contact_id)), people = app.db.all<{ id: number; data: string; archived: number; updated_at: string }>('SELECT id, data, archived, updated_at FROM contacts ORDER BY id').filter((r) => met.has(r.id))
  add('kunden.csv', 'Kunden', 'Kunden mit Belegen in diesem Zeitraum, heutiger Stand', [c('ID', 'N'), c('Kundennummer', 'A'), c('Name', 'A'), c('Strasse', 'A'), c('PLZ', 'A'), c('Ort', 'A'), c('Land', 'A'), c('USt-IdNr', 'A'), c('Privat', 'A'), c('Archiviert', 'A'), c('Geaendert', 'A', 'Zeitpunkt in UTC')],
    people.map((r) => { const p = JSON.parse(r.data) as Contact; return [r.id, p.customerNo, p.name, p.street, p.zip, p.city, p.country, p.vatId, yes(p.isPrivate), yes(r.archived), r.updated_at] }))
  add('artikel.csv', 'Artikel', 'Artikel und Leistungen, heutiger Stand', [c('ID', 'N'), c('Artikelnummer', 'A'), c('GTIN', 'A'), c('Name', 'A'), c('Einheit', 'A'), c('Preis', 'N*', 'Verkaufspreis netto'), c('Bruttopreis', 'N*', 'Fester Endpreis, wenn vergeben'), c('Steuersatz', 'N*', 'Steuersatz in Prozent'), c('Archiviert', 'A'), c('Geaendert', 'A', 'Zeitpunkt in UTC')],
    app.db.all<{ id: number; data: string; archived: number; updated_at: string }>('SELECT id, data, archived, updated_at FROM products ORDER BY id').map((r) => { const p = JSON.parse(r.data) as Product; return [r.id, p.articleNo, p.gtin, p.name, unitLabel(p.unit), p.price, p.gross, taxOf(p.taxCase).rate, yes(r.archived), r.updated_at] }))
  const { logo: _logo, ...own } = app.setting<Company>('company') ?? ({} as Company), flat = (area: string, o: object): Cell[][] => Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [area, k, typeof v === 'object' ? JSON.stringify(v) : String(v)])
  add('einstellungen.csv', 'Einstellungen', 'Firma, Konten und Regeln, heutiger Stand. Frühere Werte stehen in der Liste Verlauf.', [c('Bereich', 'A'), c('Einstellung', 'A'), c('Wert', 'A')], [...flat('Firma', own), ...flat('Regeln', { ...rules(app.prefs()), numberFormats: app.prefs().numberFormats }), ...accounts(app).flatMap((a) => flat(`Konto ${a.id}`, a))])

  // ---- Nachweise ----
  add('verlauf.csv', 'Verlauf', 'Stand vor und nach jeder Änderung an Stammdaten und Einstellungen. Nr verweist auf das Protokoll.', [c('Nr', 'N'), c('Objekt', 'A'), c('ID', 'A'), c('Vorher', 'A', 'Stand vor der Änderung als JSON'), c('Nachher', 'A', 'Stand nach der Änderung als JSON, leer nach dem Löschen'), c('Zusatz', 'A', 'Zufallswert für die Prüfsumme im Protokoll')],
    app.db.all<Raw>('SELECT id, entity, entity_id, was, now, salt FROM history ORDER BY id').filter((r) => r.entity !== 'contact' || met.has(Number(r.entity_id))).map((r) => Object.values(r)))
  add('abschluesse.csv', 'Monatsabschluesse', 'Abgeschlossene Monate. Danach sind nur noch Gegenbuchungen und Nachträge möglich.', [c('Monat', 'A'), c('Abgeschlossen', 'A', 'Zeitpunkt in UTC'), c('Inhalt', 'A', 'Zahl der Buchungen als JSON')], app.db.all<Raw>('SELECT month, at, data FROM closings ORDER BY month').map((r) => Object.values(r)))
  add('protokoll.csv', 'Protokoll', 'Alle Vorgänge seit Beginn. Jede Prüfsumme schließt die vorherige ein.', [c('Nr', 'N'), c('Zeit', 'A', 'Zeitpunkt in UTC'), c('Aktion', 'A'), c('Objekt', 'A'), c('ID', 'A'), c('Details', 'A', 'Angaben als JSON'), c('Vorherige Pruefsumme', 'A'), c('Pruefsumme', 'A'), c('Person', 'A', 'Leer, wenn das Programm nur einen Benutzer kennt')],
    app.db.all<Raw>('SELECT id, at, action, entity, entity_id, detail, prev, hash, actor FROM audit ORDER BY id').map((r) => Object.values(r)), true)
  return out
}

/** Für Menschen, die das Archiv ohne dieses Programm öffnen */
export const readme = (from: string, to: string, version: string): string => [
  'Archiv aus Neu-Rechnung', `Zeitraum: ${from} bis ${to}`, `Programmversion: ${version}`, '',
  'index.xml beschreibt alle Listen nach dem Beschreibungsstandard für die Datenträgerüberlassung. Prüfprogramme wie IDEA lesen sie damit ein.',
  'Die Listen selbst sind CSV-Dateien in UTF-8 mit Semikolon und Dezimalkomma. Sie öffnen sich auch in Excel oder LibreOffice.', '',
  'Ausgang     Ausgestellte Belege im Original (PDF und XML)', 'Anlagen     Mit Belegen verschickte Dateien', 'Mahnungen   Verschickte Mahnungen', 'Eingang     Empfangene Rechnungen im Original', 'Ausgaben    Belege zu Ausgaben', 'Kasse       Export nach DSFinV-K mit eigener index.xml', 'Verfahrensdokumentation   Beschreibung der Abläufe in allen Fassungen', '',
  'Prüfsummen im Protokoll nachrechnen: SHA-256 über die Felder Vorherige Pruefsumme, Zeit, Aktion, Objekt, ID, Details und, falls vorhanden, Person.',
  'Zwischen den Feldern steht ein Zeilenumbruch (Zeichen 10), die Kodierung ist UTF-8. Die erste Zeile beginnt mit 64 Nullen.',
  'Zu einer Änderung nennt das Protokoll unter "state" die SHA-256-Summe über Zusatz, Vorher und Nachher aus der Liste Verlauf, getrennt durch Zeilenumbrüche.', '',
].join('\r\n')
