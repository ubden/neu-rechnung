# Verfahrensdokumentation: Rechnungen mit Neu-Rechnung

> **Ab Version 0.5 füllt das Programm dieses Dokument selbst aus:** „DATEV und Archiv → Ordnung und Nachweise → Verfahrensdokumentation“. Es fragt nur, was es nicht wissen kann, und bewahrt jede Fassung auf. Diese Vorlage ist für alle, die den Text lieber selbst schreiben.
>
> **Vorlage.** Die GoBD verlangen, dass Sie Ihren eigenen Ablauf beschreiben. Dieser Text beschreibt, was das Programm tut. Alles in [eckigen Klammern] müssen Sie ergänzen. Lassen Sie das Ergebnis von Ihrer Steuerberatung prüfen. Eine Zertifizierung nach GoBD ist mit dem Programm nicht verbunden.

| | |
|---|---|
| Unternehmen | [Name, Anschrift] |
| Steuernummer, USt-IdNr. | [ ] |
| Verantwortlich | [Name] |
| Steuerberatung | [Kanzlei] |
| Programm und Version | Neu-Rechnung [Version, siehe Einstellungen → Über] |
| Gültig ab | [Datum] |
| Version dieses Dokuments | 1.0 |

## 1. Umfang

Mit Neu-Rechnung schreibt, prüft, versendet und empfängt das Unternehmen Rechnungen. Die Buchführung selbst findet in [DATEV / anderes Programm / Kanzlei] statt. [Falls das Programm für mehrere Firmen genutzt wird: Jede Firma hat eine eigene Datenbank, ein eigenes Protokoll und eigene Sicherungen. Für jede Firma gibt es eine eigene Fassung dieses Dokuments.]

## 2. Technik

- Das Programm läuft auf [Rechner, Betriebssystem]. Es gibt keinen Server. [Oder: Das Programm läuft auf einem eigenen Server (Ort, Betriebssystem, Datenbank). Gearbeitet wird im Browser.] Eine Cloud dient höchstens als Ablage für verschlüsselte Sicherungen (Abschnitt 9).
- Alle Daten liegen in einer SQLite-Datenbank im Ordner [Pfad, siehe Einstellungen → Über].
- Zugang haben [Personen]. Der Rechner ist geschützt durch [Benutzerkonto, Kennwort, Festplattenverschlüsselung].

### Benutzer und Rechte

[Nur ausfüllen, wenn mehrere Personen auf einem Server arbeiten.]

- Jede Person hat ein eigenes Konto mit eigenem Passwort [und Anmeldung in zwei Schritten].
- Rollen: [Person, Rolle]. Eigene Rollen: [Name, Rechte].
- Festschreiben dürfen [Personen]. Andere legen ihre Entwürfe zur Freigabe vor.
- Das Protokoll nennt zu jedem Vorgang die Person. Es hält auch fest, wer wann einen Zugang oder eine andere Rolle bekommen hat.
- Wer ausscheidet, wird von [Person] am selben Tag gesperrt. Das Konto bleibt erhalten, damit alte Einträge lesbar bleiben.
- Eine Betriebsprüfung bekommt ein eigenes Konto, das nur die gewählten Jahre liest und an einem festen Tag endet.
- Den Server betreut [Person oder Dienstleister]. Sie spielt neue Versionen ein und verwahrt die Sicherungen [Ort].

## 3. Ausgangsrechnungen

1. [Person] legt einen Entwurf an. Entwürfe lassen sich ändern und löschen. Sie haben noch keine Rechnungsnummer, die angezeigte Nummer ist eine Vorschau.
2. Beim Festschreiben prüft das Programm die Pflichtangaben. E-Rechnungen durchlaufen zusätzlich die amtlichen Prüfregeln für EN 16931 und XRechnung. Bei Fehlern bricht der Vorgang ab, und es wird keine Nummer verbraucht.
3. Mit dem Festschreiben vergibt das Programm die nächste Nummer der jeweiligen Reihe. Format: [z. B. RE-{YYYY}-{NNNN}]. PDF und XML werden zusammen mit ihrer Prüfsumme (SHA-256) gespeichert.
4. Festgeschriebene Belege lassen sich im Programm weder ändern noch löschen. Korrekturen laufen über Stornorechnung, Rechnungskorrektur oder Erstattung mit Bezug auf den ursprünglichen Beleg.
5. Der Versand erfolgt [per E-Mail aus dem Programm / anders]. Empfänger, Kopien, Anhänge und Zeitpunkt des E-Mail-Versands stehen beim Beleg.
6. Interne Notizen und Anhänge zum Beleg gehören nicht zum Beleg selbst und bleiben änderbar. Ein mitgesendeter Anhang lässt sich nicht mehr löschen.

## 4. Eingangsrechnungen

1. Rechnungen kommen [per E-Mail an Adresse … / über Portale / per Post] an.
2. E-Rechnungen liest das Programm aus dem Postfach oder aus einer Datei ein. Das Postfach wird nur gelesen. Die empfangene Datei bleibt unverändert gespeichert, und Dubletten erkennt das Programm an der Prüfsumme.
3. Das Programm prüft Format, Geschäftsregeln und Pflichtangaben und speichert den Prüfbericht.
4. [Person] vergleicht die Rechnung mit Bestellung und Leistung und setzt den Status auf „Geprüft“ oder „Abgelehnt“. Das Programm prüft nicht, ob die Leistung wirklich erbracht wurde.
5. Papierrechnungen und Rechnungen ohne strukturierte Daten werden [Ablauf, zum Beispiel fotografiert und nach Abschnitt 5 erfasst] abgelegt. [Regeln, wann Papier nach dem Fotografieren vernichtet werden darf, mit der Steuerberatung festlegen.]

## 5. Ausgaben und Kontoauszüge

[Nur ausfüllen, wenn die Module „Bank“ und „Ausgaben und Gewinn“ eingeschaltet sind.]

1. [Person] erfasst Belege [täglich / wöchentlich] als Foto, PDF oder E-Rechnung. PDF-Dateien und E-Rechnungen speichert das Programm unverändert, Fotos verkleinert es vor dem Speichern auf höchstens 2.400 Bildpunkte. [Person] prüft, ob alle Angaben lesbar sind.
2. Betrag, Datum und Steuer liest das Programm aus PDF und E-Rechnung vor. [Person] vergleicht die Werte mit dem Beleg und wählt die Kategorie.
3. Einträge lassen sich ändern und entfernen. Das Protokoll hält alte und neue Werte fest, entfernte Einträge und ersetzte Dateien bleiben in der Datenbank gespeichert. In abgeschlossenen Monaten ändert sich nichts mehr (Abschnitt 8): Der alte Eintrag bleibt stehen und wird mit einer Gegenbuchung aufgehoben.
4. Kontoauszüge lädt [Person] [monatlich] als Datei aus dem Online-Banking und liest sie ein. Eingelesene Umsätze sind nicht änderbar. Bereits vorhandene Umsätze erkennt das Programm und übergeht sie. Die Originaldateien der Bank werden in [Ablage] aufbewahrt. [Falls der Kontoabruf eingeschaltet ist: Umsätze von [Bank] holt das Programm über FinTS [täglich selbst / auf Knopfdruck]. Es liest nur und löst keine Zahlungen aus. Der Abruf ersetzt den Kontoauszug nicht, die Auszüge der Bank werden weiterhin in [Ablage] aufbewahrt.]
5. Das Unternehmen führt diese Konten im Programm: [Name und letzte vier Stellen der IBAN, Standardkonto kennzeichnen]. Jeder Auszug und jede Zahlung gehört zu einem davon. Nicht mehr genutzte Konten werden stillgelegt und bleiben in den alten Belegen lesbar.
6. Das Programm schlägt zu jedem Umsatz eine Rechnung, einen Beleg oder eine Kategorie vor. [Person] bestätigt oder ändert den Vorschlag. Ohne Bestätigung wird nichts zugeordnet.
7. Die Übersicht der Einnahmen und Ausgaben ordnet Zahlungen nach den Zeilen der Anlage EÜR. Sie dient [der Vorbereitung für die Kanzlei / der eigenen Kontrolle] und ersetzt keine Steuererklärung.

### Umsatzsteuer-Voranmeldung

[Nur ausfüllen, wenn das Modul „Umsatzsteuer“ eingeschaltet ist. Sonst: Die Voranmeldung erstellt Kanzlei.]

1. Das Programm rechnet die Kennzahlen nach [vereinbarten / vereinnahmten] Entgelten aus den festgeschriebenen Rechnungen und den Ausgaben. [Person] gleicht sie vor der Abgabe [monatlich / vierteljährlich] mit den Belegen ab, die das Programm zu jeder Zahl zeigt.
2. [Person] erzeugt die Datei, lädt sie in Mein ELSTER hoch, prüft sie dort und sendet sie ab. Das Programm überträgt nichts an das Finanzamt. [Falls das direkte Senden eingeschaltet ist, stattdessen: Das Programm prüft die Meldung mit ERiC, der Software der Steuerverwaltung. [Person] sieht die Vorschau durch und sendet mit Zertifikat und PIN. Meldung, Antwort, Transferticket und Protokoll bleiben unveränderbar gespeichert, der Zeitraum gilt danach als abgegeben. Ist nach einem Abbruch offen, ob die Meldung ankam, fragt [Person] beim Finanzamt nach und hält das Ergebnis im Programm fest.]
3. [Nur beim Hochladen:] Das Übertragungsprotokoll aus Mein ELSTER wird in [Ablage] aufbewahrt. Danach markiert [Person] den Zeitraum im Programm als abgegeben. Ändert sich später ein Beleg aus diesem Zeitraum, weist das Programm darauf hin, und [Person] gibt eine berichtigte Voranmeldung ab.

### Kassenbuch

[Nur ausfüllen, wenn das Modul „Kassenbuch“ eingeschaltet ist. Es ist kein Ersatz für eine Kasse, siehe Abschnitt 13.]

1. Das Unternehmen nimmt nur [gelegentlich] Bargeld an. [Person] schreibt dafür eine Quittung von Hand mit fortlaufender Nummer und bewahrt den Durchschlag in [Ablage] auf. Diese Quittung ist die ursprüngliche Aufzeichnung.
2. [Person] überträgt jede Quittung und jeden Beleg über eine Barausgabe [täglich] in das Kassenbuch des Programms, mit der Nummer der Quittung. Das Programm druckt selbst keine Quittung.
3. Der Bestand kann nicht unter null fallen. Einträge lassen sich nicht ändern oder löschen, sondern nur mit einer Gegenbuchung aufheben, die auf den ersten Eintrag verweist.
4. [Person] zählt das Bargeld [täglich / wöchentlich] und trägt das Ergebnis ein. Eine Abweichung bucht das Programm als eigenen Eintrag.
5. Das Kassenbuch wird [monatlich] als PDF ausgegeben und mit den Quittungen abgelegt.

## 6. Zahlungen und Mahnungen

[Person] erfasst Zahlungseingänge am Beleg oder übernimmt sie aus dem Kontoauszug (Abschnitt 5). Zu jeder Zahlung steht, auf welchem Konto oder in welcher Kasse das Geld einging. Eine erfasste Zahlung lässt sich nicht löschen, nur stornieren. Beides steht im Protokoll. Mahnungen werden als PDF gespeichert.

## 7. Übergabe an die Buchführung

Der Buchungsstapel für DATEV wird [monatlich] erzeugt und an [Kanzlei] übergeben. Er enthält Ausgangsrechnungen, bei eingeschalteter Kasse zusätzlich das Kassenbuch als eigenen Stapel. Gutschriften nach § 14 Abs. 2 UStG, Eingangsrechnungen und Ausgaben übergibt das Unternehmen [Weg]. Die Belege selbst gehen [als Archiv-ZIP / über DATEV Unternehmen online / anders] an die Kanzlei.

## 8. Unveränderbarkeit

- Datenbankregeln sperren das Ändern und Löschen von festgeschriebenen Belegen, Dateien, Zahlungsdaten, Mahnungen, empfangenen Rechnungen und Kontoumsätzen.
- Ein Protokoll hält die Vorgänge fest. Jeder Eintrag enthält die Prüfsumme des vorherigen. Änderungen an Firma, Kunden, Artikeln, Vorlagen und Einstellungen stehen mit dem Stand davor und danach im Verlauf.
- [Person] schließt jeden Monat bis zum Ende des Folgemonats ab. Danach lassen sich Zahlungen, Ausgaben und Zuordnungen dieses Monats nicht mehr ändern oder löschen. Korrekturen sind Gegenbuchungen, die auf den ersten Eintrag verweisen. Was später dazukommt, kennzeichnet das Programm als nacherfasst. Ein Abschluss lässt sich nicht zurücknehmen.
- Das Programm rechnet die Kette und die Prüfsummen aller Dateien einmal in der Woche nach und hält das Ergebnis im Protokoll fest. Von Hand geht es unter „DATEV und Archiv → Ordnung und Nachweise → Jetzt prüfen“.
- Wird eine ältere Datenbank eingesetzt oder die Uhr des Rechners zurückgestellt, weist das Programm darauf hin und protokolliert es. [Person] klärt die Ursache.
- Grenze: Wer Zugriff auf den Rechner hat, kann die ganze Datei löschen. Dagegen schützen die Sicherungen in Abschnitt 9 und die Zugangsregeln in Abschnitt 2.

## 9. Sicherung und Aufbewahrung

- Täglich entsteht automatisch eine Sicherung in [Ordner auf zweitem Laufwerk]. Die letzten 14 Stände bleiben erhalten.
- [Falls eingerichtet:] Täglich geht eine weitere Sicherung an [Anbieter, Standort]. Sie wird vorher auf dem Rechner mit AES-256 verschlüsselt. Es bleiben die Stände der letzten 14 Tage und je ein Stand für die letzten zwölf Monate. Die Rettungsdatei mit dem Schlüssel liegt [Ort, getrennt vom Rechner]. [Mit der Steuer- oder Datenschutzberatung klären, ob ein Vertrag zur Auftragsverarbeitung mit dem Anbieter nötig ist.]
- Zusätzlich sichert [Person] [monatlich] auf [Medium an einem anderen Ort].
- Eine Wiederherstellung wird [jährlich] getestet. Zuletzt: [Datum].
- Rechnungen werden acht Jahre aufbewahrt (§ 14b UStG). Die Frist beginnt mit dem Ende des Kalenderjahres, in dem die Rechnung ausgestellt wurde. Bücher, Aufzeichnungen und diese Verfahrensdokumentation werden zehn Jahre aufbewahrt, Geschäftsbriefe sechs (§ 147 AO). Das Programm löscht nichts davon von selbst.

## 10. Zugriff der Finanzverwaltung

Für eine Prüfung stellt das Unternehmen das Archiv-ZIP bereit. Es enthält die Originaldateien (XML und PDF), alle Listen als CSV (Belege mit Positionen, Zahlungen, Ausgaben, Kassenbuch, Kontoumsätze, Umsatzsteuer, Lager, Arbeitszeiten, Aufmaße, Kunden, Artikel, Einstellungen), den Verlauf der Änderungen, die Monatsabschlüsse, das Protokoll und alle Fassungen der Verfahrensdokumentation. Die index.xml beschreibt die Listen nach dem Beschreibungsstandard für die Datenträgerüberlassung. Die Datei LIESMICH.txt erklärt, wie sich die Kette der Prüfsummen nachrechnen lässt. Für eine Prüfung der Kasse gibt es einen eigenen Export (Abschnitt 13).

## 11. Schnellverkauf und Lager

[Nur ausfüllen, wenn die Module „Schnellverkauf“ und „Lager“ eingeschaltet sind.]

1. [Person] verkauft über den Schnellverkauf gegen Karte, GiroCode oder auf Rechnung. Jeder Verkauf wird sofort als Rechnung festgeschrieben, mit fortlaufender Nummer nach Abschnitt 3. Bis 250 Euro genügt eine Kleinbetragsrechnung (§ 33 UStDV), darüber verlangt das Programm einen Kunden mit Anschrift.
2. [Ohne das Modul „Kasse mit Bargeld“:] Am Tresen nimmt das Unternehmen kein Bargeld mit diesem Programm an. [Mit Kassenbuch: siehe Abschnitt 5.] [Falls es Barverkäufe gibt: Kasse, Hersteller und technische Sicherheitseinrichtung nennen.] [Mit dem Modul: siehe Abschnitt 13.]
3. Das Kartengerät ist nicht verbunden. [Person] tippt den Betrag ein und bestätigt die Zahlung erst, wenn das Gerät sie genehmigt hat. Den Tagesabschluss des Geräts vergleicht [Person] [täglich] mit der Summe unter „Verkäufe heute“.
4. Bei GiroCode bestätigt [Person] die Zahlung erst nach dem Blick auf das Konto. Zahlt der Kunde nicht, entsteht eine Stornorechnung.
5. Eine Rückgabe erzeugt eine Erstattung (kaufmännische Gutschrift) mit Bezug auf den Verkauf. Kein Artikel lässt sich öfter zurücknehmen, als er verkauft wurde.
6. Festgeschriebene Verkäufe, Rechnungen und Lieferscheine buchen den Bestand ab, jeden Artikel nur einmal. Lagerbuchungen lassen sich nicht ändern oder löschen, nur durch eine Gegenbuchung aufheben.
7. Zum [Bilanzstichtag] zählt [Person] den Bestand. Zählliste und Inventarliste werden als PDF in [Ablage] aufbewahrt. Den Warenwert rechnet das Programm zum gleitenden Durchschnitt der Einkaufspreise. [Bewertung und Abschläge für nicht mehr verkäufliche Ware mit der Steuerberatung klären.]

## 12. Zeiten und Aufmaß

[Nur ausfüllen, wenn die Module „Zeiten“ und „Aufmaß“ eingeschaltet sind.]

1. [Person] erfasst Arbeitszeiten für Kunden [täglich] mit Datum, Dauer und Tätigkeit. Die Erfassung dient der Abrechnung. Die Arbeitszeit der Beschäftigten wird in [Verfahren] aufgezeichnet.
2. Offene Zeiten lassen sich ändern und löschen, das Protokoll hält beides fest. Sobald die Rechnung festgeschrieben ist, sind die abgerechneten Zeiten gesperrt. Jede Zeit lässt sich nur einmal berechnen. Nach einem Storno ist sie wieder offen.
3. Stundenzettel unterschreibt der Kunde [wöchentlich / nach Abschluss der Arbeit] auf Papier. Die Originale liegen in [Ablage].
4. Aufmaße nimmt [Person] [allein / gemeinsam mit dem Auftraggeber] auf. Das Programm berechnet Mengen aus den eingegebenen Maßen und druckt jeden Rechenweg auf das Aufmaßblatt. Ob kleine Öffnungen abgezogen werden, richtet sich nach [Vertrag, VOB/C].
5. Stundennachweis und Aufmaßblatt werden beim Festschreiben als PDF mit der Rechnung gespeichert und sind danach unveränderbar. In eine XRechnung werden sie zusätzlich eingebettet. Das Aufmaß selbst bleibt änderbar, zum Beispiel für den nächsten Abschlag.

## 13. Kasse mit Bargeld

[Nur ausfüllen, wenn das Modul „Kasse mit Bargeld“ eingeschaltet ist.]

1. Die Kasse mit der Seriennummer [Kasse → Finanzamt] steht in [Betriebsstätte]. Sie ist seit [Datum] in Betrieb und mit einer TSE verbunden [Cloud-TSE von fiskaly / TSE von Epson als USB-Stick / TSE von Epson im Bondrucker, Seriennummer und Zertifizierungs-ID, Kasse → Finanzamt]. [Der Vertrag liegt in Ablage.] [Bei der TSE von Epson: Das PIN-Blatt mit PUK und Admin-PIN liegt in Ablage, Zugriff haben Personen. Das Zertifikat gilt bis Datum.]
2. [Person] hat die Kasse am [Datum] über Mein ELSTER beim Finanzamt gemeldet (§ 146a Abs. 4 AO, innerhalb eines Monats). Die Außerbetriebnahme wird ebenso gemeldet.
3. Kassieren dürfen [Personen]. Mit dem ersten Artikel im Warenkorb beginnt der Vorgang bei der TSE, mit der Zahlung endet er. Auch abgebrochene Vorgänge werden aufgezeichnet. Bar- und Kartenzahlungen, Rückgaben, Stornos, Barausgaben, Einlagen und Entnahmen bekommen jeweils einen fortlaufenden Kassenbeleg.
4. Jeder Kunde bekommt einen Beleg, auf Papier oder [mit seiner Zustimmung] elektronisch (§ 146a Abs. 2 AO).
5. Kassenbelege lassen sich nicht ändern oder löschen. Zurückgenommen wird mit einem Gegenbeleg, der auf den ersten verweist.
6. [Person] zählt das Bargeld [täglich] und schließt den Tag ab. Eine Differenz bucht das Programm als eigenen Beleg. [Zählprotokolle liegen in Ablage.] Einen vergessenen Tag schließt das Programm vor dem nächsten Vorgang ab, dann ohne Zählung.
7. Fällt die TSE aus, wird weiter kassiert. Das Programm hält Beginn, Ende und Grund fest, die Belege tragen einen Hinweis. [Person] behebt die Ursache unverzüglich.
8. Zum Prüfen stellt das Unternehmen den Export nach DSFinV-K (Version 2.4) mit den Daten der TSE bereit (Kasse → Finanzamt). [Person] erzeugt ihn zusätzlich [monatlich] und legt ihn in [Ablage] ab, weil die TSE ihre Daten beim Anbieter oder im Gerät hält. [Bei der TSE von Epson: Vor einem Austausch wird der Export mit den TSE-Daten erzeugt, die alte TSE wird aufbewahrt.]
9. Eine Kasse mit Testzugang dient nur zum Üben. Ihre Belege tragen den Aufdruck „Testbeleg“ und gehören nicht in die Buchführung.
10. Bücher und Aufzeichnungen werden zehn Jahre aufbewahrt, Buchungsbelege acht Jahre (§ 147 Abs. 3 AO).
11. [Mit Kartengerät: Das Kartengerät (Anbieter, Terminal-ID) ist mit dem Programm verbunden. Der Beleg entsteht erst, wenn das Gerät die Zahlung bestätigt. Bleibt der Ausgang nach einem Verbindungsabbruch offen, prüft Person Anzeige oder Kartenbeleg und entscheidet im Programm, das Protokoll hält das fest. Die Kartenumsätze werden täglich mit dem Kassenschnitt des Geräts abgeglichen.]
12. [Mit Kassenlade: Sie öffnet sich bei Bargeldvorgängen. Jedes Öffnen von Hand steht im Protokoll.]

## 14. Onlineshops

[Nur ausfüllen, wenn das Modul „Onlineshops“ eingeschaltet ist.]

1. Das Unternehmen verkauft über [Shopify, Gambio, xt:Commerce, modified oder osCommerce mit Adresse des Shops / Amazon]. [Bei xt:Commerce, modified und osCommerce: Dafür liegt seit Datum eine Datei aus dem Programm auf dem Webspace des Shops. Sie liest Bestellungen und ändert nichts.] Das Programm holt neue und geänderte Bestellungen [über die Schnittstelle, solange es läuft / aus dem Bericht, den Person wöchentlich aus Seller Central lädt]. Die Rechnungen schreibt allein dieses Programm. [Bei Amazon: Der Umsatzsteuerberechnungsservice ist ausgeschaltet.]
2. Verschickte und bezahlte Bestellungen legt das Programm zur Rechnung vor. [Person] schreibt sie [täglich] fest. [Oder: Rechnungen schreibt das Programm von selbst, sobald eine Bestellung verschickt und nichts zu klären ist.] Jede Bestellung führt zu höchstens einer Rechnung, die Bestellnummer steht darauf.
3. Bestellungen mit offenen Fragen, zum Beispiel abweichende Steuer, fehlende Anschrift oder Versand aus dem Ausland, prüft [Person]. Das Programm nennt den Grund und schreibt solche Rechnungen nie von selbst.
4. Rechnungen gehen [per E-Mail an die Adresse aus der Bestellung / in das Kundenkonto bei Amazon]. Schlägt das fehl, erscheint die Bestellung wieder in der Liste.
5. Erstattungen meldet der Shop. [Bei Gambio, xt:Commerce, modified und osCommerce: Das Programm erkennt sie daran, dass eine Bestellung kleiner oder storniert wurde.] [Person] schreibt daraus eine Rechnungskorrektur mit Bezug auf die Rechnung. Bei Amazon vergleicht [Person] den vorgeschlagenen Betrag vorher mit Seller Central.
6. Nennt ein Bericht keinen Versandtag, trägt [Person] ihn ein oder bestätigt den geschätzten Tag. Er steht als Lieferdatum auf der Rechnung.
7. [Bei Verkauf an Privatkunden in anderen EU-Ländern: Das Unternehmen nutzt seit Datum das One-Stop-Shop-Verfahren. Die Zahlen je Land und Steuersatz gibt Person vierteljährlich aus dem Programm aus und meldet sie beim Bundeszentralamt für Steuern. Die Aufzeichnungen dazu werden zehn Jahre aufbewahrt (§ 22 Abs. 1 UStG).]
8. Kundendaten von Bestellungen ohne Rechnung entfernt das Programm nach 30 Tagen. [Verträge zur Auftragsverarbeitung und das Verzeichnis der Verarbeitungstätigkeiten mit der Datenschutzberatung klären.]
9. Auszahlungen und Gebühren von [Shop und Zahlungsanbieter] gleicht [Person] [monatlich] mit den Rechnungen und dem Bankkonto ab.

## 15. Programmversionen

- Neue Versionen lädt das Programm von der Projektseite bei GitHub und installiert sie beim Beenden. [Falls abgeschaltet: Neue Versionen installiert Person nach Prüfung der Hinweise zur Version.]
- Das Protokoll hält fest, ab wann welche Version im Einsatz war. Was sich geändert hat, steht bei jeder Version unter https://github.com/ubden/neu-rechnung/releases.
- Stellt eine neue Version die Datenbank um, legt das Programm vorher eine Kopie an und löscht sie nach 30 Tagen. Sie ersetzt keine Sicherung nach Abschnitt 9.

## 16. Änderungen

| Datum | Version | Änderung | Name |
|---|---|---|---|
| [Datum] | 1.0 | Erste Fassung | [Name] |
