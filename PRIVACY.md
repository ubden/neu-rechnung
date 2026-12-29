# Datenschutz bei Neu-Rechnung

**Deutsch** · [English](PRIVACY.en.md) · [Türkçe](PRIVACY.tr.md)

Stand: 29. Dezember 2026, gültig für Neu-Rechnung ab Version 0.3.0. Weichen die Sprachfassungen voneinander ab, gilt die deutsche.

## Das Wichtigste

- **Ihre Daten bleiben auf Ihrem Rechner** oder auf dem Server, den Sie selbst aufstellen. Ubden, der Hersteller, bekommt keine davon und kann sie nicht sehen.
- Es gibt kein Konto bei uns, keine Telemetrie, keine Werbung und keine Weitergabe an Datenhändler.
- Von sich aus fragt das Programm nur bei GitHub nach einer neuen Version. Das lässt sich abschalten. Die Version aus dem Microsoft Store fragt dort nicht, ihre Updates bringt Windows.
- Jede andere Verbindung entsteht erst, wenn Sie sie einrichten, und Sie können sie jederzeit wieder trennen.

## Wer verantwortlich ist

Das Programm läuft bei Ihnen. Für die Daten Ihrer Kunden, Lieferanten und Mitarbeiter ist deshalb Ihr Betrieb verantwortlich (Art. 4 Nr. 7 DSGVO). Ubden hat keinen Zugriff auf diese Daten und verarbeitet sie nicht.

Schließen Sie einen Dienst an, zum Beispiel einen Cloud-Speicher, gelten dessen Bedingungen und Datenschutzhinweise. Den Vertrag damit schließen Sie selbst.

## Welche Daten das Programm speichert und wozu

| Daten | Wozu |
|---|---|
| Ihr Betrieb: Name, Anschrift, Steuernummern, Bankkonten, Logo | Angaben auf Rechnungen und in Steuerauswertungen |
| Kunden und Lieferanten: Name, Anschrift, Ansprechpartner, E-Mail, Telefon, Steuernummern, Bankverbindung, Notizen | Rechnungen, Angebote und Mahnungen schreiben und verschicken |
| Belege, Zahlungen, Mahnungen, Anhänge | Buchführung und gesetzliche Aufbewahrung |
| Empfangene Rechnungen, Ausgaben, Fotos von Belegen | Prüfen, bezahlen, aufbewahren |
| Kontoumsätze, die Sie einlesen oder abrufen: Datum, Betrag, Name, IBAN, Verwendungszweck | Zahlungen den Rechnungen zuordnen |
| Bestellungen aus Onlineshops: Name, Anschrift, E-Mail, Telefon, Artikel, Zahlungsart | Rechnungen dazu schreiben |
| Arbeitszeiten: Person, Datum, Tätigkeit, Dauer | Mit Kunden abrechnen |
| Kasse, nur bis Version 0.8.0: Belege, Beträge, Signaturen der TSE. Neuere Versionen bewahren sie auf und schreiben keine neuen. | Gesetzliche Aufzeichnung und Aufbewahrung von Bargeschäften |
| Kartenzahlungen: Betrag, Kartenart, Vorgangsnummer und die Kartennummer so gekürzt, wie das Kartengerät sie meldet | Zahlung der Rechnung zuordnen |
| Verschickte E-Mails: Empfänger, Betreff, Zeit, Namen der Anhänge | Nachweis, was wann verschickt wurde |
| Protokoll der Änderungen, ab Version 0.5.0 mit dem Stand von Firma, Kunden, Artikeln, Vorlagen und Einstellungen vor und nach jeder Änderung. Passwörter stehen nie darin. | Änderungen nachvollziehbar und Eingriffe in die Buchführung erkennbar machen |
| Verfahrensdokumentation: zuständige Person, weitere Personen mit Zugang, Steuerberatung | Den Ablauf für das Finanzamt beschreiben |
| Passwörter und Schlüssel der Dienste, die Sie anschließen | Dort anmelden |
| Kontoabruf (FinTS), wenn eingeschaltet: Registrierungsnummer, Bank, Anmeldename, Kontoliste. Die PIN nur, wenn Sie den täglichen Abruf einschalten. | Umsätze von der Bank holen |
| Direktes Senden an ELSTER, wenn eingeschaltet: Hersteller-ID, Ort von ERiC, Ihr Zertifikat (verschlüsselt), wer den Hinweis der Steuerverwaltung wann bestätigt hat, jede Meldung mit Antwort, Transferticket und Protokoll. Die PIN speichert das Programm nicht. | Voranmeldungen abgeben und nachweisen |

Welche dieser Daten entstehen, hängt davon ab, welche Module Sie nutzen.

## Wo die Daten liegen und wie sie geschützt sind

| System | Ordner |
|---|---|
| Windows | `%APPDATA%\Neu-Rechnung\Daten` |
| Windows, Version aus dem Microsoft Store | `%USERPROFILE%\Neu-Rechnung\Daten` |
| macOS | `~/Library/Application Support/Neu-Rechnung/Daten` |
| Linux | `~/.config/Neu-Rechnung/Daten` |

- Haben Sie das Programm vorher ohne den Store genutzt, kopiert die Store-Version Ihre Daten beim ersten Start in ihren Ordner. Danach arbeiten beide Versionen mit diesem Ordner. Der bisherige bleibt als Kopie liegen, bis Sie ihn löschen.
- Passwörter und Schlüssel verschlüsselt das Betriebssystem. Sie gelten nur auf diesem Rechner.
- **Die Datenbank selbst ist nicht verschlüsselt.** Wer Ihr Benutzerkonto am Rechner öffnen kann, kann sie lesen. Schalten Sie deshalb die Verschlüsselung des Laufwerks ein, zum Beispiel BitLocker, FileVault oder LUKS.
- Verbindungen ins Internet sind immer verschlüsselt, das Zertifikat der Gegenseite wird geprüft.
- Kartengeräte in Ihrem eigenen Netz, bis Version 0.8.0 auch Epson-TSEs, sprechen unverschlüsselt mit dem Programm. Vollständige Kartennummern oder die PIN einer Karte verlangt das Programm nie.
- Technische Fehlermeldungen stehen in der Datei `fehler.log` im selben Ordner. Sie wird nirgendwohin geschickt.
- Die Datei `stand.json` daneben enthält nur Nummer, Prüfsumme und Zeitpunkt des letzten Protokolleintrags. Daran erkennt das Programm, ob eine ältere Datenbank eingesetzt wurde.

## Wann Daten Ihren Rechner verlassen

Ohne Ihr Zutun:

| Verbindung | Was übertragen wird | Ausschalten |
|---|---|---|
| **Suche nach Updates** bei GitHub, kurz nach dem Start und danach zweimal am Tag | Keine Kennung und keine Ihrer Daten. GitHub sieht wie jede Website Ihre IP-Adresse. Eine neue Version lädt das Programm von dort, unter macOS weist es nur darauf hin. Die Version aus dem Microsoft Store baut diese Verbindung nicht auf. | Einstellungen → Über |

Beim Microsoft Store gilt für Laden und Aktualisieren die Datenschutzerklärung von Microsoft. Microsoft zeigt uns dazu zusammengefasste Zahlen, etwa zu Installationen und Abstürzen. Ihre Rechnungen und Kunden sind nicht darunter.

Nur, wenn Sie es einrichten oder auslösen:

| Verbindung | Was übertragen wird | Ausschalten |
|---|---|---|
| **E-Mail senden** über Ihren Anbieter | Empfänger, Text und Anhänge. Rechnungen zu Shop-Bestellungen gehen gleich nach dem Schreiben an den Kunden, solange das beim Shop eingeschaltet ist. | Einstellungen → E-Mail |
| **Rechnungen aus dem Postfach holen** | Das Programm meldet sich mit Ihren Zugangsdaten an und liest nur. Es lädt E-Mails mit PDF- oder XML-Anhang und behält davon die Rechnung, den Absender und die Kennung der Nachricht. | Einstellungen → E-Mail |
| **Sicherung in der Cloud**, einmal am Tag | Ihre Daten, vorher auf Ihrem Rechner mit AES-256 verschlüsselt. Der Anbieter sieht nur Größe und Zeitpunkt. Den Schlüssel haben nur Sie. | Einstellungen → Sicherung |
| **Sicherung in einen Ordner**, einmal am Tag | Eine **unverschlüsselte** Kopie in den Ordner, den Sie wählen. Liegt er in einem Netzwerk oder wird er abgeglichen, geht die Kopie dorthin mit. | Einstellungen → Sicherung |
| **Cloud-TSE von fiskaly**, nur bis Version 0.8.0 | Kennung der Kasse, Beträge je Steuersatz, bar oder unbar, Beginn und Ende des Vorgangs. Keine Artikel und keine Kundennamen. | Einstellungen → Geräte |
| **SumUp-Kartengerät** | Betrag und eine zufällige Kennung. Die Karte liest das Gerät und spricht dafür selbst mit SumUp. | Einstellungen → Geräte |
| **Shopify, Gambio, xt:Commerce, modified, osCommerce** | Das Programm holt Bestellungen, solange es geöffnet ist, etwa alle 15 Minuten. Es ändert im Shop nichts. Bei xt:Commerce, modified und osCommerce liegt dafür eine Datei auf Ihrem Webspace, die Sie nach dem Trennen dort löschen. | Einstellungen → Onlineshops |
| **Amazon** | Das Programm holt Bestellungen und Erstattungen. Ihre Rechnung lädt es als PDF mit Bestell- und Rechnungsnummer hoch, solange das eingeschaltet ist. | Einstellungen → Onlineshops |
| **Kontoabruf (FinTS)** bei Ihrer Bank | Anmeldename, PIN, Ihre Freigabe, die Registrierungsnummer und der gewünschte Zeitraum gehen verschlüsselt direkt an Ihre Bank. Zurück kommen Kontoliste und Umsätze. Das Programm löst keine Zahlungen aus. Mit gespeicherter PIN läuft der Abruf einmal am Tag, sonst nur auf Ihren Klick. | Einstellungen → Bank und Kasse |
| **ELSTER**, wenn Sie direkt senden | Ihre Umsatzsteuer-Voranmeldung mit Firma, Anschrift und Steuernummer, die Hersteller-ID, Ihr Zertifikat zum Unterschreiben und die Art Ihres Betriebssystems gehen verschlüsselt an die Finanzverwaltung. Gesendet wird mit ERiC, der Software der Steuerverwaltung, nur auf Ihren Klick und mit Ihrer PIN. Was die Finanzverwaltung damit macht, steht in ihrem [Informationsschreiben](https://www.idee.bayern.de/datenschutz/Steuer-Informationsschreiben.pdf). Das Protokoll, das ERiC über seine Arbeit schreibt, löscht das Programm gleich danach. | Einstellungen → Firma |
| **Geräte suchen** | Auf Knopfdruck fragt das Programm die Geräte in Ihrem eigenen Netz ab. Nach außen geht nichts. | Nur auf Ihren Klick |

An DATEV schickt das Programm nichts, an das Finanzamt nur beim direkten Senden, an Banken nur beim Kontoabruf. Es erzeugt Dateien, die Sie selbst weitergeben oder hochladen. Links, zum Beispiel zu ELSTER, öffnen sich in Ihrem Browser. Schreiben Sie dem Support, bereitet das Programm eine E-Mail vor, in der nur Programmversion und Betriebssystem stehen. Sie sehen sie, bevor Sie sie abschicken.

## Aufbewahren und löschen

- **Festgeschriebene Belege, Zahlungen und empfangene Rechnungen lassen sich im Programm nicht löschen.** Rechnungen müssen acht Jahre aufbewahrt werden ([§ 14b UStG](https://www.gesetze-im-internet.de/ustg_1980/__14b.html)), Bücher und Aufzeichnungen zehn ([§ 147 AO](https://www.gesetze-im-internet.de/ao_1977/__147.html)). Danach löscht das Programm nichts von selbst.
- Entwürfe, nicht abgerechnete Zeiten und Aufmaße sowie Kontoauszüge ohne Zuordnung können Sie löschen. Beim Löschen von Zeiten und Aufmaßen bleibt der alte Inhalt im Protokoll.
- **Kunden ohne Belege** löschen Sie im Fenster des Kunden mit „Löschen“. Im Protokoll bleibt nur die interne Nummer, der Verlauf der Angaben verschwindet mit. Ausgenommen sind Termine und Preise gelöschter wiederkehrender Rechnungen sowie der Inhalt gelöschter Zeiten und Aufmaße. Hängen noch Entwürfe, wiederkehrende Rechnungen, Zeiten oder Aufmaße am Kunden, löschen Sie diese zuerst. **Kunden mit Belegen** verschwinden nur aus der Liste, ihre Angaben bleiben gespeichert, ab Version 0.5.0 auch frühere Fassungen davon. In Version 0.3.0 gibt es das Löschen noch nicht: Überschreiben Sie dort die Angaben, speichern Sie und entfernen Sie den Kunden dann aus der Liste.
- Von übersprungenen und stornierten Shop-Bestellungen entfernt das Programm Name, Anschrift, E-Mail und Telefon nach 30 Tagen. Trennen Sie den Shop, verschwinden alle Bestellungen, zu denen es noch keinen Beleg gibt, sofort.
- Jede Fassung der Verfahrensdokumentation und Einträge aus abgeschlossenen Monaten bleiben gespeichert.
- Stellt eine neue Version die Datenbank um, bleibt der alte Stand 30 Tage im Ordner `Vor dem Update`.
- Im Sicherungsordner bleiben die letzten 14 Kopien. In der Cloud bleiben die fünf neuesten, dazu je Tag eine für 14 Tage und je Monat eine für zwölf Monate. Was Sie im Programm löschen, steckt so lange noch in den Sicherungen. Holen Sie eine Sicherung zurück, legt das Programm den bisherigen Stand in den Ordner `backups`. Diese Kopie bleibt, bis Sie sie löschen.
- **Deinstallieren löscht Ihre Daten nicht.** Wollen Sie alles entfernen, löschen Sie danach den Ordner `Neu-Rechnung` aus der Tabelle oben (beide, wenn Sie von der bisherigen Version in den Store gewechselt sind), Ihre Sicherungen und die Dateien beim Cloud-Anbieter. Denken Sie vorher an die Aufbewahrungsfristen.

## Auf einem eigenen Server

Ab Version 0.8.0 läuft Neu-Rechnung auf Wunsch auch als Server für mehrere Personen ([Anleitung](docs/server.md)). Alles Bisherige gilt dort genauso, mit diesen Unterschieden:

- **Betreiber sind Sie.** Steht der Server bei einem Anbieter, verarbeitet dieser Ihre Daten in Ihrem Auftrag. Dafür brauchen Sie mit ihm eine Vereinbarung zur Auftragsverarbeitung.
- **Benutzer:** Gespeichert sind Name, Anmeldename, Rolle, Sprache, letzte Anmeldung, der Prüfwert des Passworts und auf Wunsch der verschlüsselte Schlüssel für den zweiten Schritt. Das Passwort selbst steht nirgends.
- **Protokoll und Belege nennen die Person**, die etwas getan hat. Das bleibt auch, wenn jemand ausscheidet: Das Konto wird gesperrt, der Name gehört zu den aufbewahrungspflichtigen Aufzeichnungen.
- **Angemeldete Geräte:** Browser, System und Zeitpunkt der letzten Arbeit, damit jede Person fremde Geräte erkennt und abmeldet. Eine Anmeldung endet nach 12 Stunden ohne Arbeit, mit „Angemeldet bleiben“ nach 30 Tagen.
- **IP-Adressen** nutzt der Server nur im Arbeitsspeicher, um nach falschen Passwörtern weitere Versuche zu bremsen. Neu-Rechnung schreibt keine Liste der Aufrufe. Ein Webserver davor kann das tun.
- **Cookies:** ein einziges, für die Anmeldung. Der Browser merkt sich außerdem Sprache, Ihren Namen und den der Firma, bis Sie sich abmelden.
- **Handy:** Auf dem Gerät liegen die Programmdateien, aber keine Rechnungen und keine Kundenliste. Fotos und Zeiten, die Sie ohne Verbindung oder mit abgelaufener Anmeldung erfassen, warten dort unverschlüsselt, bis sie gesendet sind, auch über eine Abmeldung hinaus. Das Programm weist beim Abmelden darauf hin. Sie können sie vorher löschen. Schützen Sie das Gerät mit einer Bildschirmsperre.
- **Schlüssel:** Passwörter für E-Mail und Shops und die PIN für den täglichen Kontoabruf verschlüsselt der Server selbst. Der Schlüssel liegt in der Datei `schluessel.txt` im Datenordner, nicht in der Datenbank und nicht in den Sicherungen.
- **Verbindungen:** Nach neuen Versionen sucht der Server nicht. Mit eigenem Namen im Internet holt der mitgelieferte Webserver Caddy ein Zertifikat, zum Beispiel bei Let’s Encrypt. Der Name des Servers steht danach wie bei jeder Website in öffentlichen Zertifikatslisten.

## Rechte betroffener Personen

Wer wissen möchte, welche Daten ein Betrieb mit Neu-Rechnung über ihn gespeichert hat, oder sie berichtigen oder löschen lassen will, wendet sich an diesen Betrieb. Ubden hat diese Daten nicht und kann keine Auskunft dazu geben. Der Betrieb findet sie im Programm und kann alle Belege als ZIP-Archiv ausgeben.

## Die Demo im Browser

Die [Demo](https://ubden.github.io/neu-rechnung/?lang=de) läuft vollständig in Ihrem Browser und arbeitet mit erfundenen Daten. Was Sie eintippen, wird nicht hochgeladen und ist weg, sobald Sie die Seite schließen. Die Demo setzt keine Cookies. Die Seite liegt bei GitHub Pages. GitHub verarbeitet beim Aufruf Ihre IP-Adresse, mehr dazu in der [Datenschutzerklärung von GitHub](https://docs.github.com/de/site-policy/privacy-policies/github-general-privacy-statement).

## Fragen und Änderungen

Fragen beantwortet [support@ubden.com](mailto:support@ubden.com). Bitte schicken Sie dabei keine echten Rechnungen oder Kundendaten. Für die Website ubden.com gilt deren [eigene Datenschutzerklärung](https://www.ubden.com/privacy-notice?lang=de).

Ändert sich etwas an diesen Hinweisen, steht es hier. Der [Verlauf der Datei](https://github.com/ubden/neu-rechnung/commits/main/PRIVACY.md) zeigt jede Fassung. Weil der Quelltext offen ist, lässt sich jede Aussage nachprüfen.
