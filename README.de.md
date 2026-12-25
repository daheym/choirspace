# Choirspace

[English](README.md) · [Handbuch](docs/guide/de/README.md) · [Für einen Chor einrichten](docs/installation/SELF_HOSTING.de.md) · [Lokal ausprobieren](docs/development/LOCAL_DEVELOPMENT.de.md) · [Versionshinweise](CHANGELOG.md)

Choirspace verbindet die Probenplanung mit dem Üben zu Hause. Die Chorleitung
kann zum Beispiel dem Alt eine schwierige Stelle aufgeben, Noten und
Übespuren bereitstellen und die nächste Probe im Kalender eintragen.
Die Sängerinnen und Sänger können die Stelle anhören, das Tempo verringern
und die Aufgabe anschließend als erledigt markieren.

Der **Quellcode ist einsehbar**. Choirspace ist für die nach der Lizenz
zulässige **nichtkommerzielle Nutzung** im eigenen Betrieb vorgesehen.
Die Anwendung richtet sich etwa an Freizeit-, Vereins- und Schulchöre, die
den technischen Betrieb selbst organisieren können. Jede Installation
gehört zu einem Chor. Seine Ensembles und Stimmgruppen haben eine gemeinsame
Verwaltung.

![Startseite eines Mitglieds mit Beispielaufgabe und nächster Probe](docs/images/start-de.png)

## Was der Chor tun kann

- Mitglieder einladen, Rollen vergeben und [Ensembles und Stimmgruppen](docs/guide/de/members-and-roles.md)
  verwalten. Chornamen, Kurzbezeichnung und öffentliches Logo festlegen.
- Proben, Konzerte und weitere Termine planen, nach der Probe die Anwesenheit
  erfassen und Probennotizen veröffentlichen. Mitglieder können ihren
  persönlichen Kalender abonnieren.
- Stücke mit PDF-Noten, Anmerkungen, Aufnahmen und Lernmaterial sammeln.
  MusicXML-Dateien lassen sich anzeigen und abspielen.
- Übeaufgaben stellen, Abschnitte wiederholen und das Tempo ändern.
  Im [Stimmenmixer](docs/images/voices-de.png) lassen sich einzelne Spuren aufeinander abstimmen.
  Die Chorleitung kann beim Anhören Taktanfänge durch Antippen markieren.
- Zwischen Deutsch und Englisch wechseln. Auf unterstützten Geräten lässt
  sich die Web-App installieren. Ausgewählte Inhalte können die Mitglieder
  zum Üben ohne Internetverbindung vorbereiten.

## Einen Testchor lokal einrichten

Du brauchst einen geschützten Rechner mit Git, Node.js **24.x**,
**pnpm 11.3.0** und Docker mit Linux-Containern. Halte die Ports
29510–29517 und 3000 frei. Beginne mit einer frischen Kopie ohne eigene
Umgebungsdateien und ohne vorhandenes Projekt namens `choirspace-local`.
Nur `.env.example` gehört in die Kopie. Schirme die lokalen Dienste vom
Netz ab. Lies vorab die [Anleitung zur lokalen Installation](docs/development/LOCAL_DEVELOPMENT.de.md),
wenn auf dem Rechner schon andere Projekte laufen.

```sh
git clone --branch main --single-branch https://github.com/daheym/choirspace.git
cd choirspace
pnpm install --frozen-lockfile
pnpm db:bootstrap
pnpm build
pnpm test:client-artifacts
pnpm exec next start --hostname 127.0.0.1 --port 3000
```

`db:bootstrap` startet Supabase, wendet die Migrationen an, erzeugt die
lokale Konfiguration und prüft, ob der Chor noch leer ist. Öffne im selben
Ordner ein zweites Terminal und lege das erste Inhaberkonto mit einer
lokalen Testadresse an.

```sh
pnpm setup:owner -- --email owner@example.invalid --name "Director"
```

Öffne die Nachricht in [Mailpit](http://127.0.0.1:29514), lege ein Passwort
fest und melde dich auf [localhost](http://localhost:3000) an. Die
[Anleitung für das erste Inhaberkonto](docs/installation/FIRST_OWNER.de.md)
führt dich von den Choreinstellungen über die erste Einladung bis zum
Test einer Probe. Es gibt kein voreingestelltes Passwort. Beim gehosteten
Betrieb musst du zusätzlich das Zielprojekt bestätigen.

## Betrieb für den eigenen Chor

Beginne mit der **[vollständigen Installationsanleitung](docs/installation/SELF_HOSTING.de.md)**.
Choirspace verwendet Next.js, TypeScript, React, PostgreSQL, Supabase Auth
und Storage sowie einen Service Worker mit Serwist. Die Anleitung beschreibt
den Betrieb mit Vercel, einem neuen Supabase-Projekt und einem eigenen
SMTP-Zugang des Chors. Eine feste Vercel-Adresse genügt. Eine eigene Domain
ist optional.

| Aufgabe | Anleitung |
| --- | --- |
| Datenbank, private Dateien und regelmäßige Aufgaben einrichten | [Supabase](docs/installation/SUPABASE.de.md) |
| Einladungen, Passwortwiederherstellung und Weiterleitungen einrichten | [E-Mail](docs/installation/EMAIL.de.md) |
| Adresse, Projektkennung, Schlüssel und Anbieterangaben hinterlegen | [Konfiguration](docs/configuration/ENVIRONMENT.de.md) · [Vorlage](.env.example) |
| Anwendung bereitstellen und testen | [Vercel](docs/installation/VERCEL.de.md) · [Installation prüfen](docs/installation/SELF_HOSTING.de.md#5-installation-beim-anbieter-prüfen) |
| Änderungen prüfen und Zugänge pflegen | [Updates](docs/operations/UPDATING.de.md) · [Wartung](docs/operations/MAINTENANCE.de.md) |
| Daten wiederherstellen und Probleme lösen | [Sicherung und Wiederherstellung](docs/operations/BACKUP_RESTORE.de.md) · [Fehlersuche](docs/operations/TROUBLESHOOTING.de.md) |

Prüfe mit `pnpm setup:check` die Konfiguration und mit `pnpm db:verify`
die Datenbank. Schütze die geheimen Serverschlüssel, den Schlüssel für
Kalenderabos und die Zugangsdaten für die Datenbank. Sichere Dateien,
Datenbank, Schlüssel und Anbietereinstellungen getrennt. Teste die
Wiederherstellung vor der ersten Einladung.

**Kosten und Grenzen.** Kläre, [welche Tarife für deinen Chor zulässig
und geeignet sind](docs/installation/SELF_HOSTING.de.md#1-voraussetzungen-und-kosten-klären).
Berücksichtige Speicher, Downloads, E-Mails, Builds, Sicherungen und
gegebenenfalls die Domain. Kostenlose Kontingente können sich ändern.
Die Anbieter können kleinere Dateien zulassen als die App. Teste Uploads
und E-Mails auf deiner eigenen Installation.

Bei MusicXML unterscheiden sich die Ergebnisse je nach Export. Prüfe
Wiederholungen, Tempo und Notenbild anhand der Partitur. Der Offlinezugriff
hängt von der Vorbereitung, dem Speicherplatz, der Sitzung und dem Browser
ab. Teste die Wiedergabe und den Offlinezugriff vor der Probe auf dem
jeweiligen Gerät. Halte die Noten auch auf anderem Weg bereit.

## Verantwortung und Unterstützung

Du bist für Einrichtung, Betrieb, Wartung, Sicherheit und Datensicherung
verantwortlich. Dazu gehören die Anbieterkonten, Kosten, Datenschutz,
Information der Mitglieder, Zugriffsrechte, Anmeldung und die Erlaubnis,
Noten und Aufnahmen auch als Offlinekopien weiterzugeben. Beachte die
[Sicherheitshinweise](SECURITY.md) und die für deinen Chor geltenden
Datenschutzvorgaben. Der Einsatz der Software allein gewährleistet keine
Rechtskonformität.

**Es gibt keine individuelle Installationshilfe, keinen Hostingdienst,
keine garantierten Updates oder Reaktionszeiten und keinen technischen
Support.** Fehlermeldungen und [Beiträge](CONTRIBUTING.md) sind willkommen.
Eine Bearbeitung kann nicht zugesichert werden. Für die Weiterentwicklung
gibt es Hinweise zu [Architektur](docs/development/ARCHITECTURE.md) und
[Tests](docs/development/TESTING.md).

## Lizenz und verwendete Komponenten

Copyright (c) 2026 Daniel Hey

Daniel Hey lizenziert die App, drei Sibelius-Skripte und den Python-Stimmenexport unter
[PolyForm Noncommercial 1.0.0](LICENSE). Er sieht sie für Amateurchöre,
gemeinnützige Chorvereine, Kirchen- und Schulchöre vor, einschließlich
nichtkommerziellem Eigenbetrieb und eigenen Verbesserungen. Übliche Beiträge,
eine bezahlte Chorleitung oder gelegentliche Konzerteinnahmen entscheiden
für sich genommen nicht über die Zulässigkeit. Prüft Zweck und Organisation.
Die ausdrücklich genannten Einrichtungen, darunter Bildungseinrichtungen
und wohltätige Organisationen, dürfen die Software unabhängig von der
Finanzierung und daraus entstehenden Verpflichtungen nutzen.

Für kommerzielle Profichöre, kostenpflichtige Hostingangebote, Weiterverkauf
oder White-Label-Produkte fragt Daniel Hey über das
[Projektimpressum](https://choirspace.de/imprint) nach gesonderter Erlaubnis,
wenn die Lizenz den Einsatz nicht bereits gestattet. Die Beispiele erläutern
die Absicht. Maßgeblich ist der [Lizenztext](LICENSE).

Für das separate [MuseScore-Plug-in zum Taktexport](public/downloads/musescore-plugins/ChoirspaceExportMeasurePlaybackMap.qml)
gilt ausschließlich die [GNU GPL Version 3](public/licenses/GPL-3.0.txt) ohne
PolyForm-Einschränkungen. Das [ZIP](public/downloads/musescore-plugins/ChoirspaceExportMeasurePlaybackMap.zip)
enthält Quelltext und Installationshinweise. Die App liest die exportierte CSV-Datei.
Für die [Klavieraufnahmen von FreePats](lib/practice/upright-kw/README.md) gilt CC0 1.0 Universal.

Für alphaTab, OpenSheetMusicDisplay,
SoundTouchJS, PDF.js und weitere Komponenten gelten deren eigene Bedingungen.
Siehe [Lizenzhinweise](THIRD_PARTY_NOTICES.md), [Dateien und Medien](ASSET_LICENSES.md),
[Abhängigkeiten](licenses/sbom.cdx.json) und [Markenhinweise](TRADEMARKS.md).
