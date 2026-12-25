# Chordaten sichern und wiederherstellen

[English](BACKUP_RESTORE.md) · [Wartungsfenster](MAINTENANCE.de.md#wartungsfenster-mit-schreibsperre) · [Updates](UPDATING.de.md)

**Eine Datenbanksicherung allein rettet die Musikdateien des Chors nicht.**
Lege fest, welchen Datenverlust der Chor höchstens verkraftet und wie lange
die Wiederherstellung dauern darf. Bestimme daraus Häufigkeit und Haltedauer
der Sicherungen. Verwahre mehrere verschlüsselte Stände an getrennten Orten.
Bestimme eine zweite Vertrauensperson. Übe die Wiederherstellung in einem
neuen, isolierten Projekt, bevor du dich auf die Sicherung verlässt.

## Umfang

| Bereich | Inhalt der Sicherung | Zusätzlich zu beachten |
|---|---|---|
| PostgreSQL | `database.dump` im benutzerdefinierten PostgreSQL-Format, `database.list` und `roles.sql` ohne Rollenpasswörter. Der Export kann Passworthashes, Sitzungen, Tokens, private Notizen und Mitgliederdaten enthalten. | Sichere Versionsstand, Migrationshistorie und Anforderungen an Rollen und Erweiterungen. Behandle alle Dateien als geheim. |
| Storage | Standardmäßig lädt das Skript die Verzeichnisse und alle Dateien regulärer Buckets herunter. `storage/objects.ndjson` verknüpft die ursprünglichen Pfade mit lokalen Hash-Dateinamen. | Prüfe Mengen und Größen. [Supabase-Datenbanksicherungen](https://supabase.com/docs/guides/platform/backups) enthalten gegebenenfalls Metadaten ohne die eigentlichen Dateien. Sichere die Dateien zum gleichen Stand. |
| Auth | Ein vollständiger logischer Export enthält zugängliche Auth-Daten. Ob sie verwendbar sind, hängt von Versionen und Rechten ab. | Erhalte Benutzer-IDs und Identitätszuordnungen. Richte Auth, Vorlagen, Weiterleitungen, SMTP, Limits und Projektzugänge neu ein. Plane Sitzungswiderruf und neue Zugangslinks. |
| Geheimnisse und Betrieb | Das Manifest enthält Werkzeugversionen und Prüfsummen. | Sichere Umgebungswerte, insbesondere `CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY`, Kontowiederherstellung, DNS, Projekteinstellungen, Zeitpläne, Ausgabenlimits, CI und Verschlüsselungsschlüssel separat. Erzeuge für ein neues Projekt eigene Projektschlüssel. |
| Endgeräte | Die Sicherung erfasst den Serverstand. | Änderungen, die nur offline vorliegen, heruntergeladene Medien und externe Kalenderkopien sind separat zu behandeln. |

## Konsistente Sicherung anlegen

1. Verwende den geprüften Softwarestand der laufenden App. Installiere
   Node 24, die festgelegten Pakete und die PostgreSQL-17-Werkzeuge
   `pg_dump`, `pg_dumpall` und `pg_restore` in einem passenden, aktuellen
   Versionsstand für den 17er-Server. Setze die [Variablen für den Verwaltungsrechner](../configuration/ENVIRONMENT.de.md#nur-auf-dem-verwaltungsrechner).
   Prüfe `pnpm setup:check` und `pnpm db:verify`. Verwende beim Hosting
   die direkte Verbindung oder den Sitzungspooler auf Port 5432 mit
   geprüfter TLS-Verbindung.
2. Wähle einen **absoluten, privaten Pfad außerhalb der Arbeitskopie auf
   einem verschlüsselten Laufwerk**. Das Skript verschlüsselt nicht.
   Schränke zuerst die Zugriffsrechte auf das übergeordnete Verzeichnis
   ein, auch unter Windows. Kalkuliere Platz für Datenbank, unkomprimierte
   Dateien, eine unabhängige Kopie und die Wiederherstellung. Prüfe die
   Übertragungskosten.
3. Ersetze `PROJECT_REF` durch die genaue Projektreferenz und alle Pfade
   durch absolute Pfade. Verwende für eine lokale Übung `local` anstelle
   von `PROJECT_REF` mit dem laufenden lokalen Projekt und seiner eigenen
   `.env.local`. Der Probelauf zeigt Ziel und Speicherort. Er prüft noch
   nicht alle Zugriffsrechte.

   ```sh
   pnpm db:backup -- --project PROJECT_REF --output "/private/backups" --dry-run
   ```

4. Vergleiche Host, Port und Storage-Adresse mit dem Projekt. Folge dem
   [Wartungsfenster](MAINTENANCE.de.md#wartungsfenster-mit-schreibsperre).
   Unterbinde auch Änderungen über Auth, laufende Uploads, alte Deployments,
   Zeitpläne und privilegierte Aufgaben. Datenbank, Rollen und Storage
   werden getrennt gelesen. Schreibzugriffe gefährden die Konsistenz.

   ```sh
   pnpm db:backup -- --project PROJECT_REF --output "/private/backups"
   ```

5. Nach erfolgreicher Prüfung des Exports mit `pg_restore` und vollständigem
   Download wird das einmalige `.partial`-Verzeichnis umbenannt. Schütze
   unvollständige Ordner, kläre die Ursache und erstelle eine neue Sicherung.
   Mit `--skip-storage` fehlt der Dateispeicher. Ein solcher Export benötigt
   bei der Prüfung `--allow-database-only` und eignet sich nicht für die
   folgenden Wiederherstellungswerkzeuge.

## Prüfen und verwahren

Setze für `/private/backups/ARCHIVE` das ausgegebene **fertige
Unterverzeichnis** ein. Vergleiche Zeitpunkt, Quelle, die drei Bucket-Namen,
Dateizahl und Gesamtgröße mit dem Original. Die Datenbankabfrage
`select bucket_id, count(*) from storage.objects group by bucket_id` liefert
die Anzahl pro Bucket. Kläre Abweichungen vor der Freigabe.

```sh
pnpm db:verify-backup -- --archive "/private/backups/ARCHIVE"
```

Sichere die ausgegebene SHA-256-Prüfsumme des Manifests in Kleinbuchstaben
getrennt mit Version, Zeitpunkt, Ort und Datum der letzten Übung. Eine
gemeinsam mit dem Archiv veränderte Prüfsumme kann dessen Herkunft nicht
bestätigen. Kopiere die Sicherung an einen zweiten verschlüsselten Ort und
prüfe sie dort mit der ursprünglichen Prüfsumme anstelle von `DIGEST`.
Aktiviere pausierte Dienste wieder, sobald es sicher ist. Hänge weder
Archiv noch SQL, Manifest oder private Protokolle an eine Fehlermeldung an.

```sh
pnpm db:verify-backup -- --archive "/private/backups/ARCHIVE" --manifest-sha256 DIGEST
```

## Datenbank und Benutzerkonten wiederherstellen

Erhalte das ursprüngliche Projekt. Sichere möglichst auch den aktuellen
Zustand. Wähle einen Stand vor dem Vorfall. Unterbinde Schreibzugriffe.
Leite E-Mails in ein kontrolliertes Testpostfach. Schalte externe Zustellung
und Bereinigung im Wiederherstellungsprojekt ab. Verwende nur
vertrauenswürdige Archive. Eine [PostgreSQL-Wiederherstellung](https://www.postgresql.org/docs/17/app-pgrestore.html)
kann Code der ursprünglichen Datenbank ausführen.

**Über den Anbieter.** Nutze möglichst ein neues Projekt aus einem
unterstützten Sicherungsstand. Prüfe die [Wiederherstellungsoptionen](https://supabase.com/docs/guides/platform/backups)
und die [Migrationsanleitung von Supabase](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).
Wähle die Anleitung für das tatsächliche Format. Die SQL-Dateien der
Supabase CLI und das Archiv dieses Werkzeugs brauchen unterschiedliche
Lesewerkzeuge. Prüfe Migrationshistorie, Auth-Trigger, Rollen, Rechte,
Storage-Richtlinien und Zeitpläne separat. Bei bereits vorhandenen
Objektzeilen brauchst du einen unterstützten Dateitransfer oder Abgleich
durch den Anbieter. Kombiniere dieses Verfahren nicht mit dem Import in
leere Buckets. Bearbeite `storage.objects` nie direkt.

**Gezielt aus dem eigenen Archiv.** Lass eine PostgreSQL-Fachkraft ein
passendes isoliertes Supabase-Projekt vorbereiten. Wende auf dem leeren
Projekt [dieselben Migrationen](../installation/SUPABASE.de.md) an. Prüfe
`pnpm db:verify -- --empty`. Lass die App geschlossen und überspringe die
Einrichtung des ersten Inhaberkontos. Erstelle mit der geschützten
Originalprüfsumme anstelle von `DIGEST` eine neue private Auswahlliste
und eine neue SQL-Datei zur Prüfung. Diese Datei enthält personenbezogene
Daten. Nutze ein Verzeichnis mit eingeschränkten Rechten.

```sh
pnpm db:restore-plan -- --archive "/private/backups/ARCHIVE" --manifest-sha256 DIGEST --output "/private/recovery/data.list"
pg_restore --data-only --no-owner --no-acl --use-list "/private/recovery/data.list" --file "/private/recovery/review.sql" "/private/backups/ARCHIVE/database.dump"
```

Beide Befehle arbeiten ohne Datenbankverbindung. Die Liste enthält die 60
Anwendungstabellen, `auth.users`, `auth.identities` und die Sequenz für
Bereinigungsereignisse. Sitzungen, Schemadefinitionen des Anbieters, Rollen,
Buckets und Objektmetadaten bleiben außen vor. Die Liste garantiert keine
Spaltenkompatibilität und stellt keine zusätzlichen Authentifizierungsfaktoren
wieder her.

1. Vergleiche Versionen, Spalten, Auth-Schema und Migrationshistorie. Prüfe
   die COPY-Anweisungen und die Sequenz. Spiele weder die gesamte SQL-Datei
   noch `roles.sql` ungeprüft in ein verwaltetes Projekt ein.
2. Plane mit der Fachkraft und dem Anbieter einen **reinen Datenimport in
   einer Transaktion**. Erhalte die UUIDs. Gleiche die drei vorgegebenen
   Einzelzeilen in `public.choir`, `public.organization_settings` und
   `private.storage_historical_migration_gate` mit ihren archivierten
   Fassungen ab. Berücksichtige zyklische Fremdschlüssel und Auth-Trigger.
   Verwende ein vom Anbieter unterstütztes Verfahren. Deaktiviere weder
   RLS noch globale Trigger und erweitere keine API-Rechte für den Import.
3. Prüfe vor dem Commit alle Fremdschlüssel, Inhaberrolle, Mitgliedschaften,
   Profile, Auth-Identitäten, Sequenzstand und Zeilenzahlen. Rolle bei
   Abweichungen die Transaktion zurück. Nutze bei fehlenden Rechten die
   Wiederherstellung durch den Anbieter. Die Ausführung des Imports liegt
   bei der Datenbankverwaltung. Bewahre die geschützten Prüfdateien nur
   so lange wie nötig auf.

## Dateien in ein neues Projekt übernehmen

Nutze eine **separate Arbeitskopie mit ausschließlicher Zielkonfiguration**.
Setze die neuen API-Schlüssel, Datenbank-URI, Website-Adresse und erwartete
Projektreferenz. Stelle den ursprünglichen Kalenderschlüssel sicher wieder
her. Die drei Buckets müssen mit den ursprünglichen Richtlinien und
Grenzen eingerichtet und leer sein. Bestätige unabhängig die Quelle der
Sicherung und setze alte und neue Projektreferenz ein. Diese Befehle
schreiben nichts in das Projekt.

```sh
pnpm setup:check
pnpm db:verify
pnpm db:restore-storage -- --archive "/private/backups/ARCHIVE" --manifest-sha256 DIGEST --source OLD_REF --project NEW_REF
```

Vergleiche Ziel und Dateizahlen. Wiederhole erst dann den letzten Befehl
mit `--apply-to-new-project`. Das Skript lädt die Dateien an den ursprünglichen
Pfaden hoch, überschreibt nichts, liest jede Datei zurück und vergleicht
Größe und SHA-256. Wiederhole nach einem Abbruch zuerst den Probelauf mit
`--resume`. Vorhandene Dateien müssen exakt übereinstimmen. Ergänze erst
dann wieder den Schalter für die Ausführung. Zusätzliche oder abweichende
Dateien stoppen den Lauf. Lokale Tests erfordern zwei unterschiedliche
lokale API-Ports und jeweils `local` anstelle der Projektreferenzen.

Objekt-IDs, Eigentümerangaben, Cache-Einstellungen und Zeitstempel können
sich ändern. Das Werkzeug erhält Inhalte und MIME-Typen und unterstützt
bis zu 100 MiB pro Datei innerhalb der Bucket- und Tarifgrenzen. Es nutzt
[Standard-Uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads).
Bei wiederholten Abbrüchen großer Übertragungen nutze den unterstützten
oder fortsetzbaren Transfer des Anbieters. Prüfe danach Inhalte und Zugriffe.

## Vor der Freigabe

- Bestätige den Softwarestand und die ursprünglichen Zeitpläne. Führe
  `pnpm db:verify` aus. Vergleiche Mitglieder- und Dateizahlen. Suche
  fehlende Dateien und ungültige Verweise. Prüfe geschützte Dateien mit
  einem berechtigten und einem unberechtigten Konto sowie abgemeldet.
- Richte [Auth](../installation/EMAIL.de.md), [Hosting](../installation/VERCEL.de.md)
  und die [Betreiberkonfiguration](../configuration/ENVIRONMENT.de.md) ein.
  Widerrufe alte Sitzungen, ersetze offengelegte Geheimnisse, prüfe offene
  Einladungen und teste die Anmeldung als Owner und Mitglied. Prüfe die
  Löschwarteschlangen vor Aktivierung externer Aufgaben. Verhindere den
  erneuten Versand alter Nachrichten.
- Prüfe Logo, Noten, Aufnahmen, Stimmenmixer, Kalender-Abos, eine umkehrbare
  Änderung, PWA-Update und eine neue Sicherung. Schalte erst nach Abnahme
  um. Lass das frühere System schreibgeschützt. Dokumentiere Datenverlust
  und Dauer der Wiederherstellung und informiere Betroffene bei Bedarf.
