/**
 * Verfahrensdokumentation (GoBD Rz. 151 bis 155). Das Programm beschreibt, was es tut und wie es eingerichtet ist; ein paar Antworten ergänzt der Nutzer einmal.
 * Jede Fassung bleibt als PDF gespeichert. Ändert sich eine Einstellung, von der der Text abhängt, schlägt das Programm eine neue vor.
 */
import { accountLabel } from '../core/accounts.ts'
import { localToday } from '../core/calc.ts'
import { AppError } from '../core/errors.ts'
import { fmtDate } from '../core/format.ts'
import { LEGAL } from '../core/legal-rules.ts'
import type { ModuleId } from '../core/modules.ts'
import type { Company } from '../core/types.ts'
import type { VatRule } from '../core/vat.ts'
import { CLOUD_PRESETS } from '../cloud/presets.ts'
import { SYNC_LABELS } from '../cloud/store.ts'
import { sha256 } from '../db/db.ts'
import { procedurePdf } from '../pdf/procedure.ts'
import { FILE_SHOPS, SHOPS, SHOP_NAMES, type ShopId } from '../shops/order.ts'
import { accounts, mainId } from './accounts.ts'
import { VERSION, type App } from './app.ts'
import { cardDevice } from './cards.ts'
import { elsterUsed } from './elster.ts'
import { fintsState } from './fints.ts'
import { systemName } from './legal.ts'
import { mailSettings } from './mailer.ts'
import { formatNumber } from './numbering.ts'
import { tseRows } from './till.ts'
import { isRole, type Right, type RoleId } from './rights.ts'
import type { Person, ProcedureAnswers, ProcedureArea, ProcedureState, ShopLink } from './types.ts'
import { ruleOf, vatShown } from './vat.ts'

/** Alles aus den Einstellungen, was im Text steht. Je Bereich ein Wert, damit sich zwei Fassungen vergleichen lassen. */
export interface ProcedureFacts {
  company: Pick<Company, 'name' | 'street' | 'zip' | 'city' | 'taxNumber' | 'vatId' | 'smallBusiness'>
  place: { dir: string; os: string; server?: 'PostgreSQL' | 'SQLite'; split?: boolean }
  /** Nur auf dem Server. Eine Betriebsprüfung ändert nichts am Ablauf und steht deshalb nicht darin. */
  people?: Person[]
  modules: ModuleId[]
  numbers: { invoice: string; format: string }
  accounts: { label: string; main: boolean; off: boolean }[]
  mail: { from: string | null; fetch: string | null }
  backup: { dir: string | null; cloud: string | null }
  vat: VatRule | null
  datev: string | null
  till: { register: string; serial: string; provider: string; form: string | null; certId: string; until: string | null; test: boolean; card: string | null; drawer: boolean } | null
  shops: { shop: ShopId; name: string; auto: boolean; send: boolean }[]
  oss: boolean
  /** Banken, deren Umsätze das Programm selbst holt. Fehlt, wenn es keine gibt. */
  fetch?: { bank: string; daily: boolean }[]
  /** Voranmeldungen gehen direkt an ELSTER. Fehlt, solange das nicht eingerichtet ist. */
  elster?: true
}
/** Steht im Dokument, ändert sich aber laufend und ist kein Grund für eine neue Fassung. */
interface Stored { facts: ProcedureFacts; version: string; system: string }
export interface ProcedureSection { title: string; text: string[] }
export interface ProcedureVersion { id: number; at: string; by: string; changed: ProcedureArea[] | null }
export interface ProcedureDoc { id: number; at: string; facts: ProcedureFacts; answers: ProcedureAnswers; version: string; sections: ProcedureSection[]; versions: ProcedureVersion[] }

const AREAS = ['company', 'place', 'people', 'modules', 'numbers', 'accounts', 'mail', 'backup', 'vat', 'datev', 'till', 'shops', 'oss', 'fetch', 'elster'] as const satisfies readonly (keyof ProcedureFacts)[]
const list = (x: string[]): string => (x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} und ${x.at(-1)}`)
const clean = (s: unknown, max = 200): string => String(s ?? '').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, max)
const OS: Record<string, string> = { win32: 'Windows', darwin: 'macOS', linux: 'Linux', browser: 'Browser' }

export function procedureFacts(app: App): ProcedureFacts {
  const c = app.company(), p = app.prefs(), mail = mailSettings(app), cloud = app.setting<{ provider: string; endpoint?: string }>('cloud'), on = (m: ModuleId) => p.modules.includes(m)
  const preset = cloud && CLOUD_PRESETS.find((x) => x.id === cloud.provider), tse = on('till') ? tseRows(app).filter((t) => !t.retired).at(-1) : undefined, main = mainId(app), bank = on('bank') ? fintsState(app) : undefined
  return {
    company: { name: c.name, street: c.street, zip: c.zip, city: c.city, taxNumber: c.taxNumber, vatId: c.vatId, smallBusiness: !!c.smallBusiness },
    place: { dir: app.opt.dataDir, os: OS[process.platform] ?? process.platform, ...(app.opt.server ? { server: app.opt.server.database, split: app.opt.server.split } : {}) },
    ...(app.opt.people ? { people: app.opt.people() } : {}),
    modules: p.modules,
    numbers: { invoice: p.numberFormats.invoice, format: p.defaultEFormat },
    accounts: accounts(app).map((a) => ({ label: accountLabel(a), main: a.id === main, off: !!a.off })),
    mail: { from: mail.smtp.host && mail.fromAddress ? mail.fromAddress : null, fetch: mail.imap.enabled ? mail.imap.user : null },
    backup: { dir: app.autoDir() ?? null, cloud: cloud ? preset?.label ?? SYNC_LABELS[cloud.provider.replace(/-\d+$/, '')] ?? (cloud.endpoint ? new URL(cloud.endpoint).hostname : cloud.provider) : null },
    vat: vatShown(app) ? ruleOf(app.setting('vat'), Number(localToday().slice(0, 4))) : null,
    datev: p.datev.consultant || p.datev.client ? p.datev.chart : null,
    till: tse ? { register: tse.register, serial: tse.info.serial, provider: tse.provider, form: tse.info.form ?? null, certId: tse.info.certId, until: tse.info.until ?? null, test: tse.info.test, card: cardDevice(app)?.name ?? null, drawer: p.drawer.on } : null,
    shops: on('shops') ? SHOPS.flatMap((shop) => { const l = app.setting<ShopLink>(`shop_${shop}`); return l ? [{ shop, name: l.name, auto: !!l.auto, send: !!l.send }] : [] }) : [],
    oss: p.oss,
    ...(bank?.ready && bank.links.length ? { fetch: bank.links.map((l) => ({ bank: l.bank, daily: l.saved })) } : {}),
    ...(vatShown(app) && elsterUsed(app) ? { elster: true as const } : {}),
  }
}
export const factsDiffer = (a: ProcedureFacts, b: ProcedureFacts): ProcedureArea[] => AREAS.filter((k) => JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null))

const MODULE_DE: Record<ModuleId, string> = {
  quotes: 'Angebote', orders: 'Aufträge und Lieferscheine', recurring: 'wiederkehrende Rechnungen', progress: 'Abschlags- und Schlussrechnungen', self_billing: 'Gutschriften nach § 14 Abs. 2 UStG', bank: 'Bank', expenses: 'Ausgaben und Gewinn', vat: 'Umsatzsteuer',
  stock: 'Lager', labels: 'Etiketten', quick_sale: 'Schnellverkauf', time: 'Zeiten', measure: 'Aufmaß', shops: 'Onlineshops', cashbook: 'Kassenbuch', till: 'Kasse mit Bargeld',
}
const ROLE_DE: Record<RoleId, [string, string]> = {
  owner: ['Inhaber', 'darf alles, auch Einstellungen, Benutzer und Sicherungen'], books: ['Buchhaltung', 'schreibt und bucht alles, exportiert und schließt Monate ab, ändert aber keine Einstellungen'],
  office: ['Büro', 'schreibt Belege bis zum Festschreiben, bearbeitet Eingang, Artikel, Zeiten und Shops, sieht aber keine Bank und keine Ausgaben'], staff: ['Mitarbeit', 'erfasst eigene Zeiten und Aufmaße und gibt Belege ab'],
  advisor: ['Steuerberatung', 'liest alle Belege und Bücher und exportiert, ändert nichts'], auditor: ['Betriebsprüfung', 'liest nur die gewählten Jahre'],
}
const RIGHT_DE: Record<Right, string> = {
  docs: 'Belege ansehen', write: 'Belege schreiben', final: 'festschreiben', pay: 'Zahlungen buchen', books: 'Buchhaltung ansehen', book: 'Ausgaben buchen', close: 'Monate abschließen', export: 'Daten exportieren', inbox: 'Eingang bearbeiten', receipts: 'Belege abgeben',
  goods: 'Artikel pflegen', time: 'eigene Zeiten erfassen', times: 'alle Zeiten bearbeiten', measure: 'Aufmaße erfassen', shops: 'Onlineshops bearbeiten', settings: 'Einstellungen ändern', backup: 'Sicherungen erstellen', users: 'Benutzer verwalten',
}
/** Je Rolle eine Zeile: wer sie hat und was sie erlaubt */
function roleLines(people: Person[]): string[] {
  const by = new Map<string, Person[]>(); for (const p of people) { const k = p.rights ? `eigen ${p.role}` : p.role; by.set(k, [...(by.get(k) ?? []), p]) }
  const order = Object.keys(ROLE_DE), at = (r: string) => (isRole(r) ? order.indexOf(r) : order.length)
  return [...by].sort(([a], [b]) => at(a) - at(b) || a.localeCompare(b, 'de')).map(([key, who]) => {
    const [name, may] = isRole(key) ? ROLE_DE[key] : [who[0].role, `eigene Rolle mit diesen Rechten: ${list((who[0].rights ?? []).map((r) => RIGHT_DE[r as Right] ?? r))}`]
    return `${name} (${may}): ${list(who.map((w) => w.name))}.`
  })
}
/** Der Text aus Einrichtung und Antworten. Er sagt nur, was das Programm wirklich tut oder der Nutzer angegeben hat. */
export function procedureText(f: ProcedureFacts, a: ProcedureAnswers, version: string, system: string): ProcedureSection[] {
  const on = (m: ModuleId) => f.modules.includes(m), out: ProcedureSection[] = [], add = (title: string, ...text: (string | false | null | undefined | '')[]) => { out.push({ title, text: text.filter((x): x is string => !!x) }) }
  const small = f.company.smallBusiness, cash = on('cashbook') && !f.till, often = a.rhythm === 'day' ? 'täglich' : 'mindestens einmal in der Woche', used = f.accounts.filter((x) => !x.off), guard = a.guard.filter((g) => g === 'disk' || !f.place.server), srv = f.place.server, box = srv ? 'Server' : 'Rechner'

  add('Umfang und Zuständigkeit',
    `${f.company.name} schreibt, empfängt, prüft und verwahrt mit Neu-Rechnung Rechnungen und die Aufzeichnungen dazu. Dieses Dokument beschreibt den Ablauf und gilt bis zur nächsten Fassung.`,
    `Zuständig ist ${a.responsible}.${f.people ? ' Wer mit dem Programm arbeitet, steht unter „Benutzer und Rechte“.' : a.access ? ` Mit dem Programm arbeiten außerdem: ${a.access}.` : ' Sonst arbeitet niemand mit dem Programm.'}${a.advisor ? ` Die Steuerberatung übernimmt ${a.advisor}.` : ''}`,
    f.modules.length > 0 && `Eingeschaltet sind diese Teile des Programms: ${list(f.modules.map((m) => MODULE_DE[m]))}.`,
    'Neu-Rechnung ersetzt keine Finanzbuchhaltung und keinen Jahresabschluss.')
  add('Technik und Zugang',
    srv ? `Das Programm läuft auf einem Server, den das Unternehmen selbst betreibt oder betreiben lässt (${system}). Gearbeitet wird im Browser. Diese Fassung beschreibt Neu-Rechnung ${version}.` : `Das Programm läuft auf einem Rechner des Unternehmens (${system}) und braucht keinen Server. Diese Fassung beschreibt Neu-Rechnung ${version}.`,
    srv === 'PostgreSQL' ? `Alle Daten liegen in einer PostgreSQL-Datenbank, Sicherungen und Schlüssel im Datenordner des Servers. Jede weitere Firma im Programm hat einen eigenen Bereich in der Datenbank, ein eigenes Protokoll und eigene Sicherungen.` : `Alle Daten liegen in einer SQLite-Datenbank im Ordner ${f.place.dir}. Jede weitere Firma im Programm hat eine eigene Datenbank, ein eigenes Protokoll und eigene Sicherungen.`,
    guard.length ? `Der ${box} ist geschützt durch ${list([...(guard.includes('password') ? ['ein Benutzerkonto mit Kennwort'] : []), ...(guard.includes('disk') ? ['eine verschlüsselte Festplatte'] : [])])}.` : `Zum Schutz des ${box}s enthält diese Fassung keine Angaben.`,
    'Kennwörter und Schlüssel zu E-Mail, Shops, Kasse und Sicherung speichert das Programm nur verschlüsselt. '
      + (srv ? 'Der Schlüssel dazu liegt in einer eigenen Datei im Datenordner des Servers, nicht in der Datenbank.' : 'Den Schlüssel dazu verwahrt das Betriebssystem.'),
    'Das Programm ist quelloffen. Quelltext, Anleitung und Änderungen jeder Version stehen unter https://github.com/ubden/neu-rechnung.')
  if (f.people) add('Benutzer und Rechte',
    'Jede Person hat ein eigenes Konto mit eigenem Passwort. Gespeichert ist nur dessen Prüfwert. Eine zweite Stufe mit Code vom Handy lässt sich je Konto einschalten. Nach mehreren falschen Versuchen sperrt das Programm weitere für eine Weile.',
    'Was jemand darf, legt die Rolle fest. Sie gilt je Firma. Der Server prüft sie bei jedem Vorgang, nicht nur in der Anzeige.',
    ...roleLines(f.people),
    'Wer Belege schreiben, aber nicht festschreiben darf, legt den Entwurf zur Freigabe vor. Festgeschrieben wird er von einer Person mit diesem Recht.',
    'Wer ausscheidet, wird gesperrt. Das Konto und die Einträge dieser Person im Protokoll bleiben erhalten. Das Protokoll hält auch fest, wer wann einen Zugang oder eine andere Rolle bekommen hat.')
  add('Ausgangsrechnungen',
    'Jede Rechnung beginnt als Entwurf. Entwürfe lassen sich ändern und löschen und haben noch keine Rechnungsnummer. Das Protokoll hält fest, wenn ein Entwurf gelöscht wird.',
    'Beim Festschreiben prüft das Programm die Pflichtangaben. E-Rechnungen durchlaufen zusätzlich die amtlichen Prüfregeln für EN 16931 und XRechnung. Bei einem Fehler bricht der Vorgang ab, und es wird keine Nummer verbraucht.',
    `Erst mit dem Festschreiben vergibt das Programm die nächste Nummer. Sie folgt dem Muster ${f.numbers.invoice}, zum Beispiel ${formatNumber(f.numbers.invoice, localToday(), 1)}. PDF und XML werden mit ihrer Prüfsumme (SHA-256) gespeichert.`,
    'Festgeschriebene Belege lassen sich weder ändern noch löschen. Korrekturen laufen über Stornorechnung, Rechnungskorrektur oder Erstattung mit Bezug auf den ursprünglichen Beleg.',
    small && 'Das Unternehmen ist Kleinunternehmer nach § 19 UStG. Die Rechnungen weisen keine Umsatzsteuer aus und nennen den Grund.',
    f.mail.from ? `Rechnungen gehen per E-Mail von ${f.mail.from} hinaus. Empfänger, Kopien, Anhänge und Zeitpunkt stehen beim Beleg.` : 'Das Programm gibt Rechnungen als Datei oder auf Papier aus. Der Versand per E-Mail aus dem Programm ist nicht eingerichtet.',
    'Notizen und Anhänge zum Beleg gehören nicht zum Beleg selbst und bleiben änderbar. Ein mitgesendeter Anhang lässt sich nicht mehr löschen.',
    on('recurring') && 'Aus wiederkehrenden Rechnungen entstehen nur Entwürfe. Jeder wird geprüft und von Hand festgeschrieben.')
  add('Eingangsrechnungen',
    f.mail.fetch ? `Das Programm holt E-Rechnungen aus dem Postfach ${f.mail.fetch}. Es liest nur und ändert dort nichts. Dateien aus anderen Quellen werden von Hand eingelesen.` : 'E-Rechnungen werden als Datei eingelesen.',
    'Die empfangene Datei bleibt unverändert gespeichert. Dubletten erkennt das Programm an der Prüfsumme.',
    'Das Programm prüft Format, Geschäftsregeln und Pflichtangaben und speichert den Prüfbericht. Ob die Leistung erbracht wurde und der Betrag stimmt, prüft das Unternehmen und setzt den Status auf „Geprüft“ oder „Abgelehnt“.')
  if (a.paper !== 'none' || on('expenses')) add('Papierbelege',
    a.paper === 'none' && 'Belege auf Papier kommen im Unternehmen nicht vor.',
    a.paper !== 'none' && `Papierbelege werden ${often} fotografiert oder gescannt und dem passenden Eintrag im Programm beigefügt. Fotos verkleinert das Programm vor dem Speichern auf höchstens 2.400 Bildpunkte je Seite. PDF-Dateien speichert es unverändert.${srv ? ' Ein Foto vom Handy bleibt ohne Verbindung auf dem Gerät und geht an den Server, sobald sie wieder steht.' : ''}`,
    a.paper !== 'none' && 'Nach dem Speichern wird geprüft, ob das Bild vollständig und lesbar ist und die Farben zeigt, auf die es ankommt. Sonst wird es neu aufgenommen.',
    a.paper === 'keep' && 'Das Papier wird danach nach Datum abgelegt und aufbewahrt.',
    a.paper === 'scan' && 'Nach dieser Prüfung wird das Papier vernichtet, frühestens wenn die nächste Sicherung geschrieben ist. Ausgenommen sind Unterlagen, die im Original vorliegen müssen, zum Beispiel Zollbelege, Urkunden, Eröffnungsbilanzen und Jahresabschlüsse.')
  if (on('expenses')) add('Ausgaben',
    `Ausgaben werden ${often} erfasst. Betrag, Datum und Steuer liest das Programm aus PDF und E-Rechnung vor. Die Werte werden mit dem Beleg verglichen und einer Kategorie zugeordnet.`,
    'Einträge lassen sich ändern und entfernen, solange der Monat nicht abgeschlossen ist. Das Protokoll hält alte und neue Werte fest. Entfernte Einträge und ersetzte Dateien bleiben in der Datenbank.',
    'Die Übersicht der Einnahmen und Ausgaben ordnet Zahlungen nach den Zeilen der Anlage EÜR. Sie ersetzt keine Steuererklärung.')
  add('Zahlungen und Mahnungen',
    used.length > 0 && `Das Unternehmen führt diese Konten im Programm: ${list(used.map((x) => `${x.label}${x.main && used.length > 1 ? ' (Standardkonto)' : ''}`))}.${f.accounts.some((x) => x.off) ? ' Stillgelegte Konten bleiben in alten Belegen lesbar.' : ''}`,
    on('bank') ? 'Kontoauszüge werden als Datei aus dem Online-Banking eingelesen. Das Programm speichert jeden Umsatz und die Prüfsumme der Datei. Eingelesene Umsätze sind nicht änderbar, bereits vorhandene erkennt und übergeht es. Die Auszüge der Bank selbst bewahrt das Unternehmen auf.' : 'Zahlungseingänge werden von Hand beim Beleg erfasst.',
    !!f.fetch?.length && `Umsätze von ${list(f.fetch.map((x) => x.bank))} holt das Programm über die verschlüsselte Schnittstelle der Bank (FinTS)${f.fetch.every((x) => x.daily) ? ' täglich selbst' : f.fetch.some((x) => x.daily) ? `, bei ${list(f.fetch.filter((x) => x.daily).map((x) => x.bank))} täglich von selbst, sonst auf Knopfdruck` : ' auf Knopfdruck'}. Es liest nur und löst keine Zahlungen aus. Abgerufene Umsätze durchlaufen dieselbe Prüfung wie eingelesene Dateien. Der Abruf ersetzt den Kontoauszug der Bank nicht.`,
    on('bank') && 'Zu jedem Umsatz schlägt das Programm eine Rechnung, einen Beleg oder eine Kategorie vor. Zugeordnet wird erst, wenn jemand den Vorschlag bestätigt.',
    'Eine erfasste Zahlung lässt sich nicht löschen, nur stornieren. Beides steht im Protokoll. Mahnungen werden als PDF gespeichert.')
  if (f.vat) add('Umsatzsteuer-Voranmeldung',
    `Das Programm rechnet die Kennzahlen nach ${f.vat.basis === 'ist' ? 'vereinnahmten' : 'vereinbarten'} Entgelten aus den festgeschriebenen Rechnungen und den Ausgaben. Der Zeitraum ist ${f.vat.period === 'month' ? 'der Monat' : 'das Vierteljahr'}${f.vat.extended ? ', mit Dauerfristverlängerung' : ''}. Vor der Abgabe werden die Zahlen mit den Belegen verglichen, die das Programm zu jeder Kennzahl zeigt.`,
    f.elster ? 'Das Programm prüft die Voranmeldung mit ERiC, der Software der Steuerverwaltung, und sendet sie nach Freigabe mit Zertifikat und PIN direkt an ELSTER. Nachricht, Antwort, Transferticket und Übertragungsprotokoll bleiben unveränderbar gespeichert, der Zeitraum gilt danach als abgegeben. Die PIN speichert das Programm nicht. Bleibt nach einem Abbruch unklar, ob eine Meldung ankam, sendet es nicht von selbst noch einmal, sondern verlangt eine Klärung mit dem Finanzamt.'
      : 'Das Programm erzeugt eine Datei für Mein ELSTER. Dort wird sie geprüft und gesendet. Das Übertragungsprotokoll wird aufbewahrt und der Zeitraum im Programm als abgegeben markiert.',
    'Ändert sich später ein Beleg aus einem abgegebenen Zeitraum, weist das Programm darauf hin. Dann wird eine berichtigte Voranmeldung abgegeben.')
  if (cash) add('Kassenbuch',
    'Das Unternehmen nimmt nur gelegentlich Bargeld an und führt eine offene Ladenkasse. Für jede Einnahme gibt es eine Quittung von Hand mit fortlaufender Nummer. Sie ist die ursprüngliche Aufzeichnung und wird aufbewahrt.',
    'Einnahmen und Ausgaben in bar werden am selben Tag in das Kassenbuch des Programms übertragen, mit der Nummer der Quittung. Das Programm druckt selbst keine Quittung.',
    'Der Bestand kann nicht unter null fallen. Einträge lassen sich nicht ändern oder löschen, sondern nur mit einer Gegenbuchung aufheben, die auf den ersten Eintrag verweist.',
    'Das Bargeld wird regelmäßig gezählt und das Ergebnis eingetragen. Eine Abweichung bucht das Programm als eigenen Eintrag.')
  if (on('quick_sale') || on('stock')) add([on('quick_sale') && 'Schnellverkauf', on('stock') && 'Lager'].filter(Boolean).join(' und '),
    on('quick_sale') && `Jeder Verkauf wird sofort als Rechnung mit fortlaufender Nummer festgeschrieben. Bis ${LEGAL.smallInvoiceLimit} Euro genügt eine Kleinbetragsrechnung (§ 33 UStDV), darüber verlangt das Programm einen Kunden mit Anschrift.`,
    on('quick_sale') && !f.till && `Bargeld nimmt das Unternehmen im Schnellverkauf nicht an.${cash ? ' Ausnahmen laufen über das Kassenbuch.' : ''} Karte und GiroCode werden erst bestätigt, wenn die Zahlung auf dem Gerät oder dem Konto zu sehen ist.`,
    on('quick_sale') && 'Eine Rückgabe erzeugt eine Erstattung mit Bezug auf den Verkauf. Kein Artikel lässt sich öfter zurücknehmen, als er verkauft wurde.',
    on('stock') && 'Verkäufe, Rechnungen und Lieferscheine buchen den Bestand ab, jeden Artikel nur einmal. Lagerbuchungen lassen sich nicht ändern oder löschen, nur durch eine Gegenbuchung aufheben.',
    on('stock') && 'Den Warenwert rechnet das Programm zum gleitenden Durchschnitt der Einkaufspreise. Zählliste und Inventarliste gibt es als PDF aus. Über Abschläge für nicht mehr verkäufliche Ware entscheidet das Unternehmen.')
  if (on('time') || on('measure')) add([on('time') && 'Zeiten', on('measure') && 'Aufmaß'].filter(Boolean).join(' und '),
    on('time') && 'Zeiten für Kunden werden mit Datum, Dauer und Tätigkeit erfasst. Sie dienen der Abrechnung und sind kein Nachweis der Arbeitszeit von Beschäftigten.',
    on('time') && 'Offene Zeiten lassen sich ändern und löschen, das Protokoll hält beides fest. Mit der Rechnung sind sie gesperrt. Jede Zeit lässt sich nur einmal berechnen, nach einem Storno ist sie wieder offen.',
    on('measure') && 'Aufmaße rechnet das Programm aus den eingegebenen Maßen und druckt jeden Rechenweg auf das Aufmaßblatt.',
    'Nachweise zur Rechnung werden beim Festschreiben als PDF gespeichert und sind danach unveränderbar.')
  if (f.till) add('Kasse mit Bargeld',
    `Die Kasse mit der Seriennummer ${f.till.register} ist mit einer technischen Sicherheitseinrichtung (TSE) verbunden: ${f.till.provider === 'epson' ? `Epson${f.till.form === 'usb' ? ', USB' : f.till.form === 'sd' ? ', im Bondrucker' : ''}` : 'Cloud-TSE von fiskaly'}, Seriennummer ${f.till.serial}${f.till.certId ? `, Zertifizierungs-ID ${f.till.certId}` : ''}${f.till.until ? `, Zertifikat gültig bis ${fmtDate(f.till.until)}` : ''}.${f.till.test ? ' Es ist ein Testzugang. Seine Belege tragen den Aufdruck „Testbeleg“ und gehören nicht in die Buchführung.' : ''}`,
    'Inbetriebnahme und Außerbetriebnahme meldet das Unternehmen innerhalb eines Monats über Mein ELSTER (§ 146a Abs. 4 AO).',
    'Mit dem ersten Artikel im Warenkorb beginnt der Vorgang bei der TSE, mit der Zahlung endet er. Auch abgebrochene Vorgänge werden aufgezeichnet. Jeder Vorgang bekommt einen fortlaufenden Kassenbeleg.',
    'Jeder Kunde bekommt einen Beleg, auf Papier oder mit Zustimmung elektronisch (§ 146a Abs. 2 AO).',
    'Kassenbelege lassen sich nicht ändern oder löschen. Zurückgenommen wird mit einem Gegenbeleg, der auf den ersten verweist.',
    'Das Bargeld wird gezählt und der Tag abgeschlossen. Eine Differenz bucht das Programm als eigenen Beleg. Einen vergessenen Tag schließt es vor dem nächsten Vorgang ab, dann ohne Zählung.',
    'Fällt die TSE aus, wird weiter kassiert. Das Programm hält Beginn, Ende und Grund fest, und die Belege tragen einen Hinweis. Die Ursache wird unverzüglich behoben.',
    f.till.card && `Das Kartengerät ${f.till.card} ist mit dem Programm verbunden. Der Beleg entsteht erst, wenn das Gerät die Zahlung bestätigt. Bleibt der Ausgang nach einem Verbindungsabbruch offen, wird das Gerät geprüft und das Ergebnis im Programm eingetragen.`,
    f.till.drawer && 'Die Kassenlade öffnet sich bei Bargeldvorgängen. Jedes Öffnen von Hand steht im Protokoll.')
  if (f.shops.length) add('Onlineshops',
    `Das Unternehmen verkauft über ${list(f.shops.map((s) => (s.name && s.name !== SHOP_NAMES[s.shop] ? `${s.name} (${SHOP_NAMES[s.shop]})` : SHOP_NAMES[s.shop])))}. Das Programm holt neue und geänderte Bestellungen ab. Die Rechnungen schreibt allein dieses Programm.${f.shops.some((s) => FILE_SHOPS.includes(s.shop)) ? ' Dafür liegt eine Datei aus dem Programm auf dem Webspace des Shops. Sie liest Bestellungen und ändert nichts.' : ''}`,
    ...f.shops.map((s) => `${SHOP_NAMES[s.shop]}: Rechnungen ${s.auto ? 'schreibt das Programm von selbst, sobald eine Bestellung verschickt und nichts zu klären ist' : 'werden einzeln oder gesammelt von Hand festgeschrieben'}. ${s.send ? 'Sie gehen danach gleich an den Kunden.' : 'Der Versand an den Kunden geschieht von Hand.'}`),
    'Jede Bestellung führt zu höchstens einer Rechnung, die Bestellnummer steht darauf. Bestellungen mit offenen Fragen, zum Beispiel abweichender Steuer oder fehlender Anschrift, legt das Programm mit dem Grund vor und schreibt sie nie von selbst.',
    'Zu Erstattungen entsteht eine Rechnungskorrektur mit Bezug auf die Rechnung.',
    f.oss && 'Verkäufe an Privatkunden in anderen EU-Ländern meldet das Unternehmen im One-Stop-Shop-Verfahren. Die Zahlen je Land und Steuersatz liefert das Programm. Diese Aufzeichnungen werden zehn Jahre aufbewahrt (§ 22 Abs. 1 UStG).',
    'Kundendaten von Bestellungen ohne Rechnung entfernt das Programm nach 30 Tagen.')
  add('Übergabe an Buchführung und Steuerberatung',
    f.datev ? `Das Programm erzeugt einen Buchungsstapel für DATEV mit dem Kontenrahmen ${f.datev}. Er enthält die Ausgangsrechnungen${f.till || cash ? ' und das Kassenbuch als eigenen Stapel' : ''}. Eingangsrechnungen und Ausgaben gehen als Liste mit Belegen im Archiv hinaus.` : 'Belege und Listen gehen als Archiv (ZIP) hinaus. Es enthält die Originaldateien und beschreibt alle Listen in einer index.xml.',
    'Jede Ausgabe steht mit Zeitraum und Anzahl der Belege im Protokoll.')
  add('Monatsabschluss und spätere Korrekturen',
    'Vergangene Monate werden abgeschlossen, spätestens bis zum Ende des Folgemonats. Vor dem Abschluss zeigt das Programm offene Entwürfe, nicht zugeordnete Umsätze und Ausgaben ohne Beleg.',
    'In einem abgeschlossenen Monat lassen sich Ausgaben, Zahlungen und Zuordnungen nicht mehr ändern oder entfernen. Eine Korrektur besteht aus einer Gegenbuchung und einem neuen Eintrag. Beide verweisen aufeinander.',
    'Später eingegangene Belege werden mit ihrem richtigen Datum erfasst und als nacherfasst gekennzeichnet. Ein Abschluss lässt sich nicht zurücknehmen.')
  add('Unveränderbarkeit und Kontrollen',
    'Regeln in der Datenbank sperren das Ändern und Löschen von festgeschriebenen Belegen, Dateien, Mahnungen, empfangenen Rechnungen, Kontoumsätzen und Abschlüssen.',
    srv && f.place.split && 'Im Alltag arbeitet das Programm mit einem Datenbankbenutzer, der diese Sperren nicht aufheben kann. Der Eigentümer der Datenbank kommt nur beim Einrichten, Aktualisieren und Wiederherstellen zum Einsatz.',
    `Ein Protokoll hält alle Vorgänge mit Zeitpunkt${f.people ? ' und Person' : ''} fest. Jede Zeile enthält die Prüfsumme der vorherigen, eine nachträgliche Änderung fällt dadurch auf. Bei Stammdaten und Einstellungen wird der Stand vor und nach jeder Änderung gespeichert.`,
    'Einmal in der Woche rechnet das Programm die Kette und die Prüfsummen aller Dateien nach und zeigt das Ergebnis unter „DATEV und Archiv“. Die Prüfung lässt sich dort jederzeit von Hand starten.',
    'Das Programm meldet, wenn eine ältere Datenbank eingespielt wurde oder die Uhr des ' + `${box}s zurückgestellt ist.`,
    `Grenze: Wer ${srv === 'PostgreSQL' ? 'den Server oder die Datenbank verwaltet, kann die ganze Datenbank' : `Zugriff auf den ${box} hat, kann die ganze Datei`} löschen oder gegen eine andere tauschen. Dagegen schützen die Sicherungen und die Regeln zum Zugang.`)
  add('Sicherung',
    f.backup.dir ? `An jedem Tag, an dem das Programm läuft, schreibt es eine Sicherung in den Ordner ${f.backup.dir} und prüft sie. Die letzten 14 Stände bleiben erhalten.` : 'Ein Ordner für die tägliche Sicherung ist nicht eingerichtet. Sicherungen werden von Hand erstellt.',
    f.backup.cloud && `Eine weitere tägliche Sicherung geht an ${f.backup.cloud}. Sie wird vorher auf dem ${box} mit AES-256 verschlüsselt. Es bleiben die Stände der letzten 14 Tage und je ein Stand für die letzten zwölf Monate. Die Rettungsdatei mit dem Schlüssel wird getrennt vom ${box} verwahrt.`,
    a.copy ? `Eine Kopie an einem anderen Ort: ${a.copy}.` : !f.backup.cloud && 'Eine Kopie an einem anderen Ort gibt es derzeit nicht.',
    'Vor jeder Wiederherstellung legt das Programm den bisherigen Stand beiseite. Der Vorgang steht im Protokoll.')
  add('Aufbewahrung',
    `Rechnungen und andere Buchungsbelege werden ${LEGAL.retentionYears} Jahre aufbewahrt (§ 14b UStG, § 147 Abs. 3 AO).`,
    `Bücher, Aufzeichnungen, Protokoll und diese Dokumentation werden ${LEGAL.bookYears} Jahre aufbewahrt, Angebote, Auftragsbestätigungen und anderer Schriftwechsel ${LEGAL.letterYears} Jahre.`,
    'Die Frist beginnt mit dem Ende des Kalenderjahres. Sie läuft nicht ab, solange die Unterlagen für offene Steuern noch wichtig sind. Das Programm löscht nichts davon von selbst.')
  add('Zugriff der Finanzverwaltung',
    'Für eine Prüfung stellt das Unternehmen das Archiv bereit. Es enthält die Originaldateien, alle Listen als CSV mit einer index.xml nach dem Beschreibungsstandard für die Datenträgerüberlassung, das Protokoll und diese Dokumentation.',
    f.till && 'Für die Kasse gibt es zusätzlich den Export nach DSFinV-K mit den Daten der TSE.',
    srv ? 'Auf Wunsch kann die Prüfung die Daten im Unternehmen einsehen. Dafür gibt es ein eigenes Konto, das nur die gewählten Jahre liest, nichts ändert und an einem festen Tag endet.' : 'Auf Wunsch kann die Prüfung die Daten auch am Rechner des Unternehmens einsehen.')
  add('Programmversionen',
    srv ? 'Neue Versionen spielt ein, wer den Server betreut. Das Programm aktualisiert sich dort nicht von selbst.' : 'Neue Versionen lädt das Programm von seiner Projektseite bei GitHub, prüft ihre Prüfsumme und installiert sie beim Beenden, sofern das nicht abgeschaltet ist.',
    'Das Protokoll hält fest, ab wann welche Version im Einsatz war. Stellt eine Version die Datenbank um, legt das Programm vorher eine Kopie an und löscht sie nach 30 Tagen.')
  if (a.more) add('Ergänzungen', ...a.more.split('\n').map((x) => x.trim()))
  return out
}

interface Row { id: number; at: string; facts: string; answers: string; sha256: string }
const rows = (app: App) => app.db.all<Row>('SELECT id, at, facts, answers, sha256 FROM procedures ORDER BY id').map((r) => ({ id: r.id, at: r.at, sha256: r.sha256, ...(JSON.parse(r.facts) as Stored), answers: JSON.parse(r.answers) as ProcedureAnswers }))
const first = (app: App): ProcedureAnswers => { const c = app.company(); return { responsible: c.contactName || c.managers?.replace(/^[^:]*:\s*/, '') || c.name, advisor: '', access: '', guard: [], copy: '', rhythm: 'week', paper: 'keep', more: '' } }
export function procedureState(app: App): ProcedureState {
  const all = rows(app), last = all.at(-1)
  return { versions: all.map(({ id, at, answers }) => ({ id, at, by: answers.responsible })).reverse(), answers: last?.answers ?? first(app), changed: last ? factsDiffer(last.facts, procedureFacts(app)) : [], cloud: !!app.setting('cloud'), server: !!app.opt.server }
}
function read(x: ProcedureAnswers): ProcedureAnswers {
  const responsible = clean(x.responsible)
  if (!responsible) throw new AppError('required', 'responsible')
  return {
    responsible, advisor: clean(x.advisor), access: clean(x.access), copy: clean(x.copy).replace(/\.+$/, ''), more: clean(x.more, 4000),
    guard: (['password', 'disk'] as const).filter((g) => x.guard?.includes(g)), rhythm: x.rhythm === 'day' ? 'day' : 'week', paper: x.paper === 'scan' || x.paper === 'none' ? x.paper : 'keep',
  }
}
async function build(app: App, x: ProcedureAnswers): Promise<{ doc: ProcedureDoc; stored: Stored; bytes: Uint8Array }> {
  const answers = read(x), old = rows(app), facts = procedureFacts(app), stored: Stored = { facts, version: VERSION, system: systemName() }, id = (old.at(-1)?.id ?? 0) + 1, at = new Date().toISOString()
  const versions = [...old, { id, at, facts, answers }].map((v, i, l): ProcedureVersion => ({ id: v.id, at: v.at, by: v.answers.responsible, changed: i ? factsDiffer(l[i - 1].facts, v.facts) : null }))
  const doc: ProcedureDoc = { id, at, facts, answers, version: VERSION, sections: procedureText(facts, answers, VERSION, stored.system), versions }
  return { doc, stored, bytes: await procedurePdf(doc, app.opt.fontsDir) }
}
export const procedurePreview = async (app: App, x: ProcedureAnswers): Promise<Uint8Array> => (await build(app, x)).bytes
/** Legt eine neue Fassung an. Frühere bleiben unverändert. */
export const procedureSave = (app: App, x: ProcedureAnswers): Promise<number> => app.lock(async () => {
  const { doc, stored, bytes } = await build(app, x)
  app.db.tx(() => {
    app.db.run('INSERT INTO procedures (id, at, facts, answers, sha256, bytes) VALUES (?,?,?,?,?,?)', doc.id, doc.at, JSON.stringify(stored), JSON.stringify(doc.answers), sha256(bytes), bytes)
    app.db.audit('create', 'procedure', doc.id, { changed: doc.versions.at(-1)!.changed, hash: app.db.procedureHash(doc.id) })
  })
  return doc.id
})
export const procedureName = (id: number): string => `Verfahrensdokumentation_Fassung_${id}.pdf`
export function procedureFile(app: App, id: number): { name: string; bytes: Uint8Array } {
  const r = app.db.get<{ bytes: Uint8Array } & Record<string, never>>('SELECT bytes FROM procedures WHERE id = ?', id)
  if (!r) throw new AppError('not_found')
  return { name: procedureName(id), bytes: r.bytes }
}
