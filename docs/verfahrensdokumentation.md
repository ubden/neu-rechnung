# Verfahrensdokumentation: Rechnungen mit Neu-Rechnung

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

Mit Neu-Rechnung schreibt, prüft, versendet und empfängt das Unternehmen Rechnungen. Die Buchführung selbst findet in [DATEV / anderes Programm / Kanzlei] statt.

## 2. Technik

- Das Programm läuft auf [Rechner, Betriebssystem]. Es gibt keinen Server. Eine Cloud dient höchstens als Ablage für verschlüsselte Sicherungen (Abschnitt 8).
- Alle Daten liegen in einer SQLite-Datenbank im Ordner [Pfad, siehe Einstellungen → Über].
- Zugang haben [Personen]. Der Rechner ist geschützt durch [Benutzerkonto, Kennwort, Festplattenverschlüsselung].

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
5. Papierrechnungen und Rechnungen ohne strukturierte Daten werden [Ablauf] abgelegt.

## 5. Zahlungen und Mahnungen

[Person] erfasst Zahlungseingänge am Beleg. Eine erfasste Zahlung lässt sich nicht löschen, nur stornieren. Beides steht im Protokoll. Mahnungen werden als PDF gespeichert.

## 6. Übergabe an die Buchführung

Der Buchungsstapel für DATEV wird [monatlich] erzeugt und an [Kanzlei] übergeben. Er enthält Ausgangsrechnungen. Gutschriften nach § 14 Abs. 2 UStG und Eingangsrechnungen übergibt das Unternehmen [Weg]. Die Belege selbst gehen [als Archiv-ZIP / über DATEV Unternehmen online / anders] an die Kanzlei.

## 7. Unveränderbarkeit

- Datenbankregeln sperren das Ändern und Löschen von festgeschriebenen Belegen, Dateien, Zahlungsdaten, Mahnungen und empfangenen Rechnungen.
- Ein Protokoll hält die Vorgänge fest. Jeder Eintrag enthält die Prüfsumme des vorherigen. „DATEV und Archiv → Unveränderbarkeit prüfen“ rechnet die Kette und die Prüfsummen der Dateien nach.
- Grenze: Wer Zugriff auf den Rechner hat, kann die ganze Datei löschen oder gegen eine ältere tauschen. Dagegen schützen die Sicherungen in Abschnitt 8 und die Zugangsregeln in Abschnitt 2.

Die Prüfung läuft [vierteljährlich] durch [Person], Ergebnis: [Ablage].

## 8. Sicherung und Aufbewahrung

- Täglich entsteht automatisch eine Sicherung in [Ordner auf zweitem Laufwerk]. Die letzten 14 Stände bleiben erhalten.
- [Falls eingerichtet:] Täglich geht eine weitere Sicherung an [Anbieter, Standort]. Sie wird vorher auf dem Rechner mit AES-256 verschlüsselt. Es bleiben die Stände der letzten 14 Tage und je ein Stand für die letzten zwölf Monate. Die Rettungsdatei mit dem Schlüssel liegt [Ort, getrennt vom Rechner]. [Mit der Steuer- oder Datenschutzberatung klären, ob ein Vertrag zur Auftragsverarbeitung mit dem Anbieter nötig ist.]
- Zusätzlich sichert [Person] [monatlich] auf [Medium an einem anderen Ort].
- Eine Wiederherstellung wird [jährlich] getestet. Zuletzt: [Datum].
- Rechnungen werden acht Jahre aufbewahrt (§ 14b UStG). Die Frist beginnt mit dem Ende des Kalenderjahres, in dem die Rechnung ausgestellt wurde. Für andere Unterlagen gelten eigene Fristen (§ 147 AO).

## 9. Zugriff der Finanzverwaltung

Für eine Prüfung stellt das Unternehmen das Archiv-ZIP bereit. Es enthält die Originaldateien (XML und PDF) und eine Liste der Belege.

## 10. Änderungen

| Datum | Version | Änderung | Name |
|---|---|---|---|
| [Datum] | 1.0 | Erste Fassung | [Name] |
