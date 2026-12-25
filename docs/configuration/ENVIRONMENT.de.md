# Konfiguration

[English](ENVIRONMENT.md) · [Installation](../installation/SELF_HOSTING.de.md) · [Wartungsaufgaben](../operations/MAINTENANCE.de.md)

Nutze für jede Umgebung eine eigene Arbeitskopie und eigene Schlüssel.
Für ein gehostetes Projekt kopierst du [.env.example](../../.env.example)
nach `.env.local`. Lokal führst du zunächst `pnpm db:start` und dann
`pnpm setup:local` aus. Der zweite Befehl erzeugt die Datei und schützt
eine vorhandene Konfiguration vor dem Überschreiben.

## Webanwendung

Die lokale Konfiguration liegt im Stammverzeichnis der Arbeitskopie. Trage
die Werte für die Website bei Vercel einzeln in **Production** ein. Lade
keine Konfigurationsdateien hoch. Build und laufende Anwendung brauchen
dieselben Werte. **Jede Änderung dieser Einstellungen erfordert ein neues
Deployment** bzw. lokal einen Neustart. Next bettet `NEXT_PUBLIC_`-Werte
in den Browsercode ein. Angaben zum Betreiber werden öffentlich angezeigt.
Ersetze Platzhalter in spitzen Klammern durch die beschriebenen Werte.

`pnpm setup:check` prüft Format und Projektzuordnung ohne Netzwerkzugriff.
Für die Datenbank verwendest du zusätzlich `pnpm db:verify`. Fehlende
Pflichtwerte verhindern die Prüfung, den Start im Entwicklungsmodus und
den Produktionsbuild. Gib Geheimnisse nie als Befehlsargument, in
Protokollen oder Fehlermeldungen weiter. Variablen der Shell haben Vorrang.
Die Prüfung lädt die Next-Produktionskonfiguration. Halte andere
`.env*`-Dateien aus dieser Arbeitskopie heraus.

| Variable | Pflicht und Sichtbarkeit | Herkunft, Beispiel und Wirkung |
|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | Pflicht, öffentlich | Dauerhafte Vercel-Adresse oder eigene Domain, z. B. `https://chor.example.org`. Ohne Pfad. Grundlage für Auth-Links und Kalenderabos. HTTP ist nur lokal möglich, z. B. `http://localhost:3000`. |
| `NEXT_PUBLIC_SUPABASE_URL` | Pflicht, öffentlich | Standard-Projektadresse aus Supabase, z. B. `https://yourprojectreference.supabase.co`. Die Beispielkennung wird absichtlich abgelehnt. Lokal übernimmt die CLI die Adresse. |
| `EXPECTED_SUPABASE_PROJECT_REF` | Für Hosting Pflicht, serverseitige Kennung | Die Projektkennung aus Supabase besteht aus 20 Kleinbuchstaben oder Ziffern. Lokal gilt `local`. Bei falscher oder fehlender Kennung stoppt der Server den Zugriff auf das gehostete Projekt. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Pflicht, sofern kein älterer Schlüssel verwendet wird, öffentlich | Veröffentlichbarer Schlüssel aus Supabase API Keys, `sb_publishable_<Wert>`. Auth und Zeilenrichtlinien regeln den Zugriff einzelner Mitglieder. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Ältere Alternative, öffentlich | `anon`-JWT desselben Projekts. Entferne in diesem Fall die komplette Zeile für den Publishable Key. Niemals einen privilegierten Schlüssel verwenden. Bei Neuinstallationen weglassen. |
| `SUPABASE_SERVICE_ROLE_KEY` | Pflicht, **Servergeheimnis** | Geheimer Schlüssel `sb_secret_<Wert>` aus Supabase API Keys oder älteres `service_role`-JWT für privilegierte Vorgänge. Niemals mit `NEXT_PUBLIC_` kennzeichnen. |
| `CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY` | Pflicht, erzeugtes **Servergeheimnis** | `pnpm setup:key` ergänzt 32 Zufallsbytes in Standard-Base64 in `.env.local`, ohne den Wert auszugeben. Entferne vorher leere Zuweisungen. Die lokale Einrichtung erzeugt den Wert selbst. Bei Updates beibehalten und mit der Datenbank wiederherstellen. Geht er verloren, lassen sich bestehende verschlüsselte Abo-Geheimnisse nicht mehr lesen. |
| `SUPABASE_URL` | Optionale Serveradresse | Standard ist die öffentliche Projektadresse. Beide Angaben müssen dasselbe Projekt bezeichnen. Ohne Pfad angeben. Der gehostete Storage-Wartungsprozess verlangt diese Variable ausdrücklich. |

Siehe [Supabase-API-Schlüssel](https://supabase.com/docs/guides/api/api-keys)
und [Vercel-Umgebungsvariablen](https://vercel.com/docs/environment-variables).
Für die Einrichtung verwendest du zusätzlich die folgenden lokalen Zugangsdaten.

## Optionale Einstellungen der Anwendung

Alle Werte in dieser Tabelle legt der Betreiber fest.

| Variable | Beispiel | Verhalten ohne Angabe |
|---|---|---|
| `OPERATOR_NAME` | Öffentlich, `Beispielchor` | Das Impressum weist auf die fehlende Angabe hin. Den angezeigten Chornamen stellst du getrennt in der Anwendung ein. |
| `OPERATOR_ADDRESS` | Öffentlich, `"Beispielweg 1\nBeispielstadt"` | Bleibt leer. Falls passend, ein eigenes Impressum verlinken. |
| `OPERATOR_CONTACT_EMAIL` | Öffentlich, `kontakt@example.org` | Zeigt einen Hinweis. Diese Adresse steuert keinen Mailversand. |
| `OPERATOR_LEGAL_URL` | Öffentlich, `https://chor.example.org/impressum` | Kein Zusatzlink. HTTPS ohne Zugangsdaten, Abfrage oder Fragment verwenden. |
| `OPERATOR_PRIVACY_URL` | Öffentlich, `https://chor.example.org/datenschutz` | Kein Zusatzlink. Gleiche URL-Regeln. Eigene Datenschutzhinweise vor dem Einladen prüfen. |
| `CHOIR_INVITATION_EXPIRY_HOURS` | Serverseitig, `24` | 24 Stunden für neue Choreinladungen. Erlaubt sind 1–168 ganze Stunden. Die Gültigkeit der Auth-Links in Supabase ist davon unabhängig. |
| `MUSICXML_PLAYBACK_ROLLOUT` | Serverseitig, `general` oder `disabled` | `general`. Die Wiedergabe muss zusätzlich für die Datei aktiviert sein. |
| `MUSICXML_SCORE_FOLLOWING_ROLLOUT` | Serverseitig, `general`, `admin_preview` oder `disabled` | `general`. Die Vorschau beschränkt das Mitlesen auf die Administration. |
| `CHOIRSPACE_WRITE_FREEZE` | Serverseitig, `1` für Wartungsarbeiten | Ohne Angabe oder mit `0` läuft der Normalbetrieb. `1` sperrt gewöhnliche Schreibzugriffe über die App und die Ersteinrichtung. Externe Clients, Anbieterzugriffe und Cron-Aufträge laufen weiter. |

Eine Warnung wegen unvollständiger Betreiberangaben verhindert lokale
Tests nicht. Prüfe vor dem Start, welche Informationen dein Chor benötigt.

## Nur auf dem Verwaltungsrechner

Verwende eine private `.env.setup` neben `.env.local` oder übergib die
Werte für den jeweiligen Befehl über einen Passwortmanager. Nach Änderungen
genügt ein erneuter Aufruf. Diese Werte gehören weder in Vercel noch in
Git-URLs oder npm-Skripte.

| Variable | Herkunft und Beispiel | Einsatz und Standard |
|---|---|---|
| `CHOIRSPACE_SETUP_DATABASE_URL` | **Geheimnis**. URI aus Supabase Connect, direkt oder über den Sitzungspooler, mit prozentcodiertem Datenbankpasswort. Siehe [Supabase](../installation/SUPABASE.de.md). | Pflicht für `db:verify`, `setup:owner`, `db:backup` und `db:restore-storage` bei Hosting. Ohne Abfrage oder Fragment. Lokal wird die zugehörige CLI-Instanz verwendet. |
| `CHOIRSPACE_DB_CA_FILE` | Privater Pfad zum CA-Zertifikat des Projekts, z. B. `/privat/supabase-ca.crt` | Optional, sofern die Zertifikatsprüfung funktioniert. Einrichtung über Node, Sicherung über libpq. Bei Bedarf Zertifikat für direkte TLS-Verbindungen angeben. |
| `SUPABASE_BACKUP_DIR` | Privater absoluter Pfad auf einem verschlüsselten Laufwerk, z. B. `/privat/chorsicherungen` | Pflicht für `db:backup` ohne `--output`. Muss außerhalb der Arbeitskopie liegen. |
| `SUPABASE_BACKUP_PG_BIN` | Vertrauenswürdiges Verzeichnis der PostgreSQL-17-Werkzeuge, z. B. `/usr/lib/postgresql/17/bin` | Optional, sonst PATH. Auch für die Tests in der Shell verwendbar. |
| `SUPABASE_ACCESS_TOKEN` und `SUPABASE_DB_PASSWORD` | **Geheimnisse** aus dem Betreiberkonto bzw. Projekt. Nutze interaktiv die Anmeldung und Passwortabfrage der CLI. | Optional für vertrauenswürdige CLI-Aufrufe ohne Interaktion. Die CLI lädt `.env.setup` nicht automatisch. Nie an die App übergeben. |
| `SUPABASE_PREFLIGHT_MEMBER_ACCESS_TOKEN` und `SUPABASE_PREFLIGHT_ADMIN_ACCESS_TOKEN` | **Geheimnisse**, kurzlebige Auth-Sitzungen von zwei synthetischen Konten eines getrennten gehosteten Testsystems. | Nur für die vollständige optionale Prüfung `preflight:musicxml-release` erforderlich. Direkt im geschützten Prozess setzen und danach entfernen. Ohne diese Angaben stoppt die Prüfung. |

Entferne vor einer Sicherung die Umgebungsvariablen `PGHOSTADDR`,
`PGPORT` und `PGSERVICE`. Der Befehl lehnt solche abweichenden Angaben
ab. Er setzt `PGPASSWORD` intern für den Unterprozess. Übergebe das
Datenbankpasswort nie als Befehlsargument.

## Getrennter Wartungsrechner

Es läuft standardmäßig kein externer Dienst. Die folgenden Werte gehören
**ausschließlich in die Umgebung des jeweiligen Wartungsprozesses**.
Ein erneuter Aufruf übernimmt Änderungen ohne App-Deployment. Beide
gehosteten Prozesse benötigen außerdem den geheimen Serverschlüssel,
`SUPABASE_URL` und `EXPECTED_SUPABASE_PROJECT_REF`. Der Auth-Prozess kann
ersatzweise `NEXT_PUBLIC_SUPABASE_URL` verwenden. Gib die Werte nicht an
Pull Requests weiter. Lies zuerst die [Wartungsanleitung](../operations/MAINTENANCE.de.md).

| Variable | Beispiel oder Standard | Wirkung und Herkunft |
|---|---|---|
| `CHOIRSPACE_WORKER_PROJECT_REF` | Dieselbe Projektkennung, getrennt hinterlegt | Pflicht. Der Betreiber bestätigt das Ziel auf dem Wartungsrechner unabhängig. Kein Standardwert. |
| `GLOBAL_AUTH_IDENTITY_DELETION_ENABLED` | `false` | Nur der exakte Wert `true` zusammen mit `--execute` erlaubt die Bearbeitung der Warteschlange. Der Testlauf braucht keine Freigabe. |
| `GLOBAL_AUTH_IDENTITY_DELETION_BATCH_SIZE` | `15` | Optionale positive Ganzzahl, höchstens 25. `--limit=N` kann die Menge verkleinern. |
| `STORAGE_JANITOR_MODE` | `dry-run` | Für die gehostete Storage-Wartung erforderlich. Der Betreiber legt `dry-run`, `observe` oder `delete` fest. Der Befehl wählt den Modus zusätzlich und liest standardmäßig nur. |
| `STORAGE_JANITOR_DELETE_ENABLED` | `false` | Explizit setzen. Nur `true` in Verbindung mit beiden Löschmodi erlaubt das Löschen. |
| `STORAGE_JANITOR_BATCH_SIZE` | `25` | Optional, 1–50. |
| `STORAGE_JANITOR_CLEANUP_DELAY_MINUTES` | `15` | Optionale Wartezeit, 15–10080. |
| `STORAGE_JANITOR_RESERVATION_GRACE_HOURS` | `24` | Optionale Schonfrist, 24–720. |
| `STORAGE_JANITOR_UNBOUND_MINIMUM_AGE_DAYS` | `30` | Optionales Mindestalter, 30–365. Unbekannte Dateien blockieren die Bereinigung weiterhin. |
| `STORAGE_JANITOR_UNBOUND_REOBSERVATION_HOURS` | `24` | Optionale Frist bis zur erneuten Beobachtung, 24–720. |

## Build und Tests

Nur die erste Zeile ist eine manuelle Vercel-Einstellung der empfohlenen
Installation. Testpasswörter und lokale Zugangsdaten bleiben vertraulich.

| Variable | Herkunft und Verwendung |
|---|---|
| `ENABLE_EXPERIMENTAL_COREPACK` | Vercel-Buildwert `1` für die in `package.json` festgelegte pnpm-Version. Sonst kann die Plattform eine andere Version erkennen. Anschließend neu bereitstellen. |
| `NODE_ENV`, `PORT` | Next legt Entwicklung oder Produktion fest. Lokal standardmäßig `3000`. Bei Änderung Server neu starten, öffentliche Adresse und Auth-Weiterleitungen abgleichen. |
| `VERCEL`, `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL` | Automatische Vercel-Angaben. Lokal weglassen. Vorschauen können ihre eigene Adresse für Links verwenden. Die Ersteinrichtung ist dort gesperrt. Die öffentliche Adresse bleibt Pflicht. Vorschauen nur mit eigenen Testprojekten und synthetischen Daten betreiben. |
| `VERCEL_GIT_COMMIT_SHA` | Vercel-Kennung der Version für den Service-Worker-Cache. Lokal wird `.next/BUILD_ID` verwendet. Erneuter Build zum Ändern. |
| `NEXT_TELEMETRY_DISABLED` | `1` schaltet die optionale Telemetrie der Next-Werkzeuge ab. Die App bindet keinen Analysedienst ein. |
| `SUPABASE_DB_CONTAINER`, `PDF_ANNOTATIONS_DB_CONTAINER`, `OFFLINE_MEDIA_SUPABASE_WORKDIR` | Lokale Containernamen und CLI-Verzeichnis des isolierten Testlaufs. Nicht selbst setzen. Einzelne Lese- und Transaktionstests verwenden sonst `choirspace-local`. Für Testdaten wird ein erzeugtes Testprojekt verlangt. |
| `OFFLINE_MEDIA_E2E_PORT`, `CONCERT_MODE_E2E_PORT`, `MUSICXML_BROWSER_PORT` | Optionale lokale Testports, standardmäßig `3199`, `3198` und `3201`. Die mitgelieferten Auth-Weiterleitungen setzen die Standardports voraus. |
| `OFFLINE_MEDIA_E2E_BASE_URL`, `MUSICXML_BROWSER_BASE_URL` | Lokale Testadressen. Die erste setzt der Testlauf. Die zweite kann auf einen laufenden lokalen Entwicklungsserver verweisen. |
| `CHOIRSPACE_E2E_OWNER`, `CHOIRSPACE_E2E_MEMBER`, `CHOIRSPACE_E2E_PRIVACY` | **Testgeheimnisse**, vom Testlauf erzeugt und an Unterprozesse übergeben. Nicht selbst setzen. |
| `GLOBAL_AUTH_IDENTITY_DELETION_TEST_MODE` | Nur für Tests. `true` erlaubt ausschließlich eine lokale Adresse. Sonst weglassen. |
| `MEASURE_ENTRY_TEST_DATABASE`, `AUDIT_STORAGE_DEBUG` | Optionale lokale Testdatenbank und Diagnoseausgabe. Ohne Angabe gelten die üblichen Migrationsprüfungen und Ausgaben. Diagnosedaten privat halten. |
| `SUPABASE_BACKUP_INTEGRATION` | `1` aktiviert den Test mit einem temporären PostgreSQL-Server und Wiederherstellung. Sonst wird dieser Test als übersprungen gemeldet. |

Teile die Statusausgabe der CLI nicht. Sie enthält lokale Zugangsdaten.
SMTP-Zugangsdaten gehören zu Supabase Auth. Die Webanwendung benötigt
weder einen eigenen SMTP-Zugang noch VAPID-, Analyse- oder Abrechnungsschlüssel.
Siehe [Architektur und Netzwerk](../development/ARCHITECTURE.md).
