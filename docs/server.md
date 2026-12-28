# Neu-Rechnung als Server

Für alle, die zu mehreren arbeiten oder Neu-Rechnung im Browser und auf dem Handy nutzen wollen. Der Server läuft bei Ihnen, auf einem eigenen Rechner oder bei einem Anbieter Ihrer Wahl. An uns gehen keine Daten.

> **Der Server ist Beta.** Automatische Tests prüfen ihn bei jeder Änderung, auch mit Docker und PostgreSQL. Eine unabhängige Sicherheitsprüfung gab es noch nicht, und im Alltag ist er kaum erprobt. Bis dahin raten wir:
>
> - Betreiben Sie ihn im eigenen Netz oder hinter einem VPN, nicht offen im Internet.
> - Muss er doch offen erreichbar sein, schalten Sie für jedes Konto die Anmeldung in zwei Schritten ein und spielen Sie neue Versionen gleich ein.
> - Heben Sie Kopien der [Sicherungen](#sichern) an einem anderen Ort auf.

Arbeiten Sie allein an einem Rechner, brauchen Sie das alles nicht. Dafür gibt es das [installierte Programm](../README.md#installieren).

[Installieren](#installieren) · [Im Netz erreichbar machen](#im-netz-erreichbar-machen) · [Benutzer](#benutzer-und-rollen) · [Handy](#auf-dem-handy) · [Sichern](#sichern) · [Aktualisieren](#aktualisieren) · [Umziehen](#umziehen) · [Ausgesperrt](#ausgesperrt) · [Ohne Docker](#ohne-docker) · [Einstellungen](#alle-einstellungen) · [Grenzen](#grenzen)

## Installieren

Sie brauchen einen Rechner mit [Docker](https://docs.docker.com/engine/install/) und Docker Compose ab Version 2.24, mit x64- oder ARM64-Prozessor und mindestens 2 GB Arbeitsspeicher.

1. Einen leeren Ordner anlegen und die Datei [`compose.yaml`](../packaging/docker/compose.yaml) hineinlegen.
2. Im Ordner starten:

   ```sh
   docker compose up -d
   ```

3. Den Einrichtungscode ansehen:

   ```sh
   docker compose logs rechnung
   ```

4. Auf demselben Rechner <http://localhost:8080> öffnen, den Code eingeben und das erste Konto anlegen.

Passwörter für die Datenbank entstehen beim ersten Start von selbst. Sie müssen keines ausdenken und keines aufschreiben.

Nach dem Start ist Neu-Rechnung nur von diesem Rechner aus erreichbar. Das ist Absicht: Ohne Verschlüsselung könnte im Netz jeder Passwörter und Rechnungen mitlesen.

## Im Netz erreichbar machen

### Mit eigenem Namen im Internet

Solange der Server Beta ist, raten wir davon ab, ihn für alle offen ins Internet zu stellen. Sicherer ist er [im eigenen Netz](#nur-im-eigenen-netz) oder hinter einem VPN.

Legen Sie neben `compose.yaml` eine Datei `.env` mit zwei Zeilen an:

```ini
COMPOSE_PROFILES=internet
NR_DOMAIN=rechnung.meine-firma.de
```

Danach noch einmal `docker compose up -d`. Voraussetzungen:

- Der Name zeigt auf diesen Server (A- oder AAAA-Eintrag beim Anbieter der Domain).
- Die Anschlüsse 80 und 443 sind frei und von außen erreichbar.

Das Zertifikat besorgt und erneuert [Caddy](https://caddyserver.com/) von selbst.

### Nur im eigenen Netz

Ohne Verbindung ins Internet stellt der Server sein Zertifikat selbst aus:

```ini
COMPOSE_PROFILES=internet
NR_DOMAIN=rechnung.intern
NR_TLS=tls internal
```

Der Name muss in Ihrem Netz auf den Server zeigen, zum Beispiel über den Router. Jedes Gerät muss dem Zertifikat einmal vertrauen. Die Datei dafür holen Sie mit:

```sh
docker compose cp internet:/data/caddy/pki/authorities/local/root.crt .
```

Zwei andere gute Wege sind ein VPN und ein Name im Internet, der auf eine Adresse im eigenen Netz zeigt.

### Hinter einem vorhandenen Webserver

Lassen Sie `COMPOSE_PROFILES` weg und leiten Sie an `127.0.0.1:8080` weiter. `NR_DOMAIN` bleibt gesetzt. Der Webserver muss

- den ursprünglichen Namen im Kopf `Host` weitergeben,
- die Adresse des Besuchers an `X-Forwarded-For` anhängen,
- Antworten ohne Zwischenspeichern durchreichen (sonst kommen Änderungen anderer erst beim Neuladen an),
- große Dateien annehmen, zum Beispiel für das Zurückspielen einer Sicherung.

Für nginx:

```nginx
location / {
  proxy_pass http://127.0.0.1:8080;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_buffering off;
  proxy_read_timeout 1h;
  client_max_body_size 4g;
}
```

## Benutzer und Rollen

Unter **Einstellungen → Benutzer** legen Sie weitere Personen an. Sie bekommen dafür einen Link, der eine Woche gilt. Darüber wählt die Person ihr Passwort selbst.

| Rolle | Darf |
|---|---|
| Inhaber | alles, auch Einstellungen, Benutzer und Sicherungen |
| Buchhaltung | alles schreiben und buchen, exportieren, Monate abschließen |
| Büro | Belege, Kunden, Artikel, Eingang, Zeiten, Shops. Keine Bank, keine Ausgaben |
| Mitarbeit | eigene Zeiten, Aufmaße ohne Preise, Belege abgeben |
| Steuerberatung | Belege und Buchhaltung lesen und exportieren. Keine Zeiten, Aufmaße und Shops |
| Betriebsprüfung | nur die gewählten Jahre lesen, bis zu einem festen Tag |

Das Archiv, das eine Betriebsprüfung exportiert, enthält das Protokoll und den Verlauf der Stammdaten seit Beginn. Ohne die früheren Zeilen ließe sich die Kette der Prüfsummen nicht nachrechnen. Belege und Buchungen enthält es nur für die gewählten Jahre.

Reicht das nicht, legen Sie eigene Rollen an. Das kann nur, wer die ganze Installation verwaltet. Die Rolle gilt je Firma. Wer nicht festschreiben darf, legt Entwürfe zur Freigabe vor.

Eine Anmeldung in zwei Schritten mit Code vom Handy schaltet jede Person unter **Einstellungen → Mein Konto** ein. Für Konten mit Zugang zu den Einstellungen empfehlen wir sie, sobald der Server im Internet steht.

## Auf dem Handy

Neu-Rechnung lässt sich vom Browser aus auf dem Startbildschirm ablegen. Die Adresse zum Abscannen steht unter **Einstellungen → Mein Konto**. Das geht nur über `https://`.

Ohne Verbindung können Sie Belege fotografieren und Zeiten erfassen. Beides wartet auf dem Gerät und geht an den Server, sobald die App offen ist und die Verbindung steht. Was noch wartet, wenn sich jemand abmeldet, geht erst ab, wenn sich dieselbe Person auf dem Gerät wieder anmeldet. Rechnungen brauchen eine Verbindung, weil der Server die Nummer vergibt.

## Kontoabruf

Auf dem Server geht der Kontoabruf über FinTS genauso wie im installierten Programm. Einrichten können ihn Personen, die Einstellungen ändern dürfen, abrufen kann auch die Buchhaltung. Der tägliche Abruf läuft ohne offenen Browser. Die PIN dafür verschlüsselt der Server mit der Datei `schluessel.txt`. Wer den Server verwaltet, hat beides auf derselben Maschine und könnte sie lesen. Ohne gespeicherte PIN fragt das Programm bei jedem Abruf danach.

Der Server muss die Adresse der Bank über Port 443 erreichen.

## Sichern

Jeden Tag schreibt der Server je Firma eine Sicherung und prüft sie. Die letzten 14 Stände bleiben erhalten. Auf demselben Rechner nützen sie nichts, wenn der Rechner ausfällt. Legen Sie deshalb eine Kopie an einen anderen Ort:

- **Am einfachsten:** Einstellungen → Sicherung → **In der Cloud sichern**. Die Sicherung wird vorher auf dem Server verschlüsselt. Heben Sie die Rettungsdatei getrennt auf.
- **In einen eigenen Ordner:** In `.env` den Ordner nennen, zum Beispiel eine zweite Festplatte. Er muss dem Benutzer 1000 gehören (`sudo chown 1000:1000 /mnt/sicherung`).

  ```ini
  NR_BACKUPS=/mnt/sicherung
  ```

  Sicherungen von vorher bleiben im alten Volume. Kopieren Sie sie vor der Umstellung heraus, wie im nächsten Punkt gezeigt.

- **Von Hand kopieren:**

  ```sh
  docker compose cp rechnung:/daten/sicherungen ./sicherungen
  ```

Eine Sicherung enthält alles zu einer Firma: Belege, Kunden, Bücher, Protokoll. **Nicht** darin stehen die Benutzer mit ihren Passwörtern und der Schlüssel zu den gespeicherten Zugängen für E-Mail, Shops und Bank.

### Nach einem Totalausfall

1. Neu-Rechnung auf dem neuen Rechner installieren und das erste Konto anlegen.
2. Statt die Firma einzurichten, **Ich habe eine Sicherung** wählen und die Datei `.nrbackup` hochladen.
3. Benutzer neu einladen, Passwörter für E-Mail und Shops und die PIN für den Kontoabruf neu eingeben.

Wer auch die Benutzer sichern will, sichert bei angehaltenem Server die Volumes `daten`, `geheim` und `datenbank`.

> `docker compose down -v` löscht alle Daten, auch die Sicherungen im Volume. Ohne `-v` bleibt alles erhalten.

## Aktualisieren

```sh
docker compose pull
docker compose up -d
```

Stellt eine neue Version die Datenbank um, legt der Server vorher eine Kopie an und hebt sie 30 Tage auf. Sie liegt im Ordner der Firma unter `Vor dem Update`. Eine ältere Version startet mit umgestellten Daten nicht mehr. Der Weg zurück führt über diese Kopie.

Wollen Sie selbst bestimmen, wann eine neue Version kommt, nennen Sie sie in `.env`:

```ini
NR_VERSION=0.8.0
```

Die Datei `compose.yaml` ändert sich selten. Ob sich etwas getan hat, steht in den [Änderungen](../CHANGELOG.md).

## Umziehen

**Vom Rechner auf den Server:** Im installierten Programm Einstellungen → Sicherung → **Umzug starten**. Das Programm schreibt eine Datei mit allen Daten. Auf einem frischen Server wählen Sie statt der Einrichtung **Ich habe eine Sicherung**, sonst Einstellungen → Sicherung → **Aus einer Datei**.

**Zurück auf den Rechner** geht es genauso in die andere Richtung.

Am alten Ort lässt sich danach nichts mehr ändern, damit keine Rechnungsnummer zweimal entsteht. Nachschlagen bleibt möglich. Der Umzug steht im Protokoll. Passwörter für E-Mail und Shops und die PIN für den Kontoabruf geben Sie am neuen Ort neu ein.

Eine Kasse mit TSE muss vorher am Rechner abgeschlossen und stillgelegt sein, denn auf dem Server gibt es sie nicht.

## Ausgesperrt

Ein neuer Link für ein Passwort, wenn niemand sonst helfen kann:

```sh
docker compose exec rechnung node main.mjs --link ANMELDENAME
```

Ist auch das Handy für den zweiten Schritt weg:

```sh
docker compose exec rechnung node main.mjs --link ANMELDENAME --ohne-code
```

## Ohne Docker

Neu-Rechnung läuft auch direkt mit [Node.js](https://nodejs.org/) ab Version 24:

```sh
git clone https://github.com/ubden/neu-rechnung.git
cd neu-rechnung
npm ci
npm run build:server
NR_DATA=/srv/neu-rechnung node dist-server/main.mjs
```

Ohne `NR_DATABASE` liegen die Daten als SQLite-Dateien im Datenordner. Für eine Handvoll Personen genügt das. Mit PostgreSQL ab Version 16:

```sh
NR_DATABASE=postgres://BENUTZER@localhost/neurechnung NR_DATABASE_PASSWORD_FILE=/etc/neu-rechnung/passwort node dist-server/main.mjs
```

Ein Link für Ausgesperrte entsteht mit `node dist-server/main.mjs --link ANMELDENAME`. Bei SQLite den Server vorher beenden.

### Zwei Benutzer in der Datenbank

Der Benutzer aus `NR_DATABASE` richtet nur ein, aktualisiert und stellt wieder her. Für die tägliche Arbeit legt der Server einen zweiten an, der die Sperren gegen Ändern und Löschen nicht aufheben kann. Dafür braucht der erste das Recht `CREATEROLE`. Manche Anbieter erlauben das nicht. Der Server läuft dann trotzdem und sagt es beim Start.

Neu-Rechnung legt eigene Bereiche in der Datenbank an (`nr`, `verwaltung` und `firma_…`). Geben Sie ihm trotzdem eine eigene Datenbank.

## Voranmeldung direkt an ELSTER senden (Beta)

Nötig ist das nicht: Die Datei für Mein ELSTER funktioniert auf jedem Server, ohne Antrag. Wer einen eigenen Entwicklerzugang bei ELSTER hat, kann den Server die Voranmeldung auch selbst senden lassen. Dafür braucht er ERiC, die Software der Steuerverwaltung. Neu-Rechnung liefert sie nicht mit.

1. ERiC für **Linux x64** von der Entwicklerseite laden und die Datei mit der Endung `.jar` wie ein ZIP entpacken. Für Server mit ARM-Prozessor gibt es ERiC nicht.
2. Mit Docker neben die `compose.yaml` eine Datei `compose.override.yaml` legen. `./eric` ist der entpackte Ordner:

   ```yaml
   services:
     rechnung:
       environment: { NR_ERIC: /eric }
       volumes: ['./eric:/eric:ro']
   ```

   Dann `docker compose up -d`. Ohne Docker genügt `NR_ERIC=/pfad/zum/ordner`.
3. In Neu-Rechnung unter **Einstellungen > Firma** „Direkt senden“ einschalten, Hersteller-ID eintragen und das Zertifikat hochladen.

Den Ordner bestimmt nur, wer den Server betreibt. Im Browser lässt er sich nicht ändern, denn aus ihm wird Programmcode geladen. Nach einer neuen Version von ERiC klickt jemand mit dem Recht für Einstellungen dort auf „Neu einlesen“, dann prüft der Server den Ordner neu.

## Alle Einstellungen

Mit Docker, in der Datei `.env`:

| Name | Bedeutung |
|---|---|
| `COMPOSE_PROFILES=internet` | schaltet Verschlüsselung und Zertifikat dazu |
| `NR_DOMAIN` | Name des Servers, ohne `https://` |
| `NR_TLS` | `tls internal` für ein selbst ausgestelltes Zertifikat |
| `NR_PORT` | Anschluss auf diesem Rechner, sonst 8080 |
| `NR_BACKUPS` | Ordner für Sicherungen, sonst ein Volume |
| `NR_VERSION` | feste Version, sonst die neueste |
| `TZ` | Zeitzone, sonst `Europe/Berlin` |

Ohne Docker, als Umgebungsvariablen:

| Name | Bedeutung |
|---|---|
| `NR_DATA` | Datenordner, sonst `daten` neben dem Programm |
| `NR_HOST`, `NR_PORT` | Adresse und Anschluss, sonst `127.0.0.1` und 8080 |
| `NR_URL` | Adresse, unter der Sie den Server aufrufen. Außer auf diesem Rechner immer mit `https://` |
| `NR_PROXY=1` | ein Webserver davor nennt die Adresse des Besuchers |
| `NR_DATABASE` | PostgreSQL, sonst SQLite |
| `NR_DATABASE_PASSWORD_FILE` | Datei mit dem Passwort der Datenbank |
| `NR_ERIC` | Ordner mit ERiC, nur für das direkte Senden an ELSTER |

## Grenzen

- **Beta.** Noch ohne unabhängige Sicherheitsprüfung und kaum im Alltag erprobt, siehe [oben](#neu-rechnung-als-server).
- **Keine Kasse mit Bargeld.** TSE, Kassenlade und Kartengerät gibt es nur im installierten Programm.
- **Drucken** geht über den Browser und den Drucker, der dort eingerichtet ist.
- **Ein Server je Datenbank.** Ein zweiter wird abgewiesen, denn zwei vergäben Rechnungsnummern doppelt.
- **Wer den Server verwaltet, kann alles löschen.** Eine Änderung an der Datenbank vorbei fällt bei der wöchentlichen Prüfung auf, verhindern lässt sie sich nicht. Deshalb gehört eine Kopie der Sicherungen an einen anderen Ort.
- **Rechtliches:** Greifen mehrere Personen oder ein Hoster auf Kundendaten zu, brauchen Sie je nach Fall eine Vereinbarung zur Auftragsverarbeitung mit dem Hoster und einen Eintrag im Verzeichnis der Verarbeitungstätigkeiten.

Sicherheitslücken bitte nicht öffentlich melden, sondern wie in [SECURITY.md](../SECURITY.md) beschrieben.
