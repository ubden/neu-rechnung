import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { AppError } from '../core/errors.ts'

export const MIGRATIONS: string[] = [
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  CREATE TABLE contacts (id INTEGER PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL) STRICT;
  CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL) STRICT;
  CREATE TABLE templates (id TEXT PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
  CREATE TABLE sequences (key TEXT PRIMARY KEY, next INTEGER NOT NULL) STRICT;

  CREATE TABLE documents (
    id INTEGER PRIMARY KEY, status TEXT NOT NULL CHECK (status IN ('draft','final')), kind TEXT NOT NULL, number TEXT, series TEXT NOT NULL,
    date TEXT NOT NULL, partner TEXT NOT NULL, contact_id INTEGER, net TEXT NOT NULL, tax TEXT NOT NULL, gross TEXT NOT NULL, due_date TEXT,
    data TEXT NOT NULL, company TEXT, report TEXT, created_at TEXT NOT NULL, finalized_at TEXT, recurring_id INTEGER
  ) STRICT;
  CREATE UNIQUE INDEX documents_number ON documents(series, number) WHERE number IS NOT NULL;
  CREATE INDEX documents_date ON documents(date);
  CREATE TABLE doc_links (doc_id INTEGER NOT NULL REFERENCES documents(id), ref_id INTEGER NOT NULL REFERENCES documents(id), kind TEXT NOT NULL, PRIMARY KEY (doc_id, ref_id)) STRICT;
  CREATE TABLE artifacts (id INTEGER PRIMARY KEY, doc_id INTEGER NOT NULL REFERENCES documents(id), role TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, sha256 TEXT NOT NULL, bytes BLOB NOT NULL, created_at TEXT NOT NULL) STRICT;
  CREATE INDEX artifacts_doc ON artifacts(doc_id);

  CREATE TABLE payments (id INTEGER PRIMARY KEY, doc_id INTEGER REFERENCES documents(id), incoming_id INTEGER REFERENCES incoming(id), date TEXT NOT NULL, amount TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('payment','skonto','writeoff')), note TEXT, voided INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL) STRICT;
  CREATE TABLE dunnings (id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, level INTEGER NOT NULL, date TEXT NOT NULL, new_due TEXT NOT NULL, partner TEXT NOT NULL, doc_ids TEXT NOT NULL, total TEXT NOT NULL, sha256 TEXT NOT NULL, bytes BLOB NOT NULL, created_at TEXT NOT NULL) STRICT;
  CREATE TABLE recurring (id INTEGER PRIMARY KEY, name TEXT NOT NULL, interval TEXT NOT NULL, anchor_day INTEGER NOT NULL, next_date TEXT NOT NULL, end_date TEXT, active INTEGER NOT NULL DEFAULT 1, data TEXT NOT NULL) STRICT;

  CREATE TABLE incoming (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, source TEXT NOT NULL, sender TEXT, message_id TEXT, sha256 TEXT NOT NULL UNIQUE, bytes BLOB NOT NULL,
    supplier TEXT, number TEXT, date TEXT, due_date TEXT, gross TEXT, currency TEXT, parsed TEXT, report TEXT NOT NULL, duplicate_of INTEGER,
    status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','checked','rejected','ignored')), note TEXT, received_at TEXT NOT NULL
  ) STRICT;
  CREATE TABLE mail_seen (account TEXT NOT NULL, uidvalidity TEXT NOT NULL, uid INTEGER NOT NULL, PRIMARY KEY (account, uidvalidity, uid)) STRICT;
  CREATE TABLE mail_log (id INTEGER PRIMARY KEY, doc_id INTEGER, dunning_id INTEGER, to_addr TEXT NOT NULL, subject TEXT NOT NULL, message_id TEXT, response TEXT, sent_at TEXT NOT NULL) STRICT;
  CREATE TABLE audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL, action TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT, detail TEXT NOT NULL, prev TEXT NOT NULL, hash TEXT NOT NULL) STRICT;

  CREATE TRIGGER documents_locked_u BEFORE UPDATE ON documents WHEN OLD.status = 'final' BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER documents_locked_d BEFORE DELETE ON documents WHEN OLD.status = 'final' BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER artifacts_locked_u BEFORE UPDATE ON artifacts BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER artifacts_locked_d BEFORE DELETE ON artifacts BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER links_locked_u BEFORE UPDATE ON doc_links BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER links_locked_d BEFORE DELETE ON doc_links BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER dunnings_locked_u BEFORE UPDATE ON dunnings BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER dunnings_locked_d BEFORE DELETE ON dunnings BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER payments_locked_u BEFORE UPDATE OF doc_id, incoming_id, date, amount, type, note, created_at ON payments BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER payments_locked_d BEFORE DELETE ON payments BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER incoming_locked_u BEFORE UPDATE OF name, source, sender, message_id, sha256, bytes, supplier, number, date, gross, parsed, report, received_at ON incoming BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER incoming_locked_d BEFORE DELETE ON incoming BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER audit_locked_u BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER audit_locked_d BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER sequences_forward BEFORE UPDATE ON sequences WHEN NEW.next < OLD.next BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  `,
  `
  CREATE TABLE doc_notes (doc_id INTEGER PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE, text TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
  CREATE TABLE doc_files (id INTEGER PRIMARY KEY, doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE, name TEXT NOT NULL, mime TEXT NOT NULL, sha256 TEXT NOT NULL, bytes BLOB NOT NULL, send INTEGER NOT NULL DEFAULT 0, sent_at TEXT, created_at TEXT NOT NULL) STRICT;
  CREATE INDEX doc_files_doc ON doc_files(doc_id);
  -- Abgelehnte Angebote, stornierte Aufträge und Lieferscheine. Der Beleg selbst bleibt unverändert.
  CREATE TABLE doc_voids (doc_id INTEGER PRIMARY KEY REFERENCES documents(id), at TEXT NOT NULL) STRICT;
  ALTER TABLE mail_log ADD COLUMN cc TEXT;
  ALTER TABLE mail_log ADD COLUMN files TEXT;
  CREATE INDEX doc_links_ref ON doc_links(ref_id);
  -- Was ein Kunde per E-Mail bekommen hat, bleibt erhalten.
  CREATE TRIGGER doc_files_locked_u BEFORE UPDATE OF doc_id, name, mime, sha256, bytes, created_at ON doc_files BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER doc_files_locked_d BEFORE DELETE ON doc_files WHEN OLD.sent_at IS NOT NULL BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  `,
  `
  -- Kontoauszüge. Umsätze werden nie geändert, nur zugeordnet. Ein versehentlicher Import lässt sich löschen, solange nichts zugeordnet ist.
  CREATE TABLE bank_imports (id INTEGER PRIMARY KEY, name TEXT NOT NULL, format TEXT NOT NULL, sha256 TEXT NOT NULL, created_at TEXT NOT NULL) STRICT;
  CREATE TABLE bank_tx (id INTEGER PRIMARY KEY AUTOINCREMENT, import_id INTEGER NOT NULL REFERENCES bank_imports(id) ON DELETE CASCADE, account TEXT NOT NULL, date TEXT NOT NULL, amount TEXT NOT NULL, name TEXT NOT NULL, iban TEXT NOT NULL, purpose TEXT NOT NULL, ref TEXT NOT NULL) STRICT;
  CREATE INDEX bank_tx_date ON bank_tx(account, date);
  -- Ausgaben und andere Einnahmen, die nicht aus eigenen Rechnungen kommen. Änderungen stehen mit altem und neuem Wert im Protokoll.
  -- bank_tx nennt den Umsatz, aus dem ein Eintrag entstanden ist. Bewusst ohne Fremdschlüssel, damit ein Import löschbar bleibt.
  CREATE TABLE entries (
    id INTEGER PRIMARY KEY, incoming_id INTEGER REFERENCES incoming(id), bank_tx INTEGER, supplier TEXT NOT NULL, number TEXT NOT NULL, date TEXT NOT NULL, due_date TEXT, category TEXT NOT NULL,
    gross TEXT NOT NULL, taxes TEXT NOT NULL, years INTEGER, tax_year INTEGER, note TEXT NOT NULL, iban TEXT NOT NULL, voided INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  ) STRICT;
  CREATE UNIQUE INDEX entries_incoming ON entries(incoming_id) WHERE incoming_id IS NOT NULL AND voided = 0;
  CREATE TABLE entry_files (id INTEGER PRIMARY KEY, entry_id INTEGER NOT NULL REFERENCES entries(id), name TEXT NOT NULL, mime TEXT NOT NULL, sha256 TEXT NOT NULL, bytes BLOB NOT NULL, voided INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL) STRICT;
  CREATE INDEX entry_files_entry ON entry_files(entry_id);
  ALTER TABLE payments ADD COLUMN entry_id INTEGER REFERENCES entries(id);
  -- bank_amount ist die Wirkung auf dem Konto mit Vorzeichen, bank_made kennzeichnet Zahlungen, die erst durch die Zuordnung entstanden sind.
  ALTER TABLE payments ADD COLUMN bank_tx INTEGER REFERENCES bank_tx(id);
  ALTER TABLE payments ADD COLUMN bank_amount TEXT;
  ALTER TABLE payments ADD COLUMN bank_made INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX payments_bank ON payments(bank_tx) WHERE bank_tx IS NOT NULL;
  CREATE INDEX payments_entry ON payments(entry_id) WHERE entry_id IS NOT NULL;
  CREATE TRIGGER bank_tx_locked_u BEFORE UPDATE ON bank_tx BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER bank_imports_locked_u BEFORE UPDATE ON bank_imports BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER entries_locked_u BEFORE UPDATE ON entries WHEN OLD.voided = 1 OR (OLD.incoming_id IS NOT NULL AND NEW.incoming_id IS NOT OLD.incoming_id) OR NEW.bank_tx IS NOT OLD.bank_tx OR NEW.created_at <> OLD.created_at BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER entries_locked_d BEFORE DELETE ON entries BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER entry_files_locked_u BEFORE UPDATE OF entry_id, name, mime, sha256, bytes, created_at ON entry_files BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER entry_files_locked_d BEFORE DELETE ON entry_files BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER payments_locked_u2 BEFORE UPDATE OF entry_id, bank_made ON payments BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER payments_locked_v BEFORE UPDATE ON payments WHEN OLD.voided = 1 BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  `,
  `
  -- Lagerbewegungen. Der Bestand ist immer ihre Summe. Nichts wird geändert, nur gegengebucht.
  CREATE TABLE stock_moves (
    id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id), kind TEXT NOT NULL CHECK (kind IN ('in','out','sale','return','count')), qty TEXT NOT NULL, counted TEXT, date TEXT NOT NULL, cost TEXT,
    doc_id INTEGER REFERENCES documents(id), incoming_id INTEGER REFERENCES incoming(id), undo_of INTEGER REFERENCES stock_moves(id), note TEXT NOT NULL, created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX stock_moves_product ON stock_moves(product_id, date);
  CREATE INDEX stock_moves_doc ON stock_moves(doc_id) WHERE doc_id IS NOT NULL;
  CREATE INDEX stock_moves_incoming ON stock_moves(incoming_id) WHERE incoming_id IS NOT NULL;
  CREATE UNIQUE INDEX stock_moves_undo ON stock_moves(undo_of) WHERE undo_of IS NOT NULL;
  -- Verlauf der Endpreise. Wer mit einer Preissenkung wirbt, muss den niedrigsten Preis der letzten 30 Tage nennen (§ 11 PAngV).
  CREATE TABLE product_prices (id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id), price TEXT NOT NULL, at TEXT NOT NULL) STRICT;
  CREATE INDEX product_prices_product ON product_prices(product_id, at);
  CREATE TABLE label_designs (id TEXT PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
  CREATE TRIGGER stock_moves_locked_u BEFORE UPDATE ON stock_moves BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER stock_moves_locked_d BEFORE DELETE ON stock_moves BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER product_prices_locked_u BEFORE UPDATE ON product_prices BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER product_prices_locked_d BEFORE DELETE ON product_prices BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  `,
  `
  -- Arbeitszeiten und Aufmaße. Beide bleiben änderbar, bis sie in einer gültigen Rechnung stehen. Das Blatt zur Rechnung liegt unveränderbar in artifacts.
  CREATE TABLE times (
    id INTEGER PRIMARY KEY, contact_id INTEGER REFERENCES contacts(id), customer TEXT NOT NULL, project TEXT NOT NULL, activity TEXT NOT NULL, product_id INTEGER REFERENCES products(id), note TEXT NOT NULL, person TEXT NOT NULL,
    date TEXT NOT NULL, start_at TEXT, end_at TEXT, pause INTEGER NOT NULL, minutes INTEGER NOT NULL CHECK (minutes > 0), rate TEXT NOT NULL, tax_case TEXT NOT NULL, billable INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX times_date ON times(date);
  CREATE TABLE measures (id INTEGER PRIMARY KEY, title TEXT NOT NULL, customer TEXT NOT NULL, contact_id INTEGER REFERENCES contacts(id), date TEXT NOT NULL, source_id INTEGER REFERENCES documents(id), data TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
  -- Welche Rechnungszeile aus welchem Zeiteintrag oder welcher Aufmaßposition stammt. minutes ist die berechnete Zeit nach dem Aufrunden auf step.
  CREATE TABLE doc_work (
    id INTEGER PRIMARY KEY, doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE, line_id TEXT NOT NULL, time_id INTEGER REFERENCES times(id), minutes INTEGER, step INTEGER,
    measure_id INTEGER REFERENCES measures(id), pos_id TEXT, CHECK ((time_id IS NULL) <> (measure_id IS NULL))
  ) STRICT;
  CREATE UNIQUE INDEX doc_work_time ON doc_work(doc_id, time_id) WHERE time_id IS NOT NULL;
  CREATE INDEX doc_work_by_time ON doc_work(time_id) WHERE time_id IS NOT NULL;
  CREATE INDEX doc_work_by_measure ON doc_work(measure_id) WHERE measure_id IS NOT NULL;
  CREATE INDEX doc_work_line ON doc_work(line_id);
  CREATE TRIGGER doc_work_locked_i BEFORE INSERT ON doc_work WHEN (SELECT status FROM documents WHERE id = NEW.doc_id) = 'final' BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER doc_work_locked_u BEFORE UPDATE ON doc_work WHEN (SELECT status FROM documents WHERE id = OLD.doc_id) = 'final' BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER doc_work_locked_d BEFORE DELETE ON doc_work WHEN (SELECT status FROM documents WHERE id = OLD.doc_id) = 'final' BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER times_locked_u BEFORE UPDATE ON times WHEN EXISTS (SELECT 1 FROM doc_work w JOIN documents d ON d.id = w.doc_id WHERE w.time_id = OLD.id AND d.status = 'final' AND NOT EXISTS (SELECT 1 FROM doc_links l WHERE l.ref_id = d.id AND l.kind IN ('cancellation','correction'))) BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER times_locked_d BEFORE DELETE ON times WHEN EXISTS (SELECT 1 FROM doc_work w JOIN documents d ON d.id = w.doc_id WHERE w.time_id = OLD.id AND d.status = 'final') BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER measures_locked_d BEFORE DELETE ON measures WHEN EXISTS (SELECT 1 FROM doc_work w JOIN documents d ON d.id = w.doc_id WHERE w.measure_id = OLD.id AND d.status = 'final') BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  `,
  `
  -- Kasse. Jeder Vorgang bekommt eine fortlaufende Nummer und bleibt, wie er ist. Fehler werden mit einem Gegenbeleg behoben.
  CREATE TABLE till_tse (id INTEGER PRIMARY KEY, provider TEXT NOT NULL, register TEXT NOT NULL, info TEXT NOT NULL, created_at TEXT NOT NULL, retired_at TEXT) STRICT;
  CREATE TABLE till_receipts (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, storno INTEGER NOT NULL, doc_id INTEGER REFERENCES documents(id), entry_id INTEGER REFERENCES entries(id), ref_id INTEGER REFERENCES till_receipts(id),
    ended_at TEXT NOT NULL, gross TEXT NOT NULL, cash TEXT NOT NULL, data TEXT NOT NULL, tse TEXT NOT NULL
  ) STRICT;
  CREATE INDEX till_receipts_doc ON till_receipts(doc_id) WHERE doc_id IS NOT NULL;
  CREATE UNIQUE INDEX till_receipts_storno ON till_receipts(ref_id) WHERE storno = 1;
  -- Signaturen, die erst nach einem Ausfall der TSE ankamen
  CREATE TABLE till_late (receipt_id INTEGER PRIMARY KEY REFERENCES till_receipts(id), tse TEXT NOT NULL, created_at TEXT NOT NULL) STRICT;
  -- Vorgänge, die gerade laufen. Nach einem Absturz wird hier weitergemacht.
  CREATE TABLE till_open (id TEXT PRIMARY KEY, tse_id INTEGER NOT NULL REFERENCES till_tse(id), role TEXT NOT NULL CHECK (role IN ('cart','job','late')), started_at TEXT NOT NULL, data TEXT NOT NULL) STRICT;
  -- Tagesabschlüsse. id ist die Nummer des Z-Bons, first_id und last_id begrenzen die Kassenbelege.
  CREATE TABLE till_closings (id INTEGER PRIMARY KEY, first_id INTEGER NOT NULL REFERENCES till_receipts(id), last_id INTEGER NOT NULL REFERENCES till_receipts(id), created_at TEXT NOT NULL, day TEXT NOT NULL, cash TEXT NOT NULL, auto INTEGER NOT NULL, data TEXT NOT NULL, CHECK (last_id >= first_id)) STRICT;
  CREATE TABLE till_outages (id INTEGER PRIMARY KEY, from_at TEXT NOT NULL, to_at TEXT, reason TEXT NOT NULL) STRICT;
  ALTER TABLE payments ADD COLUMN till_receipt INTEGER REFERENCES till_receipts(id);
  ALTER TABLE payments ADD COLUMN cash INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX payments_till ON payments(till_receipt) WHERE till_receipt IS NOT NULL;
  CREATE TRIGGER payments_locked_t BEFORE UPDATE OF till_receipt, cash ON payments BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER till_tse_locked_u BEFORE UPDATE OF id, provider, register, info, created_at ON till_tse BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER till_tse_locked_r BEFORE UPDATE ON till_tse WHEN OLD.retired_at IS NOT NULL BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER till_tse_locked_d BEFORE DELETE ON till_tse BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER till_receipts_locked_i BEFORE INSERT ON till_receipts WHEN NEW.id <> (SELECT coalesce(max(id), 0) + 1 FROM till_receipts) BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER till_receipts_locked_u BEFORE UPDATE ON till_receipts BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER till_receipts_locked_d BEFORE DELETE ON till_receipts BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER till_late_locked_u BEFORE UPDATE ON till_late BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER till_late_locked_d BEFORE DELETE ON till_late BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER till_closings_locked_i BEFORE INSERT ON till_closings WHEN NEW.id <> (SELECT coalesce(max(id), 0) + 1 FROM till_closings) OR NEW.first_id <> (SELECT coalesce(max(last_id), 0) + 1 FROM till_closings) BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER till_closings_locked_u BEFORE UPDATE ON till_closings BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER till_closings_locked_d BEFORE DELETE ON till_closings BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER till_outages_locked_u BEFORE UPDATE ON till_outages WHEN OLD.to_at IS NOT NULL OR NEW.from_at <> OLD.from_at OR NEW.reason <> OLD.reason BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER till_outages_locked_d BEFORE DELETE ON till_outages BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  `,
  `
  -- Aufträge an das Kartengerät. Die Zeile entsteht, bevor etwas hinausgeht, damit nach einem Absturz klar ist, was noch zu klären ist.
  CREATE TABLE card_ops (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('sale','settle','cancel','return')), provider TEXT NOT NULL, amount TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('open','approved','unknown','paid','booked','failed')),
    task TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0, ref TEXT, result TEXT, reason TEXT, doc_id INTEGER REFERENCES documents(id), till_receipt INTEGER REFERENCES till_receipts(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX card_ops_doc ON card_ops(doc_id) WHERE doc_id IS NOT NULL;
  CREATE TRIGGER card_ops_one BEFORE INSERT ON card_ops WHEN EXISTS (SELECT 1 FROM card_ops WHERE state NOT IN ('booked','failed')) BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER card_ops_locked_u BEFORE UPDATE ON card_ops WHEN OLD.state IN ('booked','failed') OR NEW.id <> OLD.id OR NEW.kind <> OLD.kind OR NEW.provider <> OLD.provider OR NEW.amount <> OLD.amount OR NEW.created_at <> OLD.created_at BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER card_ops_locked_d BEFORE DELETE ON card_ops BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  `,
  `
  -- Bestellungen aus Onlineshops. Steht die Rechnung, bleiben hier nur Nummern und Beträge: Name und Anschrift stehen dann im Beleg.
  CREATE TABLE shop_orders (
    id INTEGER PRIMARY KEY, shop TEXT NOT NULL, ref TEXT NOT NULL, number TEXT NOT NULL, date TEXT NOT NULL, gross TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('open','billed','skipped','cancelled')), data TEXT NOT NULL,
    doc_id INTEGER REFERENCES documents(id) ON DELETE SET NULL, error TEXT, sent_state TEXT CHECK (sent_state IN ('queued','sent','done','failed')), sent_ref TEXT, sent_error TEXT, updated_at TEXT NOT NULL, UNIQUE (shop, ref)
  ) STRICT;
  CREATE INDEX shop_orders_doc ON shop_orders(doc_id) WHERE doc_id IS NOT NULL;
  CREATE INDEX shop_orders_state ON shop_orders(state, date);
  CREATE INDEX shop_orders_sent ON shop_orders(sent_state) WHERE sent_state IS NOT NULL;
  CREATE TABLE shop_refunds (
    order_id INTEGER NOT NULL REFERENCES shop_orders(id) ON DELETE CASCADE, ref TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('open','done','skipped')), data TEXT NOT NULL,
    doc_id INTEGER REFERENCES documents(id) ON DELETE SET NULL, PRIMARY KEY (order_id, ref)
  ) STRICT;
  CREATE INDEX shop_refunds_doc ON shop_refunds(doc_id) WHERE doc_id IS NOT NULL;
  CREATE INDEX shop_refunds_open ON shop_refunds(order_id) WHERE state = 'open';
  `,
  `
  -- Gesendete Voranmeldungen mit ihrem Stand. So fällt auf, wenn sich danach noch etwas ändert.
  CREATE TABLE vat_returns (id INTEGER PRIMARY KEY, period TEXT NOT NULL, at TEXT NOT NULL, corrected INTEGER NOT NULL, data TEXT NOT NULL, voided INTEGER NOT NULL DEFAULT 0) STRICT;
  CREATE TRIGGER vat_returns_locked_u BEFORE UPDATE ON vat_returns WHEN OLD.voided = 1 OR NEW.id <> OLD.id OR NEW.period <> OLD.period OR NEW.at <> OLD.at OR NEW.corrected <> OLD.corrected OR NEW.data <> OLD.data BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER vat_returns_locked_d BEFORE DELETE ON vat_returns BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  -- Einkauf, für den wir die Steuer schulden: eu_service, eu_goods, eu_goods7, rc
  ALTER TABLE entries ADD COLUMN vat TEXT NOT NULL DEFAULT '';
  -- Das neue Modul erscheint auch dort, wo die Auswahl schon gespeichert ist.
  UPDATE settings SET value = json_insert(value, '$.modules[#]', 'vat') WHERE key = 'prefs' AND json_type(value, '$.modules') = 'array' AND EXISTS (SELECT 1 FROM json_each(settings.value, '$.modules') WHERE value = 'expenses');
  `,
  `
  -- Auf welches Konto eine von Hand eingetragene Zahlung ging: Kennung aus der Einstellung accounts oder private
  ALTER TABLE payments ADD COLUMN account TEXT;
  -- Stand des Kontos laut Auszug
  CREATE TABLE bank_balances (import_id INTEGER NOT NULL REFERENCES bank_imports(id) ON DELETE CASCADE, account TEXT NOT NULL, date TEXT NOT NULL, amount TEXT NOT NULL) STRICT;
  -- Kassenbuch zu einer offenen Kasse. Zeilen sind sofort fest, nur die Verbindung zum Kontoumsatz darf sich ändern.
  CREATE TABLE cash_book (
    id INTEGER PRIMARY KEY, date TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('opening','settle','expense','income','bank_out','bank_in','private_out','private_in','count')), amount TEXT NOT NULL, text TEXT NOT NULL, receipt TEXT NOT NULL,
    doc_id INTEGER REFERENCES documents(id), entry_id INTEGER REFERENCES entries(id), ref_id INTEGER UNIQUE REFERENCES cash_book(id), bank_tx INTEGER REFERENCES bank_tx(id) ON DELETE SET NULL, bank_made INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX cash_book_date ON cash_book(date, id);
  CREATE TRIGGER cash_book_locked_i BEFORE INSERT ON cash_book WHEN NEW.id <> (SELECT coalesce(max(id), 0) + 1 FROM cash_book) BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER cash_book_locked_u BEFORE UPDATE OF id, date, kind, amount, text, receipt, doc_id, entry_id, ref_id, bank_made, created_at ON cash_book BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER cash_book_locked_d BEFORE DELETE ON cash_book BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  ALTER TABLE payments ADD COLUMN cash_id INTEGER REFERENCES cash_book(id);
  CREATE INDEX payments_cash ON payments(cash_id) WHERE cash_id IS NOT NULL;
  CREATE TRIGGER payments_locked_a BEFORE UPDATE OF account, cash_id ON payments BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  `,
]
const APP_ID = 0x4e527231 // "NRr1"

export type Row = Record<string, string | number | null | Uint8Array>
export const sha256 = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('hex')

const copies = (path: string) => join(dirname(path), 'Vor dem Update')
/** Scheitert die Kopie, läuft die Umstellung trotzdem: Sie gelingt ganz oder gar nicht. */
function keepCopy(raw: DatabaseSync, path: string, version: number): void {
  try {
    const dir = copies(path), file = join(dir, `neu-rechnung-v${version}-${new Date().toISOString().slice(0, 10)}.db`)
    mkdirSync(dir, { recursive: true }); rmSync(file, { force: true })
    raw.prepare('VACUUM INTO ?').run(file)
  } catch { /* Platz fehlt oder der Ordner ist gesperrt */ }
}
/** Nach 30 Tagen braucht die Kopien niemand mehr. Länger dürfen Kundendaten von Amazon auch nicht liegen bleiben. */
function dropCopies(path: string): void {
  try {
    const dir = copies(path); if (!existsSync(dir)) return
    const limit = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)
    for (const f of readdirSync(dir)) { const day = /^neu-rechnung-v\d+-(\d{4}-\d\d-\d\d)\.db$/.exec(f)?.[1]; if (day && day < limit) rmSync(join(dir, f)) }
  } catch { /* beim nächsten Start wieder */ }
}
export class Db {
  raw: DatabaseSync
  path: string
  constructor(path: string) {
    this.path = path
    this.raw = new DatabaseSync(path)
    this.raw.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; PRAGMA busy_timeout = 4000;')
    const version = Number(this.get('PRAGMA user_version')!.user_version)
    if (version > MIGRATIONS.length) { this.raw.close(); throw new AppError('db_newer') }
    // Vor jeder Umstellung bleibt eine Kopie des alten Stands liegen, falls die neue Version Ärger macht.
    if (version > 0 && version < MIGRATIONS.length) keepCopy(this.raw, path, version)
    dropCopies(path)
    for (let v = version; v < MIGRATIONS.length; v++) this.tx(() => { this.raw.exec(MIGRATIONS[v]); this.raw.exec(`PRAGMA user_version = ${v + 1}; PRAGMA application_id = ${APP_ID};`) })
  }
  all<T = Row>(sql: string, ...p: unknown[]): T[] { return this.raw.prepare(sql).all(...(p as never[])) as T[] }
  get<T = Row>(sql: string, ...p: unknown[]): T | undefined { return this.raw.prepare(sql).get(...(p as never[])) as T | undefined }
  run(sql: string, ...p: unknown[]): number { return Number(this.raw.prepare(sql).run(...(p as never[])).lastInsertRowid) }
  tx<T>(fn: () => T): T {
    this.raw.exec('BEGIN IMMEDIATE')
    try { const r = fn(); this.raw.exec('COMMIT'); return r } catch (e) { this.raw.exec('ROLLBACK'); throw e }
  }

  /** Verkettetes Änderungsprotokoll: jede Zeile enthält die Prüfsumme der vorherigen. */
  audit(action: string, entity: string, id: string | number | null, detail: unknown = {}): void {
    const prev = this.get<{ hash: string }>('SELECT hash FROM audit ORDER BY id DESC LIMIT 1')?.hash ?? '0'.repeat(64)
    const at = new Date().toISOString(), d = JSON.stringify(detail), eid = id === null ? null : String(id)
    this.run('INSERT INTO audit (at, action, entity, entity_id, detail, prev, hash) VALUES (?,?,?,?,?,?,?)', at, action, entity, eid, d, prev, sha256([prev, at, action, entity, eid ?? '', d].join('\n')))
  }

  /** Prüft Protokollkette und Prüfsummen aller festgeschriebenen Belege. */
  verify(): { ok: boolean; entries: number; documents: number; problems: string[] } {
    const problems: string[] = []
    let prev = '0'.repeat(64)
    const rows = this.all<{ id: number; at: string; action: string; entity: string; entity_id: string | null; detail: string; prev: string; hash: string }>('SELECT * FROM audit ORDER BY id')
    const finals = new Map<string, string>(), till = new Map<string, string>(), cash = new Map<string, string>()
    for (const r of rows) {
      if (r.prev !== prev || r.hash !== sha256([r.prev, r.at, r.action, r.entity, r.entity_id ?? '', r.detail].join('\n'))) problems.push(`audit:${r.id}`)
      prev = r.hash
      if (r.action === 'finalize') finals.set(r.entity_id!, (JSON.parse(r.detail) as { hash: string }).hash)
      if (r.entity === 'cash_book' && r.action === 'book') cash.set(r.entity_id!, (JSON.parse(r.detail) as { hash: string }).hash)
      if (r.entity === 'till_receipt' || r.entity === 'till_closing') till.set(`${r.entity}:${r.entity_id}`, (JSON.parse(r.detail) as { hash: string }).hash)
    }
    const docs = this.all<{ id: number; number: string }>("SELECT id, number FROM documents WHERE status = 'final'")
    for (const d of docs) if (finals.get(String(d.id)) !== this.docHash(d.id)) problems.push(`document:${d.number}`)
    if (finals.size !== docs.length) problems.push('documents:count')
    for (const a of this.all<{ id: number; sha256: string; bytes: Uint8Array }>('SELECT id, sha256, bytes FROM artifacts')) if (sha256(a.bytes) !== a.sha256) problems.push(`artifact:${a.id}`)
    for (const a of this.all<{ id: number; sha256: string; bytes: Uint8Array }>('SELECT id, sha256, bytes FROM doc_files')) if (sha256(a.bytes) !== a.sha256) problems.push(`file:${a.id}`)
    for (const a of this.all<{ id: number; sha256: string; bytes: Uint8Array }>('SELECT id, sha256, bytes FROM incoming')) if (sha256(a.bytes) !== a.sha256) problems.push(`incoming:${a.id}`)
    for (const a of this.all<{ id: number; sha256: string; bytes: Uint8Array }>('SELECT id, sha256, bytes FROM entry_files')) if (sha256(a.bytes) !== a.sha256) problems.push(`receipt:${a.id}`)
    let booked = 0
    for (const t of ['receipt', 'closing'] as const) for (const { id } of this.all<{ id: number }>(`SELECT id FROM till_${t}s`)) { booked++; if (till.get(`till_${t}:${id}`) !== this.tillHash(t, id)) problems.push(`till_${t}:${id}`) }
    if (booked !== till.size) problems.push('till:count')
    const book = this.all<{ id: number }>('SELECT id FROM cash_book'); for (const { id } of book) if (cash.get(String(id)) !== this.cashHash(id)) problems.push(`cash:${id}`)
    if (book.length !== cash.size) problems.push('cash:count')
    return { ok: problems.length === 0, entries: rows.length, documents: docs.length, problems }
  }

  docHash(id: number): string {
    const d = this.get("SELECT kind, number, series, date, partner, net, tax, gross, due_date, data, company FROM documents WHERE id = ?", id)
    const a = this.all('SELECT role, name, sha256 FROM artifacts WHERE doc_id = ? ORDER BY id', id)
    return sha256(JSON.stringify([Object.values(d ?? {}), a.map((x) => Object.values(x))]))
  }

  /** Prüfsumme eines Kassenbelegs oder Tagesabschlusses */
  tillHash(what: 'receipt' | 'closing', id: number): string { return sha256(JSON.stringify(Object.values(this.get(`SELECT * FROM till_${what}s WHERE id = ?`, id) ?? {}))) }

  /** Prüfsumme einer Zeile im Kassenbuch. Die Verbindung zum Kontoumsatz gehört nicht dazu, sie darf sich ändern. */
  cashHash(id: number): string { return sha256(JSON.stringify(Object.values(this.get('SELECT id, date, kind, amount, text, receipt, doc_id, entry_id, ref_id, bank_made, created_at FROM cash_book WHERE id = ?', id) ?? {}))) }

  static check(path: string): void {
    let db: DatabaseSync | undefined
    try {
      db = new DatabaseSync(path, { readOnly: true })
      const id = (db.prepare('PRAGMA application_id').get() as { application_id: number }).application_id
      const ok = (db.prepare('PRAGMA quick_check').get() as { quick_check: string }).quick_check
      if (id !== APP_ID || ok !== 'ok') throw new AppError('backup_invalid')
    } catch (e) { throw e instanceof AppError ? e : new AppError('backup_invalid') } finally { db?.close() }
  }
}
