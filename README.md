# Neu-Rechnung: Top #1 Rechnungsprogramm für E-Rechnungen, kostenlos, Open Source und ohne Cloud

**Deutsch** | [Türkçe](README.tr.md) | [English](README.en.md)

![Neu-Rechnung: XRechnung und ZUGFeRD schreiben, prüfen, senden und empfangen, ohne Abo und ohne Cloud](docs/images/de-hero.png)

[![Tests](https://github.com/ubden/neu-rechnung/actions/workflows/test.yml/badge.svg)](https://github.com/ubden/neu-rechnung/actions/workflows/test.yml) [![Version](https://img.shields.io/github/v/release/ubden/neu-rechnung?label=Version)](https://github.com/ubden/neu-rechnung/releases/latest) [![Lizenz](https://img.shields.io/badge/Lizenz-Apache--2.0-0b6e4f)](LICENSE) ![Windows, macOS, Linux](https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-0b6e4f)

**XRechnung und ZUGFeRD schreiben, prüfen, senden und empfangen.** Dazu Angebote, Mahnungen, Bankabgleich, EÜR und DATEV-Export, auf Wunsch auch Kasse, Lager und Onlineshops. Das Programm läuft auf Ihrem eigenen Rechner: ohne Konto, ohne Abo, ohne Mengengrenze. Gemacht für Selbstständige, Kleinunternehmer, Handwerk und Handel in Deutschland.

### [Neu-Rechnung kostenlos herunterladen](https://github.com/ubden/neu-rechnung/releases/latest)

Für Windows, macOS und Linux. Mehr Bilder und der Ablauf in drei Schritten stehen auf der [Produktseite](https://www.ubden.com/services/software-development/products/neu-rechnung?lang=de).

### [Demo im Browser ausprobieren](https://ubden.github.io/neu-rechnung/?lang=de)

Ohne Installation und ohne Anmeldung, mit einer erfundenen Firma. Was Sie eingeben, bleibt im Browser und ist weg, sobald Sie den Tab schließen.

[Vorteile](#was-neu-rechnung-anders-macht) · [Vergleich](#vergleich-mit-anderen-rechnungsprogrammen) · [Funktionen](#funktionen) · [Installieren](#installieren) · [Server](#für-mehrere-personen-und-fürs-handy) · [Fragen](#häufige-fragen) · [Grenzen](#grenzen)

> **E-Rechnungspflicht:** Empfangen müssen Unternehmen E-Rechnungen seit dem 1. Januar 2025. Für das Ausstellen an andere Unternehmen im Inland endet die Übergangsfrist am 31. Dezember 2026, bei höchstens 800.000 € Umsatz im Vorjahr am 31. Dezember 2027 ([§ 27 Abs. 38 UStG](https://www.gesetze-im-internet.de/ustg_1980/__27.html)). Kleinunternehmer dürfen weiterhin sonstige Rechnungen ausstellen, empfangen müssen auch sie.

## Was Neu-Rechnung anders macht

- **Fehlerhafte E-Rechnungen gehen nicht raus.** Jede E-Rechnung läuft vor dem Festschreiben durch die amtlichen Prüfregeln der KoSIT. Besteht sie nicht, sagt das Programm, was fehlt. 108 von 108 Beispielrechnungen bestehen auch den [amtlichen Validator](#wie-geprüft-wird).
- **Ihre Zahlen bleiben bei Ihnen.** Rechnungen, Kunden und Belege liegen in einem Ordner auf Ihrem Rechner. Kein Konto, keine Telemetrie. Eine Sicherung in der Cloud gibt es nur, wenn Sie sie einschalten, und dann mit Ihrem eigenen Schlüssel.
- **Kostenlos ohne Haken.** Alle Funktionen, beliebig viele Rechnungen, Kunden und Firmen. Der Quelltext steht unter Apache-2.0. Kosten entstehen höchstens bei Dritten, etwa für die TSE einer Kasse.
- **So wenig tippen wie möglich.** Lieferant, Betrag und Datum liest das Programm aus PDF und E-Rechnung. Zu Bankumsätzen schlägt es die Rechnung vor. Wiederkehrendes merkt es sich.
- **Ein Programm statt vieler.** Angebot, Rechnung, Mahnung, Ausgaben, Bank, EÜR, Lager, Etiketten, Zeiten, Aufmaß, Kasse und Onlineshop. Was Sie nicht brauchen, schalten Sie aus, und es verschwindet aus dem Menü.
- **Doppelklick, fertig.** Kein Java, kein LibreOffice, kein Docker, keine Datenbank, keine Administratorrechte. Updates kommen von selbst.
- **Zu mehreren, wenn Sie wollen.** Als eigener [Server](docs/server.md) (Beta) läuft Neu-Rechnung im Browser und auf dem Handy, mit Benutzern und Rollen. Auch dann liegen die Daten bei Ihnen.

![Rechnung schreiben, rechts entsteht das PDF](docs/images/de-editor.png)

## Vergleich mit anderen Rechnungsprogrammen

Stand 29.12.2026, nach den Angaben der Anbieter auf ihren eigenen Seiten.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/de-vergleich-dunkel.png">
  <img alt="Vergleich von Neu-Rechnung, Fakturama, Rechly Desktop, Lexware Office und sevdesk nach Preis, Quelloffenheit, Datenort, E-Rechnung, Mahnungen, Onlineshops, Kasse, Bank, Umsatzsteuer und Handy. Alle Angaben stehen als Text in der Tabelle darunter." src="docs/images/de-vergleich.png">
</picture>

<details>
<summary>Vergleich als Tabelle mit allen Einzelheiten</summary>

| | Neu-Rechnung | Fakturama | Rechly Desktop | Lexware Office | sevdesk |
|---|---|---|---|---|---|
| Preis | **0 €** | 0 € | 0 € | ab 7,90 € im Monat, mit E-Rechnungen ab 12,90 € | 3 Rechnungen im Monat kostenlos, sonst 11,90 € im Monat, bei 24 Monaten Laufzeit ab 8,90 € |
| Quelloffen | **ja, Apache-2.0** | ja | ja, AGPL-3.0 | nein | nein |
| Wo die Daten liegen | **auf Ihrem Rechner oder Ihrem Server** | auf Ihrem Rechner | auf Ihrem Rechner | beim Anbieter (Cloud) | beim Anbieter (Cloud) |
| Läuft auf | Windows, macOS, Linux, mit eigenem Server im Browser | Windows, macOS, Linux | Windows, macOS | Browser, Android, iOS | Browser, mobile Apps |
| Braucht zusätzlich | **nichts** | LibreOffice oder OpenOffice | nichts | nichts | nichts |
| XRechnung und ZUGFeRD | ja | ja | ja | ja | ja |
| Mahnungen | ja, drei Stufen | ja | Übersicht überfälliger Rechnungen, Mahnstufen in der Web-Version | ja | ja, mit Stufen, ab Tarif Buchhaltung |
| Onlineshops | Shopify, Amazon, Gambio, xt:Commerce, modified, osCommerce ¹ | xt:Commerce, modified, Gambio, osCommerce, WooCommerce in der Testphase | – | über Erweiterungen | über Integrationen von Partnern |
| Kasse mit TSE | **Epson, fiskaly** ¹ | – | – | – | – |
| Bankumsätze | Kontoauszug als Datei, beliebig viele Konten. Direkter Abruf (FinTS) mit eigener Registrierung ¹ | – | – | Online-Banking | Online-Banking, ab Tarif Buchhaltung |
| Kassenbuch | ja | – | – | ja, ab Tarif L | [ja](https://hilfe.sevdesk.de/de/articles/9360787-kassenbuch), ab Tarif Buchhaltung |
| Umsatzsteuer-Voranmeldung | Zahlen und Datei zum Hochladen in Mein ELSTER. Direktes Senden mit eigenem Entwicklerzugang ¹ | über Partner-Software | – | ja, ab Tarif L | ja, ab Tarif Buchhaltung |
| App fürs Handy | mit eigenem Server, aus dem Browser installiert ¹ | – | Web-Version | ja | ja |

</details>

– : auf den genannten Seiten nicht angegeben. ¹ Noch nicht mit echten Geräten, Shops oder einer echten Übertragung geprüft, siehe [Grenzen](#grenzen). Preise ohne Umsatzsteuer und ohne zeitlich begrenzte Rabatte.

Quellen: Fakturama ([Funktionen](https://www.fakturama.info/), [Download](https://www.fakturama.info/download/), [Version 2.2.0](https://www.fakturama.info/version-2-2-0/)), [Rechly Desktop](https://rechly.de/desktop), [Lexware Office](https://www.lexware.de/preise/), sevdesk ([Preise](https://sevdesk.de/preise/), [Integrationen](https://sevdesk.de/integrationen/)). Etwas stimmt nicht mehr? Bitte als [Issue](../../issues) melden, wir berichtigen es.

**Wann ein anderes Programm besser passt:** Sie wollen die Umsatzsteuer-Voranmeldung ohne Mein ELSTER und ohne eigenen Entwicklerzugang abgeben, Ihr Bankkonto ohne eigene Registrierung online verbinden oder vom Handy aus arbeiten, ohne einen eigenen Server aufzustellen. Dafür sind Cloud-Dienste wie Lexware Office und sevdesk gemacht.

## Ein Blick ins Programm

| | |
|---|---|
| ![Übersicht mit offenen Posten und Umsatz](docs/images/de-home.png)<br>**Übersicht:** offene Posten, Überfälliges, Umsatz | ![Empfangene E-Rechnung mit gefundenem Inhaltsfehler](docs/images/de-pruefung.png)<br>**Eingang:** E-Rechnung lesbar, Fehler erklärt |
| ![Bankkonten, PayPal und Kassenbuch mit Saldo und offenen Umsätzen](docs/images/de-konten.png)<br>**Bank und Kasse:** alle Konten mit Saldo | ![Umsatzsteuer-Voranmeldung mit Betrag, Frist und Datei für ELSTER](docs/images/de-ustva.png)<br>**Umsatzsteuer:** Betrag, Frist, Datei für ELSTER |
| ![Einnahmen und Ausgaben je Monat und nach Zeilen der Anlage EÜR](docs/images/de-gewinn.png)<br>**EÜR:** nach den Zeilen der Anlage | ![Aufmaß mit Räumen, Positionen und dem Blatt für den Kunden](docs/images/de-aufmass.png)<br>**Aufmaß:** Räume messen, abrechnen |
| ![Schnellverkauf mit Warenkorb und Zahlung per Karte oder GiroCode](docs/images/de-verkauf.png)<br>**Schnellverkauf:** scannen, kassieren | ![Bestellungen aus den Onlineshops, fertig für die Rechnung](docs/images/de-shops.png)<br>**Onlineshops:** ein Klick, alle Rechnungen |
| ![Kasse mit Bestand, Belegen und Tagesabschluss](docs/images/de-kasse.png)<br>**Kasse:** Bestand, Belege, Tagesabschluss | ![Kartengerät, Kassenlade, TSE und Drucker an einer Stelle](docs/images/de-geraete.png)<br>**Geräte:** einmal verbinden, fertig |
| ![Bankseite mit abgeholten Umsätzen und Vorschlägen zur Zuordnung](docs/images/de-kontoabruf.png)<br>**Kontoabruf (Beta):** Umsätze direkt von der Bank | ![Umsatzsteuer-Voranmeldung mit dem Knopf zum direkten Senden an ELSTER](docs/images/de-elster.png)<br>**ELSTER (Beta):** Voranmeldung direkt senden |
| ![Archiv, Protokollprüfung, Verfahrensdokumentation und Monatsabschluss auf einer Seite](docs/images/de-ordnung.png)<br>**Betriebsprüfung:** alles Nötige auf einer Seite | ![Benutzer mit ihren Rollen, vom Inhaber bis zur Betriebsprüfung](docs/images/de-benutzer.png)<br>**Benutzer:** jede Person mit ihrer Rolle |

Alle Firmen und Personen auf den Bildern sind erfunden.

## Funktionen

### Rechnungen und E-Rechnungen

- **E-Rechnungen schreiben** als ZUGFeRD (PDF mit eingebetteten Daten) oder XRechnung (CII und UBL). Vor dem Festschreiben läuft jede E-Rechnung durch die amtlichen Prüfregeln. Eine fehlerhafte lässt sich nicht festschreiben.
- **E-Rechnungen prüfen**: XML oder PDF ins Fenster ziehen. Der Bericht unterscheidet Formatfehler, Verstöße gegen Geschäftsregeln und Inhaltsfehler, auf Deutsch, Englisch oder Türkisch.
- **Rechnungen empfangen**: aus Dateien, aus gespeicherten E-Mails oder direkt aus dem Postfach (IMAP). Das Postfach wird nur gelesen.
- **Per E-Mail senden** über den eigenen Mailserver (SMTP).
- **Vorlagen**: fünf fertige Layouts mit Logo, Bankverbindung und GiroCode. Eigene Vorlagen entstehen im Editor mit Live-Vorschau.
- **Vom Angebot zur Rechnung**: Angebot mit Wahlpositionen, Auftragsbestätigung, Lieferscheine auch für Teilmengen, Sammelrechnung. Das Programm rechnet mit, was noch zu liefern und zu berechnen ist.
- **Offene Posten, Mahnungen, wiederkehrende Rechnungen.**
- **Interne Notizen und Anhänge** zu jedem Beleg, Kopie und Blindkopie beim Senden, eigene Dateinamen.

### Geld und Steuern

- **Bankkonten**: Die IBAN aus der Einrichtung ist das Standardkonto und steht auf jeder Rechnung, im GiroCode und in der E-Rechnung. Weitere Konten brauchen nur ihre IBAN. Auf einer einzelnen Rechnung wählen Sie ein anderes, und jede Zahlung zeigt, wo das Geld einging. Auch PayPal und Kreditkarte passen in die Liste.
- **Kontoauszüge**: Auszug aus dem Online-Banking (CAMT, MT940, CSV oder Excel) ins Fenster ziehen. Das Konto erkennt das Programm an der Datei. Das Programm schlägt zu Zahlungen die passende Rechnung vor, auch bei Skonto, Teilzahlung und Sammelüberweisung, und merkt sich, was wiederkehrt.
- **Kontoabruf (FinTS, Beta)**, ausgeschaltet, bis jemand ihn braucht: Umsätze kommen auf Knopfdruck oder täglich direkt von der Bank, Freigabe in der Banking-App, per photoTAN oder chipTAN. Dafür beantragen Sie einmal eine kostenlose Registrierungsnummer bei der Deutschen Kreditwirtschaft, das Programm führt durch die Schritte. Es liest nur, überweisen kann es nicht.
- **Kassenbuch**, ausgeschaltet, bis jemand es braucht: für Betriebe, die ab und zu Bargeld annehmen und eine Quittung von Hand schreiben. Bestand, Zahlungen zu Rechnungen, Ausgaben, Einzahlung bei der Bank, Zählung und ein Monatsblatt als PDF. Einträge lassen sich nur mit einer Gegenbuchung aufheben.
- **Ausgaben**: Beleg als Foto, PDF oder E-Rechnung ablegen. Aus PDF und E-Rechnung liest das Programm Lieferant, Betrag, Datum und Steuer, bei Fotos bleiben meist drei Felder.
- **Einnahmen und Ausgaben (EÜR)**: Übersicht nach den Zeilen der Anlage EÜR, mit Abschreibung, Bewirtung zu 70 % und Kilometerpauschale, als PDF und CSV für die Steuerberatung.
- **Umsatzsteuer-Voranmeldung**: Das Programm rechnet die Kennzahlen aus Rechnungen und Ausgaben, nennt die Frist und erzeugt die Datei zum Hochladen in Mein ELSTER. Zu jeder Zahl zeigt es die Belege dahinter. Abgegeben wird erst dort, von Ihnen.
- **Direkt an ELSTER senden (Beta)**, ausgeschaltet, bis jemand es braucht: Voranmeldung, Berichtigung, Dauerfristverlängerung und Sondervorauszahlung gehen aus dem Programm an das Finanzamt. Die amtliche Prüfung läuft vorher, Transferticket und Protokoll bleiben gespeichert. Dafür brauchen Sie einen eigenen Entwicklerzugang bei ELSTER und die Software ERiC der Steuerverwaltung. Sie liegt dem Programm nicht bei, und der Antrag kann abgelehnt werden. Für die meisten bleibt die Datei der einfachere Weg.
- **DATEV-Export** (Buchungsstapel für SKR03 und SKR04) und ein Archiv aller Belege als ZIP.
- **Ordnung für die Betriebsprüfung**: Monate abschließen, danach gehen Korrekturen nur noch als Gegenbuchung. Die Verfahrensdokumentation füllt das Programm aus Ihren Einstellungen aus und hebt jede Fassung auf. Das Archiv enthält alle Listen mit einer index.xml nach dem Beschreibungsstandard der Finanzverwaltung.

### Handwerk und Dienstleistung

- **Zeiten**: „8-12, 13-16:30“ eintippen oder die Uhr mitlaufen lassen. Kunde, Tätigkeit und Stundensatz stehen vom letzten Mal schon da. Aus offenen Zeiten wird mit wenigen Klicks eine Rechnung mit Stundennachweis, auf Wunsch vorher ein Stundenzettel zum Unterschreiben.
- **Aufmaß**: Räume einmal messen, Wände, Decke, Boden und Umfang rechnet das Programm, freie Rechenwege wie „3,20 x 2,50 - 0,8“ auch. Positionen und Preise kommen aus Angebot oder Auftrag. Abgerechnet wird nach gemessener Menge, auch als Abschlag oder Schlussrechnung, mit dem Aufmaßblatt als Anlage.
- **Arbeitskosten für Privatkunden** (§ 35a EStG) weist die Rechnung von selbst aus, wenn der Anteil bekannt ist.

### Laden und Kasse

- **Schnellverkauf**: Artikel scannen oder antippen, dann mit Karte, GiroCode oder auf Rechnung verkaufen. Beleg auf A4 oder als Bon mit 80 und 58 mm, Rückgabe mit wenigen Klicks.
- **Kartengerät und Kassenlade**: einmal unter Einstellungen, Geräte verbunden. Der Betrag geht von selbst ans Kartengerät, nach der Zahlung liegt der Beleg da, auch bei Rückgabe, Storno und offenen Rechnungen. Reißt die Verbindung ab, fragt das Programm das Gerät, ob bezahlt wurde. Die Lade springt bei Bargeld auf.
- **Kasse mit Bargeld**, ausgeschaltet, bis jemand sie braucht: Schein antippen, das Rückgeld steht da. Jeder Vorgang wird von einer TSE signiert, wahlweise vom USB-Stick oder der microSD-Karte von Epson oder aus der Cloud von fiskaly. Der Bon trägt den QR-Code. Dazu Wechselgeld, Barausgaben, Tagesabschluss, die Angaben für die Meldung beim Finanzamt, der Export nach DSFinV-K 2.4 mit den TSE-Daten und das Kassenbuch für DATEV. Voraussetzungen stehen unter [Grenzen](#grenzen).
- **Lager**: Verkauf und Lieferschein buchen den Bestand ab, die E-Rechnung des Lieferanten bucht ihn auf Wunsch zu. Bestand zählen mit dem Handscanner, Meldung bei knapper Ware, Inventarliste mit Warenwert.
- **Etiketten**: Preisschilder mit Strichcode, Grundpreis und Pfand, für gängige A4-Bogen und Etikettendrucker. Angefangene Bogen druckt das Programm dort weiter, wo noch Platz ist. Eigene Entwürfe entstehen mit der Maus.

### Onlinehandel

- **Onlineshops**, ausgeschaltet, bis jemand sie braucht: Bestellungen aus Shopify, Amazon, Gambio, xt:Commerce, modified und osCommerce kommen von selbst. Ein Klick schreibt alle fertigen Rechnungen, schickt sie per E-Mail an die Kunden oder lädt sie ins Kundenkonto bei Amazon. Aus Erstattungen werden Rechnungskorrekturen. Was unklar ist, legt das Programm mit Begründung vor, statt zu raten. Verkauf in andere EU-Länder mit den Steuersätzen des Bestimmungslandes und den Zahlen für die OSS-Meldung. Für Amazon geht es auch ohne Anmeldung, mit dem Bericht aus Seller Central. Für xt:Commerce, modified und osCommerce erzeugt das Programm eine kleine Datei, die Sie in den Shop hochladen: Sie kann nur lesen und antwortet nur Ihrem Programm.

### Büro und Sicherheit

- **Mehrere Personen** mit dem eigenen Server (Beta): Rollen von Inhaber bis Steuerberatung, eigene Rollen, Freigabe von Entwürfen, Anmeldung in zwei Schritten.
- **Mehrere Firmen** in einem Programm, jede mit eigener Datenbank, eigenen Nummern und eigener Sicherung.
- **Übernahme aus dem alten Programm**: Kunden und Artikel aus CSV oder Excel. Die Spalten erkennt das Programm selbst.
- **Module**: Was ein Betrieb nicht braucht, lässt sich ausschalten und verschwindet aus dem Menü.
- **Sicherung in der Cloud**, wenn gewünscht: verschlüsselt, täglich, mit fertigen Einträgen für Hetzner, IONOS, OVHcloud, AWS und Wasabi oder über einen vorhandenen OneDrive-, Dropbox-, Nextcloud- oder iCloud-Ordner.
- **Drei Sprachen**: Deutsch, Englisch und Türkisch, umschaltbar in den Einstellungen. Die Belege an Ihre Kunden bleiben auf Deutsch.

## Installieren

1. Unter [Releases](https://github.com/ubden/neu-rechnung/releases/latest) die Datei für das eigene System laden: Windows `.exe`, macOS `.dmg`, Linux `.AppImage`.
2. Unter Windows doppelklicken: Das Programm installiert sich ohne Rückfragen und ohne Administratorrechte und startet dann von selbst.
3. Beim ersten Start Firmendaten, Steuernummer und Bankverbindung eintragen. Danach ist die erste Rechnung schreibbar.

Weitere Programme wie Java, Docker oder eine Datenbank sind nicht nötig. Beim Aktualisieren und beim Deinstallieren bleiben die Rechnungen erhalten, unter Windows im Ordner `%APPDATA%\Neu-Rechnung`.

**Updates kommen von selbst.** Das Programm sieht bei GitHub nach, lädt eine neue Version im Hintergrund und installiert sie, wenn Sie es beenden. Wer nicht warten will, klickt links unten auf „Jetzt neu starten“. Abschalten lässt sich das unter Einstellungen → Über. Unter macOS weist das Programm nur auf die neue Version hin, weil Apple für die Installation ein gekauftes Zertifikat verlangt.

> Die Installationsdateien sind noch nicht mit einem gekauften Zertifikat signiert. Windows zeigt deshalb „Der Computer wurde durch Windows geschützt“ (Weitere Informationen → Trotzdem ausführen), macOS verlangt eine Freigabe unter Systemeinstellungen → Datenschutz & Sicherheit. Zu jeder Version liegt eine `SHA256SUMS.txt` bei, mit der sich die Datei vergleichen lässt. Für Windows bewerben wir uns um die kostenlose Signatur der [SignPath Foundation](https://signpath.org/). Wer die Dateien baut und freigibt, steht in der [Code signing policy](CODE_SIGNING_POLICY.md).

## Für mehrere Personen und fürs Handy

Mit Docker wird aus Neu-Rechnung ein Server, den alle im Browser nutzen. [Eine Datei](packaging/docker/compose.yaml), ein Befehl:

```sh
docker compose up -d
```

![Neu-Rechnung auf dem Handy: Übersicht, Beleg fotografieren, Zeiten erfassen](docs/images/de-telefon.png)

- **Rollen:** Inhaber, Buchhaltung, Büro, Mitarbeit, Steuerberatung, Betriebsprüfung oder eigene. Wer nicht festschreiben darf, legt Entwürfe zur Freigabe vor.
- **Handy:** auf dem Startbildschirm ablegen, Belege fotografieren, Zeiten erfassen, auch ohne Verbindung.
- **PostgreSQL** ist dabei und richtet sich selbst ein. Zertifikat, tägliche Sicherung und Prüfung laufen von selbst.
- **Umziehen** geht mit einer Datei, vom Rechner auf den Server und zurück.

**Der Server ist Beta.** Eine unabhängige Sicherheitsprüfung gab es noch nicht. Betreiben Sie ihn im eigenen Netz oder hinter einem VPN, nicht offen im Internet.

Nicht dabei ist die Kasse mit Bargeld, die gibt es nur im installierten Programm. Alles Weitere steht in der [Anleitung für den Server](docs/server.md).

## Häufige Fragen

**Ist Neu-Rechnung wirklich kostenlos?**
Ja. Es gibt keinen Bezahltarif, keine Mengengrenze und keine gesperrten Funktionen. Der Quelltext ist unter Apache-2.0 frei verfügbar.

**Kann ich damit kostenlos XRechnungen und ZUGFeRD-Rechnungen erstellen?**
Ja, beides. XRechnung als CII oder UBL, etwa für Behörden mit Leitweg-ID, und ZUGFeRD als PDF, das auch ohne Programm lesbar ist.

**Kann ich eine E-Rechnung nur öffnen und prüfen?**
Ja. XML oder PDF ins Fenster ziehen, das Programm zeigt den Inhalt lesbar an und erklärt gefundene Fehler.

**Funktioniert das Programm ohne Internet?**
Ja. Schreiben, Prüfen, Drucken und Speichern laufen ohne Verbindung. Internet brauchen nur E-Mail, Updates und die Dienste, die Sie selbst einschalten.

**Ist Neu-Rechnung eine Alternative zu Lexware Office (früher lexoffice) oder sevdesk?**
Für Rechnungen, Angebote, Mahnungen, Ausgaben, die Vorbereitung der EÜR und die Zahlen der Umsatzsteuer-Voranmeldung ja. Überweisungen und Lohnabrechnung gibt es hier nicht.

**Darf ich Bargeld annehmen?**
Ja. Wer es nur ab und zu tut, schreibt eine Quittung von Hand und trägt sie ins Kassenbuch des Programms ein. Wer am Tresen verkauft und den Beleg vom Programm drucken lässt, braucht die Kasse mit TSE. Ab 2028 wird eine elektronische Kasse für viele Betriebe [zur Pflicht](https://www.haufe.de/steuern/gesetzgebung-politik/gesetz-zur-einfuehrung-einer-kassenpflicht_168_691756.html), wenn der Gesamtumsatz über 100.000 Euro im Jahr liegt.

**Eignet es sich für Kleinunternehmer nach § 19 UStG?**
Ja. Ein Haken bei der Einrichtung genügt, dann schreibt das Programm Rechnungen ohne Umsatzsteuer und setzt den vorgeschriebenen Hinweis.

**Ist das Programm GoBD-zertifiziert?**
Nein. Festgeschriebene Belege sind gegen Änderungen gesperrt, und ein Protokoll macht Eingriffe erkennbar. Monate lassen sich abschließen, und die Verfahrensdokumentation füllt das Programm für Sie aus. Ob Ihr Ablauf die GoBD erfüllt, hängt auch von Ihnen ab. Ein amtliches Siegel dafür gibt es nicht.

**Können mehrere Personen gleichzeitig damit arbeiten?**
Ja, mit dem [eigenen Server](docs/server.md). Jede Person hat ein Konto und eine Rolle, und alle sehen Änderungen sofort. Das installierte Programm ist für eine Person an einem Rechner gedacht.

**Komme ich mit meinen Daten wieder heraus?**
Ja. Alle Belege gibt es als ZIP-Archiv, Buchungen für DATEV, Auswertungen als CSV. Die Datenbank ist eine gewöhnliche SQLite-Datei, auf dem Server auf Wunsch PostgreSQL.

## Belegarten

| Beleg | Code (BT-3) |
|---|---|
| Rechnung, Kleinbetrags-, Sammel- und Dauerrechnung | 380 |
| Abschlags-, Anzahlungs- und Teilrechnung | 326, Bau 875 |
| Teilschlussrechnung (Bau) | 876 |
| Schlussrechnung mit Abzug der Abschläge | 380, Bau 877 |
| Stornorechnung, Rechnungskorrektur | 384 |
| Erstattung (kaufmännische Gutschrift) | 381 |
| Gutschrift nach § 14 Abs. 2 UStG | 389 |
| Angebot, Auftragsbestätigung, Lieferschein, Proforma, Mahnung | keine Rechnung, nur PDF |

Steuerfälle: 19 %, 7 %, 0 % (§ 12 Abs. 3), Kleinunternehmer (§ 19), Steuerschuldnerschaft des Leistungsempfängers (§ 13b), innergemeinschaftliche Lieferung, Ausfuhr, Befreiungen nach § 4, Differenzbesteuerung (§ 25a), Reiseleistungen (§ 25), Dreiecksgeschäft (§ 25b), Fernverkauf mit One-Stop-Shop (§ 18j). Die vorgeschriebenen Hinweise setzt das Programm selbst.

![Fünf Vorlagen](docs/images/de-vorlagen.png)

## Wie geprüft wird

Es laufen die amtlichen Regeln der KoSIT für XRechnung 3.0.2 (Stand 31.08.2026) mit den EN-16931-Regeln 1.3.16, dazu die XML-Schemas. Alles geschieht auf dem eigenen Rechner.

Stand 25.12.2026:

- 108 von 108 erzeugten Beispielrechnungen über alle Belegarten und Steuerfälle bestehen auch den [amtlichen KoSIT-Validator](https://github.com/itplr-kosit/validator).
- 8 von 8 E-Rechnungen aus nachgebauten Shop-Bestellungen bestehen den KoSIT-Validator und veraPDF.
- Die offizielle XRechnung-Testsuite läuft ohne Fehlalarm durch.
- 9 von 9 Beispiel-PDFs bestehen veraPDF als PDF/A-3b.

## Daten

Alles liegt in einem Ordner auf dem eigenen Rechner:

| System | Ordner |
|---|---|
| Windows | `%APPDATA%\Neu-Rechnung\Daten` |
| macOS | `~/Library/Application Support/Neu-Rechnung/Daten` |
| Linux | `~/.config/Neu-Rechnung/Daten` |

- Keine Telemetrie. Verbindungen gehen nur zum eigenen Mailserver und, falls eingeschaltet, zum eigenen Cloud-Speicher, zur TSE der Kasse, zum Kartengerät, zu Ihrer Bank, zu ELSTER und zu Ihren Onlineshops. Dazu kommt zweimal am Tag die Frage nach einer neuen Version bei GitHub. Sie enthält keine Kennung und keine Ihrer Daten und lässt sich abschalten. Geräte im eigenen Netz sucht das Programm nur auf Knopfdruck.
- Mail-Passwörter und Zugänge zu Diensten verschlüsselt das Betriebssystem. Sie gelten nur auf diesem Rechner und müssen nach einem Umzug neu eingegeben werden.
- Festgeschriebene Belege, Zahlungen und empfangene Dateien sind gegen Ändern und Löschen gesperrt. Ein verkettetes Protokoll macht Eingriffe in die Datenbank erkennbar. Das Programm rechnet es einmal in der Woche nach und meldet sich, wenn eine ältere Datenbank eingesetzt wurde.
- **Die Sicherung ist Ihre Aufgabe.** Unter Einstellungen → Sicherung einen Ordner auf einem zweiten Laufwerk wählen, dann entsteht täglich eine Kopie. Oder dort „In der Cloud sichern“ einrichten: Die Daten werden vor dem Hochladen mit AES-256 verschlüsselt, der Schlüssel bleibt bei Ihnen. Ohne die Rettungsdatei kann niemand die Sicherung öffnen, bewahren Sie sie deshalb getrennt vom Rechner auf.
- Stellt eine neue Version die Datenbank um, bleibt der alte Stand 30 Tage im Ordner `Vor dem Update` liegen.

Was gespeichert wird, wann etwas den Rechner verlässt und wie man es löscht, steht ausführlich unter [Datenschutz](PRIVACY.md). Die Verfahrensdokumentation erstellt das Programm unter „DATEV und Archiv“. Wer sie selbst schreiben möchte, findet eine [Vorlage](docs/verfahrensdokumentation.md).

## Grenzen

Lesen Sie diese Punkte, bevor Sie sich auf das Programm verlassen.

- Das Programm ist keine Steuerberatung und nicht nach GoBD zertifiziert. Die Rechtslage ist mit Stand 25.12.2026 eingearbeitet. Lassen Sie Ihren Ablauf von einer Steuerberatung prüfen. Die index.xml im Archiv ist gegen die veröffentlichte Beschreibung geprüft, nicht mit der Prüfsoftware der Finanzverwaltung.
- **Kasse, TSE, Kartengeräte und Kassenlade sind bisher nur mit Nachbauten geprüft, nicht mit echten Geräten oder Zugängen.** Probieren Sie sie zuerst in einer eigenen Testfirma aus, bei fiskaly mit einem Testschlüssel und bei Epson mit einer Entwickler-TSE, und lassen Sie Einrichtung und Export von Ihrer Steuerberatung ansehen, bevor Sie echtes Bargeld buchen. Der DSFinV-K-Export wurde gegen die veröffentlichte Beschreibung geprüft, nicht mit der Prüfsoftware der Finanzverwaltung. Für Aufzeichnungen ab 2029 ist eine neuere Fassung vorgeschrieben.
- **Die Anbindung der Onlineshops ist bisher nur mit Nachbauten geprüft, nicht mit echten Shops und Konten.** Die Datei für xt:Commerce, modified und osCommerce lief dazu auf echtem PHP (5.6 bis 8.4) mit MySQL und MariaDB, aber mit selbst angelegten Tabellen. Beginnen Sie mit wenigen Bestellungen und lassen Sie „Rechnungen von selbst schreiben“ zuerst ausgeschaltet.
- **Der Kontoabruf (FinTS) ist bisher nur mit einer nachgebauten Bank geprüft, nicht mit einer echten.** Vergleichen Sie die ersten Umsätze mit dem Kontoauszug Ihrer Bank.
- **Die Umsatzsteuer-Voranmeldung ist noch nicht mit einer echten Übertragung erprobt.** Ohne eigenen Entwicklerzugang sendet das Programm nichts, sondern erzeugt eine Datei, die Sie in Mein ELSTER hochladen, prüfen und dort absenden. Das direkte Senden ist bisher nur mit einem Nachbau von ERiC geprüft. Schalten Sie dort zuerst „Nur testen“ ein, und vergleichen Sie beim ersten Mal jede Zahl. Auf Rechnern mit Linux und ARM-Prozessor gibt es ERiC nicht.
- **Das Kassenbuch ersetzt keine Kasse.** Es übernimmt, was Sie schon auf Papier festgehalten haben, und druckt deshalb selbst keine Quittung. Ob es für Ihren Betrieb reicht, klären Sie mit Ihrer Steuerberatung.
- Der DATEV-Export folgt der veröffentlichten Formatbeschreibung (EXTF 700). Er enthält Ausgangsrechnungen, aber keine Gutschriften nach § 14 Abs. 2 UStG und keine Eingangsrechnungen. Machen Sie vor dem ersten echten Einsatz einen Probeimport mit Ihrer Kanzlei.
- Das installierte Programm ist für eine Person an einem Rechner. Für mehrere gibt es den [Server](docs/server.md). **Er ist Beta.** Geprüft wird er automatisch, auch mit PostgreSQL. Eine unabhängige Sicherheitsprüfung steht noch aus, im Alltag und auf vielen Handys ist er noch nicht erprobt. Kasse, Kartengerät und Kassenlade gibt es dort nicht.
- Unter macOS und Linux wird jede Version automatisch installiert, gestartet und mit einer E-Rechnung geprüft. Im Alltag ist sie dort noch wenig erprobt.

<details>
<summary>Alle weiteren Grenzen im Einzelnen</summary>

- Microsoft 365 und Outlook.com erlauben keinen Abruf mit Passwort. Solche Rechnungen als Datei speichern und in den Eingang ziehen.
- Die Übersicht der Einnahmen und Ausgaben ist keine Steuererklärung und ersetzt keine Bilanz. Die Zeilennummern folgen den Vordrucken 2025 und 2026. Die private Nutzung eines Firmenwagens, Rücklagen und Sonderabschreibungen fehlen.
- Der Kontoabruf geht mit deutschen Banken, die FinTS mit PIN und TAN anbieten. Bei einigen kennt das Programm die Adresse, bei den übrigen steht sie auf der Website der Bank. Kreditkarten, Depots und Konten in fremder Währung holt es nicht. CSV-Dateien erkennt das Programm an ihren Spalten. Geprüft ist das mit nachgebauten Beispielen, nicht mit einer echten Datei von jeder Bank.
- Text auf Fotos liest das Programm nicht. Ausgaben sind noch nicht im DATEV-Export enthalten.
- Bar kassieren und den Beleg dazu drucken geht nur mit einer zertifizierten technischen Sicherheitseinrichtung (TSE), so verlangt es [§ 146a AO](https://www.gesetze-im-internet.de/ao_1977/__146a.html). Das Programm kennt zwei Wege: die TSE von Epson und die Cloud-TSE von fiskaly, deren kostenpflichtigen Vertrag Sie selbst mit dem Anbieter schließen. Der USB-Stick von Epson steckt am Computer und braucht den Windows-Treiber von Epson. Im Epson-Bondrucker mit Netzwerkanschluss funktioniert die microSD-Ausführung. TSE von Swissbit und Diebold Nixdorf gehen nicht, weil ihre Schnittstellen nicht offen sind.
- Kartengeräte müssen am Netzwerk hängen und die ZVT-Schnittstelle für Kassen anbieten, die Ihr Zahlungsanbieter freischaltet. Außerdem geht der SumUp Solo. Geräte, die nur ein serielles oder USB-Kabel haben, werden nicht unterstützt.
- Die Kassenlade muss am Bondrucker hängen. Laden mit eigenem USB-Anschluss gehen nicht.
- Je Firma gibt es eine Kasse. Trinkgeld, Gutscheine und mehrere Kassierer fehlen.
- Shopify verlangt eine eigene App im Dev Dashboard, die Anleitung steht im Programm. Es gibt Bestellungen der letzten 60 Tage heraus. Die USt-IdNr. eines Geschäftskunden kommt nur mit, wenn sie im Kundenkonto oder beim Firmenstandort hinterlegt ist.
- Für den automatischen Abruf bei Amazon brauchen Sie ein Verkäuferkonto im Tarif „Professionell“ und die Freigabe von Amazon für Namen und Anschriften. Amazon entscheidet darüber selbst und [verlangt](https://developer.amazonservices.com/policy-update-for-sp-api) unter anderem ein verschlüsseltes Laufwerk. Schreibt Amazon die Rechnungen für Sie (Umsatzsteuerberechnungsservice), gehört dieses Modul nicht eingeschaltet, sonst gibt es zwei Rechnungen.
- Bei Erstattungen nennt Amazon nur seine Buchungen. Den Betrag schlägt das Programm vor, Sie bestätigen ihn. Rechnungskorrekturen lädt es nicht zu Amazon hoch.
- Gambio braucht einen API-Token aus der Gambio-Verwaltung. Für xt:Commerce, modified und osCommerce braucht der Shop HTTPS, und Sie brauchen Zugriff auf seine Dateien. Diese Shops nennen Erstattungen nicht einzeln: Wird eine Bestellung kleiner, schlägt das Programm eine Rechnungskorrektur vor. Bestellungen mit Barzahlung oder Abholung legt es nur vor.
- Auszahlungen und Gebühren der Shops gleicht das Programm nicht mit dem Bankkonto ab, und es meldet keinen Bestand an die Shops. Abgerufen wird, solange das Programm mit dieser Firma offen ist.
- Ware in ausländischen Lagern, etwa beim Versand durch Amazon aus Polen, legt das Programm nur zur Prüfung vor. Die OSS-Meldung selbst geben Sie beim Bundeszentralamt für Steuern ab.
- Etiketten und Bons sind als PDF maßhaltig geprüft, aber noch nicht auf jedem Etiketten- und Bondrucker. Drucken Sie zuerst ein einzelnes Etikett. Alter Preis und niedrigster Preis der letzten 30 Tage (§ 11 PAngV) beruhen auf den Preisen, die im Programm gespeichert waren.
- Die Zeiten sind für die Abrechnung mit Kunden gedacht. Sie ersetzen keine Arbeitszeiterfassung für Beschäftigte.
- Das Aufmaß rechnet Räume als Rechteck. Schrägen und andere Formen gibt man als Rechenweg ein. Die Regeln, nach denen kleine Öffnungen mitgerechnet werden (VOB/C), gelten nur, wenn die VOB vereinbart ist, und unterscheiden sich je Gewerk. Voreingestellt ist der volle Abzug.
- Stundennachweis und Aufmaßblatt erscheinen auf Deutsch. Unterschrieben wird auf Papier.
- Die Cloud-Sicherung ist mit einem nachgebauten S3-Speicher und den veröffentlichten Beispielen von AWS geprüft, noch nicht mit einem Konto bei jedem Anbieter.

</details>

## Hilfe

Fragen zum Programm beantwortet [support@ubden.com](mailto:support@ubden.com). Version und Betriebssystem stehen unter Einstellungen, Über.

## Mitmachen

Fehler und Wünsche bitte als [Issue](../../issues), ohne echte Rechnungs- oder Kundendaten. Wie man das Programm baut, steht in [CONTRIBUTING.md](CONTRIBUTING.md), Sicherheitslücken bitte wie in [SECURITY.md](SECURITY.md) beschrieben melden.

## Lizenz

[Apache-2.0](LICENSE). Auch alle Programmbibliotheken Dritter sind quelloffen. Sie stehen mit ihren Lizenzen in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Wer das Programm weitergibt, behält die Datei [NOTICE](NOTICE) bei.

Amazon, DATEV, Epson, Fakturama, fiskaly, Gambio, Lexware, modified, osCommerce, PayPal, Rechly, sevdesk, Shopify, SumUp, xt:Commerce, ELSTER, ZUGFeRD und XRechnung sind Bezeichnungen ihrer jeweiligen Inhaber. Dieses Projekt ist mit ihnen nicht verbunden.

Powered by [Ubden®](https://www.ubden.com/)
