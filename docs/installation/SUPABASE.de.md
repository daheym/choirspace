# Supabase für eine neue Installation

[English](SUPABASE.md) · [Installation](SELF_HOSTING.de.md) · [Konfiguration](../configuration/ENVIRONMENT.de.md)

Diese Anleitung gilt für ein **neues, leeres, eigenes Projekt beim Anbieter**.
Für den [lokalen Test mit Docker](../development/LOCAL_DEVELOPMENT.de.md)
brauchst du weder CLI-Anmeldung noch Projektverknüpfung. Bei einem
bestehenden System gilt die [Anleitung zum Aktualisieren](../operations/UPDATING.de.md).

## Projekt anlegen

1. Verwende eine eigene Supabase-Organisation. Beachte bei der Wahl der
   [Region](https://supabase.com/docs/guides/platform/regions) den Datenstandort
   und die Nähe zu Mitgliedern und Anwendungsservern. Prüfe Kosten, Pausen
   bei Inaktivität, Aufbewahrung und Wiederherstellung. Lokal getestet wurde
   PostgreSQL **17**. Wird eine andere Hauptversion angeboten, prüfe sie
   zuerst in einem isolierten Projekt.
2. Hinterlege das Datenbankpasswort in einem Passwortmanager. Notiere
   Projektreferenz und Projekt-URL. Die Data API muss für `public` aktiv sein.
   Nimm `private` niemals in die Liste der freigegebenen Schemas auf.
   Behalte Auth, Storage, Erweiterungen und API-Rollen von Supabase bei.
   Schalte die öffentliche Registrierung sofort ab. Siehe
   [E-Mail und Auth](EMAIL.de.md).
3. Lass das Projekt leer. Erstelle keine Buckets, Tabellen, Konten oder
   Richtlinien von Hand. Lade insbesondere das erste Inhaberkonto nicht
   über das Dashboard ein. Vorhandene Anwendungen, Konten, Buckets oder
   ein bestehendes Schema `private` können die Einrichtung verhindern.
   Prüfe die Verfügbarkeit von Cron. Die Migration fordert `pg_cron` und
   `pgcrypto` an. Siehe [Supabase Cron](https://supabase.com/docs/guides/cron).

## Geprüfte Migrationen anwenden

Nutze nach `pnpm install --frozen-lockfile` die CLI aus dem Repository.
Wechsle in die private Kopie für das Hosting. Ersetze `PROJECT_REF` durch
die 20-stellige Projektreferenz. Führe die Befehle einzeln aus. Melde dich
interaktiv an und verwende die Eingabeaufforderung für das Datenbankpasswort.
Schreibe Passwörter niemals in die Befehlszeile.

```sh
pnpm exec supabase login
pnpm exec supabase link --project-ref PROJECT_REF
pnpm exec supabase migration list --linked
pnpm exec supabase db push --linked --dry-run
```

Prüfe Ziel und Versionen vor dem nächsten Schritt. Vergleiche die verknüpfte
Referenz in `supabase/.temp/project-ref` mit dem Dashboard. Prüfe alle sieben Migrationen von
`20261223084618_choirspace.sql` bis `20261225000000_ongoing_events.sql`. Im neuen Projekt dürfen keine
älteren Migrationen stehen. Kläre jede Abweichung. Der
[CLI-Probelauf](https://supabase.com/docs/reference/cli/supabase-db-push)
listet offene Änderungen auf. Die SQL-Befehle werden erst im nächsten Schritt
beim Anbieter ausgeführt.

```sh
pnpm exec supabase db push --linked
pnpm exec supabase migration list --linked
```

Vergleiche danach die beiden lokalen und entfernten Versionsnummern.
Verzichte auf Reset, Reparatur, Beispieldaten, alte Dumps und automatische
Wiederholungen in einem bereits befüllten Projekt. Prüfe nach einem Fehler
den Migrationsstand und die [Fehlersuche](../operations/TROUBLESHOOTING.de.md),
bevor du erneut schreibst.

## Ergebnis der Migrationen

- Ein technischer Choreintrag mit dem neutralen Namen **Choirspace**.
  Die feste ID hält interne Links stabil. Konten, Ensembles, Musik,
  Einladungen und Demodaten fehlen absichtlich. Den Namen änderst du in der App.
- Anwendungstabellen in `public` und `private`, Indizes, Integritätsregeln,
  Zeilenschutz (RLS), Funktionen, Berechtigungen und Auth-Trigger. Die zweite
  Migration beschränkt die Sperre bei Änderungen am Inhaberkonto auf die
  einzelne Chorzeile. Damit funktioniert der Schutz des letzten Inhaberkontos
  auch über PostgREST.
- Neun Rollen ohne Anmelderecht besitzen Funktionen mit eng begrenzten
  Berechtigungen und `BYPASSRLS`. Das Datenbankkonto für die Installation muss
  Rollen anlegen und Rechte vergeben dürfen. Weise diese Rollen keinen Personen
  oder API-Rollen zu. Schalte RLS bei Problemen niemals ab. Siehe
  [Supabase-Rollen](https://supabase.com/docs/guides/database/postgres/roles),
  [PostgreSQL-Rollenattribute](https://www.postgresql.org/docs/17/sql-createrole.html)
  und [Data API](https://supabase.com/docs/guides/api/securing-your-api).
- Drei geplante Aufgaben für Aktivitätsdaten, verwaiste Auth-Identitäten
  und die Aufbewahrung von Übeaufgaben. Lies vor dem Start die
  [Wartungsanleitung](../operations/MAINTENANCE.de.md). Externe Löschprogramme
  sind separat und standardmäßig ausgeschaltet.
- Die folgenden Buckets und Zugriffsrichtlinien. Prüfe sie in Storage und mit
  `pnpm db:verify`. Behalte die Namen bei.

| Bucket | Sichtbarkeit | Obergrenze | Inhalt |
|---|---|---:|---|
| `choir-files` | Privat | 50 MiB | Noten, Übematerial, Audio und Lerninhalte |
| `concert-recordings` | Privat | 100 MiB | Konzertaufnahmen als Audio und Video |
| `organization-branding` | Öffentlich | 2 MiB | Nur das zu WebP verarbeitete Chorlogo |

Es gilt die jeweils niedrigste Grenze. Für MusicXML gelten beispielsweise
2 MiB. Passe das projektweite Limit an das geplante Material an. Bei
Supabase Free beträgt das [globale Maximum 50 MB](https://supabase.com/docs/guides/storage/uploads/file-limits).
Auch im Bucket für 100 MiB kannst du dann keine 100 MiB hochladen. Teste
das Anlegen der Buckets und typische Dateigrößen mit dem ausgewählten Tarif.
Lade private Dateien über die App hoch. Sie reserviert Speicherpfade und
verfolgt Verknüpfungen. Beim manuellen Hochladen fehlen diese Schritte.

## Verwaltungsrechner verbinden

1. Kopiere [.env.example](../../.env.example) in der Hosting-Kopie nach
   `.env.local`. Verwende in PowerShell
   `Copy-Item -LiteralPath .env.example -Destination .env.local` oder in
   einer POSIX-Shell `cp .env.example .env.local`. Prüfe vorher, dass die
   Zieldatei noch nicht existiert. Setze die dauerhafte HTTPS-Adresse,
   Projekt-URL, Referenz, öffentlichen Schlüssel und geheimen Schlüssel
   des Projekts. Das Servergeheimnis aus **API Keys** gehört ausschließlich
   in `SUPABASE_SERVICE_ROLE_KEY`. Ergänze die öffentlichen Betreiberangaben.
   Die [Konfiguration](../configuration/ENVIRONMENT.de.md) beschreibt alle Werte.
2. Führe `pnpm setup:key` einmal aus. Der Befehl ergänzt den Kalenderschlüssel
   in der privaten Datei. Sichere ihn für die gesamte Lebensdauer der
   Installation und verwende denselben Wert beim Hosting. Beschränke die
   Dateirechte auf dein lokales Konto.
3. Erstelle die separate, von Git ignorierte Datei `.env.setup`. Setze dort
   `CHOIRSPACE_SETUP_DATABASE_URL` auf die PostgreSQL-URI aus **Connect**.
   Verwende den direkten Zugang (`db.PROJECT_REF.supabase.co`, Benutzer
   `postgres`) oder den Session Pooler (Anbieterhost mit der Endung
   `.pooler.supabase.com`, Benutzer `postgres.PROJECT_REF`). Nutze Port
   `5432`, die Datenbank `postgres` und keine Abfrageparameter oder Fragmente.
   Kodierte Sonderzeichen im Passwort müssen der URI-Prozentkodierung
   entsprechen. Der direkte Zugang kann IPv6 erfordern. Für IPv4 steht der
   Session Pooler zur Verfügung. Der Transaction Pooler eignet sich hier
   nicht. Siehe [Verbindungsarten](https://supabase.com/docs/guides/database/connecting-to-postgres).
4. Die Verbindung prüft das TLS-Zertifikat. Falls nötig, lade das CA-Zertifikat
   der Projektdatenbank über Supabase herunter. Trage in `CHOIRSPACE_DB_CA_FILE`
   den vertrauenswürdigen absoluten Pfad ein. Deaktiviere die Prüfung nicht.
   `.env.setup`, Datenbankpasswort, CLI-Token und CA-Datei bleiben außerhalb
   von Vercel.

```sh
pnpm setup:check
pnpm db:verify -- --empty
```

Erwarte sieben Migrationen, 60 RLS-geschützte Tabellen, 126 für angemeldete
Konten freigegebene privilegierte Funktionen und ein leeres System. Die Prüfung
kontrolliert auch zentrale Rechte, Trigger, Buckets und Aufgaben. Prüfe bei
fehlenden Rechten die Migration. Gib keine zusätzlichen Tabellen frei.
Der Befehl liest die Datenbank. Teste Auth, Zustellung und Dateizugriff
nach der [SMTP-Einrichtung](EMAIL.de.md) und dem [Deployment](VERCEL.de.md)
separat.
