# Lokale Installation

[English](LOCAL_DEVELOPMENT.md) · [Hosting](../installation/SELF_HOSTING.de.md) · [Tests](TESTING.md)

Dieser Probelauf verwendet einen vollständigen Supabase-Stack und ein lokales
Postfach. Nutze erfundene Daten auf einem vertrauenswürdigen Rechner.
Docker kann Ports auch außerhalb der lokalen Schnittstelle freigeben.
Schütze sie mit einer Firewall. Das lokale Postfach und die Datenbank
dürfen nicht aus dem Netz erreichbar sein.

## Frische Kopie vorbereiten

Folge den [Hinweisen zu Quellcode und Werkzeugen](../installation/SELF_HOSTING.de.md#2-quellcode-und-werkzeuge-vorbereiten).
Starte Docker mit Linux-Containern. Die Ports 29510–29517 und 3000 müssen
frei sein. Die lokale Projekt-ID lautet `choirspace-local`. Mehrere Kopien
mit derselben ID auf derselben Docker-Engine verwenden dieselben Daten.
Nutze für eine unabhängige Probe eine neue Docker-Engine oder eine eigene
virtuelle Maschine. Entferne keine fremden Container. Plane Platz für die
ersten Image-Downloads ein. Ein Supabase-Konto ist lokal nicht erforderlich.

Führe die Befehle im Hauptverzeichnis aus. Zu Beginn sollte dort von den
Umgebungsdateien nur `.env.example` liegen. Entferne geerbte Einstellungen
für App, Vercel, PostgreSQL, Wartungsprogramme und Supabase aus dieser
Shell. Falls du `localhost:3000` schon für andere Projekte verwendet hast,
nutze ein neues Browserprofil ohne alte Cookies und Service Worker.

```sh
node --version
pnpm --version
docker version
pnpm install --frozen-lockfile
pnpm db:start
pnpm db:migrate
pnpm setup:local
pnpm setup:check
pnpm db:verify -- --empty
```

`db:start` initialisiert Auth, PostgreSQL 17, Storage und Mailpit.
`db:migrate` spielt noch ausstehende lokale Migrationen ein. Nach dem
ersten Start können sie bereits angewendet sein. Ein weiterer Lauf sollte
keine offenen Änderungen finden. Beispieldaten sind nicht erforderlich.
`setup:local` ermittelt die lokalen Schlüssel und schreibt sie mit einem
neuen zufälligen Kalenderschlüssel in die private `.env.local`. Eine
vorhandene Datei bleibt erhalten. Die Warnung über fehlende Betreiberangaben
ist beim Test normal. Bewahre die Datei zusammen mit den Daten auf.

Nur für ein neues lokales Projekt führt `pnpm db:bootstrap` die fünf Befehle
von `db:start` bis zur Leerprüfung in derselben Reihenfolge aus. Wähle die
Abkürzung oder die Einzelschritte. Bei Version 1.0.0 muss die Leerprüfung sieben Migrationen, 60 geschützte
Anwendungstabellen, 126 für angemeldete Konten freigegebene
Security-Definer-Funktionen und keine Konten oder Inhalte melden. Falls
Daten vorhanden sind, prüfe Docker-Engine und Projekt-ID. Lösche die Daten
nicht, um die Prüfung zu bestehen.

## Anwendung starten

Verwende für die Installationsprobe den Produktionsbuild.

```sh
pnpm build
pnpm test:client-artifacts
pnpm exec next start --hostname 127.0.0.1 --port 3000
```

Lass den Server laufen. Öffne **http://localhost:3000** im Browser, damit die
Adresse zu den Auth-Weiterleitungen passt. Führe in einem zweiten Terminal
im gleichen Verzeichnis einmalig den folgenden Befehl aus.

```sh
pnpm setup:owner -- --email owner@example.invalid --name "Director"
```

Öffne [Mailpit](http://127.0.0.1:29514) auf diesem Rechner. Folge der
[Ersteinrichtung](../installation/FIRST_OWNER.de.md). Lade zum Beispiel
`member@example.invalid` ein. Prüfe die Zieladresse im Link und verwende
getrennte Browserprofile für Inhaberkonto und Mitglied. Lokale Mails
bleiben im Testsystem. Halte Links, Codes und Postfachansichten vertraulich.

## Entwickeln, anhalten und erneut starten

- Für die Entwicklung starte `pnpm dev` bei laufendem Stack. Der Prozess
  ermittelt die lokalen Supabase-Einstellungen neu. Der Kalenderschlüssel
  kommt weiterhin aus `.env.local`. `pnpm dev:configured` verwendet das
  konfigurierte Projekt und ist für getrennte Testumgebungen gedacht.
- Beende den Server vor einem Moduswechsel, Build oder Browsertest mit
  Strg+C. Entwicklungs- und Produktionsserver verwenden dieselben
  Build-Dateien. Service Worker und Offlineprüfung benötigen den
  Produktionsbuild.
- `pnpm db:stop` hält den lokalen Stack an und bewahrt die Daten. Für den
  Neustart folgen `pnpm db:start`, `pnpm db:migrate`, `pnpm setup:check`
  und `pnpm db:verify`. Starte die App wieder. Behalte den Kalenderschlüssel.
  Überspringe die Leerprüfung und lege kein weiteres Inhaberkonto an.
- Vor Codeänderungen lies [Tests](TESTING.md) und [Architektur](ARCHITECTURE.md).
  Testdaten gehören nur in gesonderte Wegwerfprojekte. Spiele
  `supabase/tests` niemals in eure Installation ein.
- Für eine Wiederherstellungsprobe gilt die [Anleitung zu Sicherungen](../operations/BACKUP_RESTORE.de.md).
  Übernimm keine lokalen Zugangsdaten ins Hosting.
