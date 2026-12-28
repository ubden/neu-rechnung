import { createHash, randomBytes } from 'node:crypto'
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
  `
  -- Wer etwas getan hat. Am einzelnen Rechner bleibt das leer, ältere Zeilen behalten ihre Prüfsumme.
  ALTER TABLE audit ADD COLUMN actor TEXT;
  -- Stand vor und nach einer Änderung an Stammdaten und Einstellungen. id ist die Zeile im Protokoll, dort stehen nur Feldnamen und Prüfsumme.
  -- Wird ein Kunde ohne Belege gelöscht, verschwinden auch seine früheren Angaben, und die Kette bleibt trotzdem prüfbar.
  CREATE TABLE history (id INTEGER PRIMARY KEY REFERENCES audit(id), entity TEXT NOT NULL, entity_id TEXT, was TEXT NOT NULL, now TEXT, salt TEXT NOT NULL) STRICT;
  CREATE INDEX history_entity ON history(entity, entity_id);
  CREATE TRIGGER history_locked_u BEFORE UPDATE ON history BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER history_locked_d BEFORE DELETE ON history WHEN OLD.entity <> 'contact' OR EXISTS (SELECT 1 FROM contacts WHERE id = CAST(OLD.entity_id AS INTEGER)) BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;

  -- Abgeschlossene Monate. Eine Zeile schließt auch alles davor ab und lässt sich nicht zurücknehmen.
  CREATE TABLE closings (month TEXT PRIMARY KEY, at TEXT NOT NULL, data TEXT NOT NULL) STRICT;
  CREATE TRIGGER closings_locked_i BEFORE INSERT ON closings WHEN NEW.month <= (SELECT max(month) FROM closings) BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER closings_locked_u BEFORE UPDATE ON closings BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER closings_locked_d BEFORE DELETE ON closings BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  -- In einem abgeschlossenen Monat hebt eine Gegenbuchung auf, was sonst als entfernt markiert würde. undoes nennt die aufgehobene Zeile.
  ALTER TABLE payments ADD COLUMN undoes INTEGER REFERENCES payments(id);
  ALTER TABLE entries ADD COLUMN undoes INTEGER REFERENCES entries(id);
  CREATE UNIQUE INDEX payments_undoes ON payments(undoes) WHERE undoes IS NOT NULL;
  CREATE UNIQUE INDEX entries_undoes ON entries(undoes) WHERE undoes IS NOT NULL;
  CREATE TRIGGER payments_locked_r BEFORE UPDATE OF undoes ON payments BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER entries_locked_r BEFORE UPDATE OF undoes ON entries BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  -- Was gilt: weder entfernt noch durch eine Gegenbuchung aufgehoben
  CREATE VIEW live_payments AS SELECT * FROM payments p WHERE p.voided = 0 AND p.undoes IS NULL AND NOT EXISTS (SELECT 1 FROM payments x WHERE x.undoes = p.id);
  CREATE VIEW live_entries AS SELECT * FROM entries e WHERE e.voided = 0 AND e.undoes IS NULL AND NOT EXISTS (SELECT 1 FROM entries x WHERE x.undoes = e.id);
  -- Eine E-Rechnung gehört zu höchstens einer geltenden Ausgabe.
  DROP INDEX entries_incoming;
  CREATE INDEX entries_incoming ON entries(incoming_id) WHERE incoming_id IS NOT NULL;
  CREATE TRIGGER entries_incoming_i BEFORE INSERT ON entries WHEN NEW.incoming_id IS NOT NULL AND EXISTS (SELECT 1 FROM live_entries WHERE incoming_id = NEW.incoming_id) BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER entries_incoming_u BEFORE UPDATE OF incoming_id ON entries WHEN NEW.incoming_id IS NOT NULL AND EXISTS (SELECT 1 FROM live_entries WHERE incoming_id = NEW.incoming_id AND id <> NEW.id) BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER entries_closed_u BEFORE UPDATE ON entries WHEN (substr(OLD.date, 1, 7) <= (SELECT max(month) FROM closings) OR (NEW.date <> OLD.date AND substr(NEW.date, 1, 7) <= (SELECT max(month) FROM closings)))
    AND (NEW.supplier <> OLD.supplier OR NEW.number <> OLD.number OR NEW.date <> OLD.date OR NEW.category <> OLD.category OR NEW.gross <> OLD.gross OR NEW.taxes <> OLD.taxes OR NEW.years IS NOT OLD.years OR NEW.tax_year IS NOT OLD.tax_year OR NEW.vat <> OLD.vat OR NEW.voided <> OLD.voided) BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER payments_closed_u BEFORE UPDATE ON payments WHEN substr(OLD.date, 1, 7) <= (SELECT max(month) FROM closings)
    AND (NEW.voided <> OLD.voided OR (OLD.bank_tx IS NOT NULL AND (NEW.bank_tx IS NOT OLD.bank_tx OR NEW.bank_amount IS NOT OLD.bank_amount))) BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER entry_files_closed_u BEFORE UPDATE OF voided ON entry_files WHEN (SELECT substr(date, 1, 7) FROM entries WHERE id = OLD.entry_id) <= (SELECT max(month) FROM closings) BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER bank_tx_closed_d BEFORE DELETE ON bank_tx WHEN substr(OLD.date, 1, 7) <= (SELECT max(month) FROM closings) BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;

  -- Fassungen der Verfahrensdokumentation. facts hält fest, von welchen Einstellungen sie ausgeht.
  CREATE TABLE procedures (id INTEGER PRIMARY KEY, at TEXT NOT NULL, facts TEXT NOT NULL, answers TEXT NOT NULL, sha256 TEXT NOT NULL, bytes BLOB NOT NULL) STRICT;
  CREATE TRIGGER procedures_locked_i BEFORE INSERT ON procedures WHEN NEW.id <> (SELECT coalesce(max(id), 0) + 1 FROM procedures) BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER procedures_locked_u BEFORE UPDATE ON procedures BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER procedures_locked_d BEFORE DELETE ON procedures BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  `,
  `
  -- Mehrere Personen auf dem Server. rev zählt jedes Sichern eines Entwurfs, damit niemand die Eingaben eines anderen überschreibt, ready hält fest, wer ihn wann zur Freigabe vorgelegt hat.
  ALTER TABLE documents ADD COLUMN rev INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE documents ADD COLUMN saved_by TEXT;
  ALTER TABLE documents ADD COLUMN ready TEXT;
  -- Wem ein Zeiteintrag gehört. Am einzelnen Rechner bleibt das leer.
  ALTER TABLE times ADD COLUMN owner TEXT;
  -- Kennzeichen vom Telefon. Kommt derselbe Eintrag nach einer Unterbrechung noch einmal an, entsteht kein zweiter.
  ALTER TABLE times ADD COLUMN once TEXT;
  CREATE UNIQUE INDEX times_once ON times(once);
  `,
  `
  -- Sendungen an ELSTER. Die Zeile entsteht, bevor etwas hinausgeht. Bleibt offen, ob sie ankam, entscheidet ein Mensch. Von selbst geht nichts ein zweites Mal hinaus.
  CREATE TABLE elster_ops (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('return','special','extension')), period TEXT NOT NULL, test INTEGER NOT NULL, state TEXT NOT NULL CHECK (state IN ('open','unknown','sent','failed')), data TEXT NOT NULL, xml TEXT NOT NULL,
    created_at TEXT NOT NULL, sent_at TEXT, done_at TEXT, ticket TEXT, answer TEXT, code TEXT, reason TEXT, detail TEXT, return_id INTEGER REFERENCES vat_returns(id), sha256 TEXT, bytes BLOB
  ) STRICT;
  CREATE INDEX elster_ops_period ON elster_ops(period, kind);
  CREATE INDEX elster_ops_return ON elster_ops(return_id) WHERE return_id IS NOT NULL;
  CREATE TRIGGER elster_ops_new BEFORE INSERT ON elster_ops WHEN NEW.state <> 'open' OR NEW.sent_at IS NOT NULL BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER elster_ops_one BEFORE INSERT ON elster_ops WHEN EXISTS (SELECT 1 FROM elster_ops WHERE state IN ('open','unknown') AND kind = NEW.kind AND period = NEW.period AND test = NEW.test) BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER elster_ops_locked_u BEFORE UPDATE ON elster_ops WHEN OLD.state IN ('sent','failed') OR NEW.id <> OLD.id OR NEW.kind <> OLD.kind OR NEW.period <> OLD.period OR NEW.test <> OLD.test OR NEW.data <> OLD.data OR NEW.xml <> OLD.xml OR NEW.created_at <> OLD.created_at OR (OLD.sent_at IS NOT NULL AND NEW.sent_at IS NOT OLD.sent_at) BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  CREATE TRIGGER elster_ops_locked_d BEFORE DELETE ON elster_ops BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  -- Was das Finanzamt über ELSTER schon hat, lässt sich hier nicht zurücknehmen, nur berichtigen.
  CREATE TRIGGER vat_returns_locked_e BEFORE UPDATE OF voided ON vat_returns WHEN EXISTS (SELECT 1 FROM elster_ops WHERE return_id = OLD.id) BEGIN SELECT RAISE(ABORT, 'LOCKED'); END;
  `,
]
export const APP_ID = 0x4e527231 // "NRr1"

const ZERO = '0'.repeat(64)

/** Was die Dienste von der Datenbank brauchen. Am Rechner ist das SQLite, auf dem Server übersetzt pg.ts nach PostgreSQL. */
export interface Raw {
  exec(sql: string): void
  prepare(sql: string): { all(...p: unknown[]): unknown[]; get(...p: unknown[]): unknown; run(...p: unknown[]): { lastInsertRowid: number | bigint } }
  close(): void
  readonly isOpen: boolean
  /** Ersetzt den Bestand durch den einer Sicherung. Ohne diese Funktion wird die Datei selbst ausgetauscht. */
  load?(file: string): number
  /** Der Aufbau steht. Ab jetzt genügen die Rechte für die tägliche Arbeit. */
  ready?(): void
}

export type Row = Record<string, string | number | null | Uint8Array>
export interface Verified { ok: boolean; entries: number; documents: number; problems: string[] }
/** Letzte Zeile des Protokolls. Sie steht für alles davor. */
export interface Head { id: number; hash: string; at: string }
interface AuditRow { id: number; at: string; action: string; entity: string; entity_id: string | null; detail: string; prev: string; hash: string; actor: string | null }
/** Ältere Zeilen kennen keine Person, ihre Prüfsumme bleibt, wie sie war. */
const link = (r: Omit<AuditRow, 'id' | 'hash'>): string => sha256([r.prev, r.at, r.action, r.entity, r.entity_id ?? '', r.detail, ...(r.actor === null ? [] : [r.actor])].join('\n'))
const stateHash = (h: { salt: string; was: string; now: string | null }): string => sha256([h.salt, h.was, h.now ?? ''].join('\n'))
export const sha256 = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('hex')

const copies = (path: string) => join(dirname(path), 'Vor dem Update')
/** Scheitert die Kopie, läuft die Umstellung trotzdem: Sie gelingt ganz oder gar nicht. */
function keepCopy(raw: Raw, path: string, version: number): void {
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
  raw: Raw
  path: string
  /** Steigt mit jedem Schreiben. Wer etwas Berechnetes aufhebt, erkennt daran, ob es noch gilt. */
  writes = 0
  /** Prüfsumme der letzten Protokollzeile, solange ein Vorgang läuft. Bis zu seinem Ende schreibt niemand anderes. */
  private tip?: string; private open = false
  /** Wer gerade arbeitet. Das setzt nur der Server mit mehreren Benutzern. */
  actor: () => string | null = () => null
  constructor(path: string, raw: Raw = new DatabaseSync(path) as Raw) {
    this.path = path
    this.raw = raw
    this.raw.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; PRAGMA busy_timeout = 4000;')
    const version = Number(this.get('PRAGMA user_version')!.user_version)
    if (version > MIGRATIONS.length) { this.raw.close(); throw new AppError('db_newer') }
    // Vor jeder Umstellung bleibt eine Kopie des alten Stands liegen, falls die neue Version Ärger macht.
    if (version > 0 && version < MIGRATIONS.length) keepCopy(this.raw, path, version)
    dropCopies(path)
    for (let v = version; v < MIGRATIONS.length; v++) this.tx(() => { this.raw.exec(MIGRATIONS[v]); this.raw.exec(`PRAGMA user_version = ${v + 1}; PRAGMA application_id = ${APP_ID};`) })
    this.raw.ready?.()
  }
  all<T = Row>(sql: string, ...p: unknown[]): T[] { return this.raw.prepare(sql).all(...p) as T[] }
  get<T = Row>(sql: string, ...p: unknown[]): T | undefined { return this.raw.prepare(sql).get(...p) as T | undefined }
  run(sql: string, ...p: unknown[]): number { this.writes++; return Number(this.raw.prepare(sql).run(...p).lastInsertRowid) }
  tx<T>(fn: () => T): T {
    this.raw.exec('BEGIN IMMEDIATE'); this.tip = undefined; this.open = true
    try { const r = fn(); this.raw.exec('COMMIT'); return r } catch (e) { this.writes++; this.raw.exec('ROLLBACK'); throw e } finally { this.open = false }
  }

  /** Verkettetes Änderungsprotokoll: jede Zeile enthält die Prüfsumme der vorherigen. */
  audit(action: string, entity: string, id: string | number | null, detail: unknown = {}): number {
    const r = { at: new Date().toISOString(), action, entity, entity_id: id === null ? null : String(id), detail: JSON.stringify(detail), prev: (this.open ? this.tip : undefined) ?? this.head()?.hash ?? ZERO, actor: this.actor() }, hash = link(r)
    const row = this.run('INSERT INTO audit (at, action, entity, entity_id, detail, prev, hash, actor) VALUES (?,?,?,?,?,?,?,?)', r.at, r.action, r.entity, r.entity_id, r.detail, r.prev, hash, r.actor)
    this.tip = hash; return row
  }
  head(): Head | undefined { return this.get<Head & Record<string, never>>('SELECT id, hash, at FROM audit ORDER BY id DESC LIMIT 1') }
  /** Hält eine Änderung an Stammdaten oder Einstellungen fest. Ohne Unterschied entsteht nichts. Passwörter gehören nicht hierher. Nur in einer Transaktion aufrufen. */
  change(entity: string, id: string | number | null, was: object | null, now: object | null): void {
    if (!was) { if (now) this.audit('create', entity, id); return }
    const a = was as Record<string, unknown>, b = (now ?? {}) as Record<string, unknown>, fields = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).sort()
    if (now && !fields.length) return
    // Das Salz sorgt dafür, dass sich aus der Prüfsumme nach einer Löschung nichts mehr erraten lässt.
    const h = { salt: randomBytes(16).toString('hex'), was: JSON.stringify(was), now: now && JSON.stringify(now) }
    const row = this.audit(now ? 'update' : 'delete', entity, id, { ...(now ? { fields } : {}), state: stateHash(h) })
    this.run('INSERT INTO history (id, entity, entity_id, was, now, salt) VALUES (?,?,?,?,?,?)', row, entity, id === null ? null : String(id), h.was, h.now, h.salt)
  }

  /** Prüft Protokollkette und Prüfsummen aller festgeschriebenen Belege. */
  verify(): Verified { const s = this.scan(); for (;;) { const r = s.next(); if (r.done) return r.value } }
  /** Dieselbe Prüfung mit Pausen, damit das Programm dabei bedienbar bleibt. */
  async verifySoon(rest: () => Promise<unknown>): Promise<Verified> { const s = this.scan(); for (;;) { const r = s.next(); if (r.done) return r.value; await rest() } }
  /** Liest in Häppchen, damit auch große Datenbestände in den Speicher passen. Zwischen zwei Häppchen darf weitergearbeitet werden: Neue Zeilen kommen vor jedem Vergleich dazu. */
  private *scan(): Generator<void, Verified> {
    const problems: string[] = [], finals = new Map<string, string>(), booked = new Map<string, string>(), states = new Map<string, { state: string; who: string | null }>(), gone = new Set<string | null>()
    let last = 0, prev = ZERO, entries = 0, documents = 0
    const more = (): boolean => {
      const rows = this.all<AuditRow>('SELECT id, at, action, entity, entity_id, detail, prev, hash, actor FROM audit WHERE id > ? ORDER BY id LIMIT 500', last)
      for (const r of rows) {
        if (r.prev !== prev || r.hash !== link(r)) problems.push(`audit:${r.id}`)
        prev = r.hash; last = r.id; entries++
        if (r.action === 'finalize') finals.set(r.entity_id!, (JSON.parse(r.detail) as { hash: string }).hash)
        else if (r.action === 'contact_delete') gone.add(r.entity_id)
        else if ((r.entity === 'cash_book' && r.action === 'book') || r.entity === 'till_receipt' || r.entity === 'till_closing' || (r.entity === 'month' && r.action === 'close') || r.entity === 'procedure' || (r.entity === 'elster_op' && r.action === 'elster_sent')) booked.set(`${r.entity}:${r.entity_id}`, (JSON.parse(r.detail) as { hash: string }).hash)
        else if (r.detail.includes('"state":"')) { const d = JSON.parse(r.detail) as { state?: unknown }; if (typeof d.state === 'string' && /^[0-9a-f]{64}$/.test(d.state)) states.set(String(r.id), { state: d.state, who: r.entity === 'contact' ? r.entity_id : null }) }
      }
      return rows.length === 500
    }
    const fresh = () => { while (more()); }
    while (more()) yield

    const seen = new Set<string>(), check = (d: { id: number; number: string }) => { seen.add(String(d.id)); documents++; if (finals.get(String(d.id)) !== this.docHash(d.id)) problems.push(`document:${d.number}`) }
    for (let at = 0; ;) {
      fresh(); const docs = this.all<{ id: number; number: string }>("SELECT id, number FROM documents WHERE status = 'final' AND id > ? ORDER BY id LIMIT 100", at)
      docs.forEach(check); if (docs.length < 100) break
      at = docs.at(-1)!.id; yield
    }
    for (const [name, table] of [['artifact', 'artifacts'], ['file', 'doc_files'], ['incoming', 'incoming'], ['receipt', 'entry_files'], ['procedure', 'procedures']]) for (let at = 0; ;) {
      yield
      // Dateien einzeln lesen, zusammen können es mehrere Gigabyte sein.
      const ids = this.all<{ id: number }>(`SELECT id FROM ${table} WHERE id > ? ORDER BY id LIMIT 20`, at)
      for (const { id } of ids) { const a = this.get<{ sha256: string; bytes: Uint8Array } & Record<string, never>>(`SELECT sha256, bytes FROM ${table} WHERE id = ?`, id); if (a && sha256(a.bytes) !== a.sha256) problems.push(`${name}:${id}`) }
      if (ids.length < 20) break
      at = ids.at(-1)!.id
    }
    for (let at = 0; ;) {
      yield; fresh()
      const rows = this.all<{ id: number; was: string; now: string | null; salt: string }>('SELECT id, was, now, salt FROM history WHERE id > ? ORDER BY id LIMIT 200', at)
      for (const h of rows) { if (states.get(String(h.id))?.state !== stateHash(h)) problems.push(`history:${h.id}`); states.delete(String(h.id)) }
      if (rows.length < 200) break
      at = rows.at(-1)!.id
    }

    // Ab hier ohne Pause, damit die Zahlen zusammenpassen.
    yield; fresh()
    for (const d of this.all<{ id: number; number: string }>("SELECT id, number FROM documents WHERE status = 'final'")) if (!seen.has(String(d.id))) check(d)
    if (finals.size !== documents) problems.push('documents:count')
    const compare = (name: string, entity: string, rows: { id: number | string }[], hash: (id: never) => string) => { for (const { id } of rows) { const k = `${entity}:${id}`; if (booked.get(k) !== hash(id as never)) problems.push(`${name}:${id}`); booked.delete(k) } if ([...booked.keys()].some((k) => k.startsWith(`${entity}:`))) problems.push(`${name}:count`) }
    compare('till_receipt', 'till_receipt', this.all('SELECT id FROM till_receipts'), (id: number) => this.tillHash('receipt', id)); compare('till_closing', 'till_closing', this.all('SELECT id FROM till_closings'), (id: number) => this.tillHash('closing', id))
    compare('cash', 'cash_book', this.all('SELECT id FROM cash_book'), (id: number) => this.cashHash(id)); compare('month', 'month', this.all('SELECT month AS id FROM closings'), (id: string) => this.closingHash(id)); compare('procedure', 'procedure', this.all('SELECT id FROM procedures'), (id: number) => this.procedureHash(id)); compare('elster', 'elster_op', this.all("SELECT id FROM elster_ops WHERE state = 'sent'"), (id: number) => this.elsterHash(id))
    // Frühere Angaben dürfen nur fehlen, wenn der Kunde gelöscht wurde.
    for (const [id, x] of states) if ((x.who === null || !gone.has(x.who)) && !this.get('SELECT 1 FROM history WHERE id = ?', Number(id))) problems.push(`history:${id}`)
    return { ok: problems.length === 0, entries, documents, problems }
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

  /** Prüfsumme eines Monatsabschlusses */
  closingHash(month: string): string { return sha256(JSON.stringify(Object.values(this.get('SELECT month, at, data FROM closings WHERE month = ?', month) ?? {}))) }

  /** Prüfsumme einer Fassung der Verfahrensdokumentation */
  /** Was gesendet wurde und was ELSTER geantwortet hat. Das Protokoll als PDF steht mit seiner Prüfsumme darin. */
  elsterHash(id: number): string { const r = this.get<Row>('SELECT id, kind, period, test, state, data, xml, created_at, sent_at, done_at, ticket, answer, code, reason, detail, return_id, sha256, bytes FROM elster_ops WHERE id = ?', id); return sha256(JSON.stringify(Object.values({ ...r, bytes: r?.bytes ? sha256(r.bytes as Uint8Array) : null }))) }
  procedureHash(id: number): string { return sha256(JSON.stringify(Object.values(this.get('SELECT id, at, facts, answers, sha256 FROM procedures WHERE id = ?', id) ?? {}))) }

  /** Letzte Protokollzeile einer Sicherung, ohne sie umzustellen. Fehlt darin eine der genannten Zeilen, gehört sie zu einem anderen Bestand. */
  static headOf(path: string, marks: Pick<Head, 'id' | 'hash'>[] = []): Head | undefined {
    let db: DatabaseSync | undefined
    try { db = new DatabaseSync(path, { readOnly: true }); const has = db.prepare('SELECT 1 FROM audit WHERE id = ? AND hash = ?'); return marks.every((m) => has.get(m.id, m.hash)) ? (db.prepare('SELECT id, hash, at FROM audit ORDER BY id DESC LIMIT 1').get() as Head | undefined) : undefined } catch { return undefined } finally { db?.close() }
  }
  /** Steht in der Sicherung eine Kasse, die noch in Betrieb ist? */
  static liveTill(path: string): boolean { const db = new DatabaseSync(path, { readOnly: true }); try { return !!db.prepare('SELECT 1 FROM till_tse WHERE retired_at IS NULL LIMIT 1').get() } catch { return false } finally { db.close() } }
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
