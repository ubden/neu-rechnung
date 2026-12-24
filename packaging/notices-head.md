# Bestandteile Dritter

Neu-Rechnung selbst steht unter der Apache-Lizenz 2.0. Das fertige Programm enthält außerdem die folgenden Bestandteile.
Diese Datei entsteht mit `npm run notices`.

## SaxonJS (nicht quelloffen)

SaxonJS 2 von Saxonica Ltd führt die amtlichen Prüfregeln aus. Die Software ist kostenlos, aber nicht quelloffen.
Sie liegt unverändert als npm-Paket bei und darf laut Lizenz als Teil einer Anwendung weitergegeben werden. Der Lizenztext steht unten bei `saxon-js`.
Im Quelltext dieses Projekts ist SaxonJS nicht enthalten.

## Prüfregeln (`resources/rules`)

| Bestandteil | Herkunft | Lizenz |
|---|---|---|
| Validator Configuration XRechnung 3.0.2, Stand 2026-08-31 | KoSIT, https://github.com/itplr-kosit/validator-configuration-xrechnung | Apache-2.0 |
| XRechnung Schematron 2.6.0 | KoSIT, https://github.com/itplr-kosit/xrechnung-schematron | Apache-2.0 |
| EN 16931 Validation Artefacts 1.3.16 | CEN/TC 434 und Europäische Kommission, https://github.com/ConnectingEurope/eInvoicing-EN16931 | EUPL-1.2, https://eupl.eu/1.2/de/ |
| UBL 2.1 XML-Schemas | © OASIS Open 2013, https://docs.oasis-open.org/ubl/os-UBL-2.1/ | OASIS IPR Policy |
| Cross Industry Invoice D16B XML-Schemas | UN/CEFACT, https://unece.org/trade/uncefact/xml-schemas | UNECE-Nutzungsbedingungen |

Die Dateien in `resources/rules` sind unverändert. Beim Übersetzen für SaxonJS ersetzt `scripts/build-rules.mjs` genau eine Stelle:
die Rechnung in der Funktion `xr:checkIBAN`. SaxonJS rechnet Ganzzahlen nur bis 2^53 genau und meldete deshalb bei manchen gültigen IBAN einen Fehler.
Die Ersatzrechnung kommt zum selben Ergebnis wie die amtliche Regel in Saxon für Java. `tests/iban-rule.test.ts` prüft das.

## Schriften (`resources/fonts`)

Inter, IBM Plex Sans, Source Sans 3 und Source Serif 4 stehen unter der SIL Open Font License 1.1. Die Texte liegen jeweils als `OFL.txt` bei der Schrift.

## Electron und Chromium

Electron steht unter der MIT-Lizenz. Die Lizenzen von Chromium liegen im Programmordner als `LICENSES.chromium.html`.
