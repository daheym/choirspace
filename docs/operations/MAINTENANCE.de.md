# Laufender Betrieb

[English](MAINTENANCE.md) · [Aktualisieren](UPDATING.de.md) · [Sicherungen](BACKUP_RESTORE.de.md)

Hinterlege die Anleitung zur Wiederherstellung bei zwei vertrauenswürdigen Personen. Sichere
Anbieterkonten mit Mehrfaktor-Authentifizierung und beschränke den Zugriff
auf Sicherungsschlüssel. Entziehe ausscheidenden Personen die Berechtigungen.
Der Chor muss auch bei einem Wechsel der Zuständigen die Kontrolle über
Domain, E-Mail, Repository, Datenbank und Website behalten.

## Monatliche Prüfung

- Prüfe Inhaberrolle, Admins, offene Einladungen, Gastfristen und gesperrte
  Konten. Halte immer ein aktives Inhaberkonto vor. Teste nach Änderungen
  Anmeldung, Passwortzurücksetzung und Zugriff auf eine geschützte Datei
  mit einem eigenen Testkonto.
- Kontrolliere Zustellfehler, abgelehnte Anmeldungen, Datenbankgröße,
  Speicherplatz, Übertragungsvolumen, Laufzeiten, E-Mail- und Tarifgrenzen.
  Beachte die Hinweise zur [Nutzung von Supabase](https://supabase.com/docs/guides/platform/manage-your-usage)
  und die [Grenzen von Vercel](https://vercel.com/docs/limits).
  Prüfe die Kosten vor jeder Erhöhung. Wiederholte Mediendownloads können
  einen Großteil des ausgehenden Datenverkehrs ausmachen.
- Prüfe das Alter der letzten verifizierten Sicherung einschließlich aller
  Dateien. Übe die Wiederherstellung in einem eigenen Projekt. Prüfe
  Sicherheitsupdates und halte Git-Stand und Migrationsversionen fest.
- Prüfe Kontaktangaben, Aufbewahrungsfristen und Nutzungsrechte für Noten
  und Aufnahmen. Erkläre den Mitgliedern, wie sie lokale Kopien auf gemeinsam
  genutzten Geräten entfernen.

## Geplante Datenbankaufgaben

Die erste Migration richtet drei Aufträge über pg_cron ein. Prüfe im eigenen
Projekt Zeitplan und letzten Lauf. Teile keine Protokolle mit Zugangsdaten.

```sql
select j.jobname, j.schedule, j.active, last_run.status, last_run.end_time
from cron.job j
left join lateral (
  select status, end_time from cron.job_run_details
  where jobid = j.jobid order by start_time desc limit 1
) last_run on true
where j.jobname in ('cleanup-member-resource-activity',
  'reconcile-orphaned-auth-identities', 'practice-assignment-retention-cleanup');
```

| Auftrag | Zeit in der Zeitzone des Planers | Wirkung |
|---|---|---|
| `cleanup-member-resource-activity` | täglich 01:00 | Entfernt Aktivitätsdaten, deren letzter Zugriff mehr als 30 Tage zurückliegt. Gespeicherte Erledigungen von Aufgaben bleiben erhalten. |
| `reconcile-orphaned-auth-identities` | täglich 02:00 | Merkt Identitäten zur Prüfung vor. Die Prüfung allein löscht kein Konto. |
| `practice-assignment-retention-cleanup` | stündlich zur Minute 35 | Löscht bei eingerichteter Löschfrist je Ensemble bis zu 1.000 abgelaufene Aufgaben je Lauf einschließlich inaktiver Aufgaben samt Aktivitäten und gespeicherten Erledigungen. Stücke und Dateien bleiben erhalten. |

Untersuche wiederholte Fehler, lange Laufzeiten und unerwartetes Wachstum.
Prüfe vor Wiederholungen die Berechtigungen und die Migrationshistorie.
Verhindere parallele Ausführungen. Die [Cron-Anleitung](https://supabase.com/docs/guides/cron)
beschreibt die Überwachung. Die CI startet keine externen Wartungsaufgaben.

Für zurückgezogene Einladungen gibt es die Datenbankfunktion
`private.redact_cancelled_invitation_pii(interval)` mit einer Standardfrist
von 30 Tagen. Sie entfernt Empfängerdaten aus betroffenen Einladungen.
Sie läuft nur auf Anforderung. Prüfe vor dem Aufruf Fristen, Sicherung und
Funktionsdefinition.

## Optionale externe Bereinigung

Ohne externe Bereinigung können Konten in der Warteschlange bleiben und
ungenutzte Dateien weiter Kosten verursachen. Kläre vor der Aufnahme von
Mitgliedern den Umgang mit Löschanträgen und Aufbewahrungsfristen.

1. Übe mit Testdaten in einem getrennten Projekt. Verwende einen geschützten
   Wartungsrechner mit derselben Version, Node 24, den festgelegten Paketen
   und der [Konfiguration für Wartungsaufgaben](../configuration/ENVIRONMENT.de.md#getrennter-wartungsrechner).
   Übergib Serverschlüssel, URL, erwartete Referenz und die getrennt geprüfte
   `CHOIRSPACE_WORKER_PROJECT_REF` im Prozess. Verlasse dich hier nicht auf
   dotenv. Lass die Löschschalter auf `false` und setze
   `STORAGE_JANITOR_MODE=dry-run`. Diese Befehle lesen das gewählte Projekt.

   ```sh
   node scripts/run-global-auth-identity-deletion-remote.mjs --dry-run
   node scripts/run-storage-janitor-remote.mjs --mode dry-run
   ```

2. Prüfe Summen, Fehler, Projektreferenz und fehlende Verweise. Brich bei
   Unklarheiten ab. Die Prüfung des Dateispeichers stoppt bei unbekannten
   oder unvollständigen Daten. Halte die Obergrenzen von 10.000 Objekten,
   Verzeichnissen bzw. Verweisen ein. Mit `STORAGE_JANITOR_MODE=observe`
   und `--mode observe` kann der Prozess Beobachtungsdaten schreiben.
3. Prüfe vor jeder Freigabe Sicherungen, Fristen und Zuständigkeit. Für
   **einen begrenzten Auth-Löschlauf** setze
   `GLOBAL_AUTH_IDENTITY_DELETION_ENABLED=true` und ersetze `--dry-run`
   durch `--execute --limit=1`. Die Aufgabe übernimmt und prüft den
   Kandidaten erneut. Eine Löschung kann den Zugang dauerhaft entziehen.
4. Für **eine Dateibereinigung** setze `STORAGE_JANITOR_MODE=delete`,
   `STORAGE_JANITOR_DELETE_ENABLED=true` und `STORAGE_JANITOR_BATCH_SIZE=1`.
   Fordere `--mode delete` an. Nur bekannte, zur Bereinigung freigegebene
   Objekte kommen infrage. Die Beobachtung einer verwaisten Datei allein
   gibt sie nie zum Löschen frei.
5. Deaktiviere die Schalter anschließend. Für regelmäßige Läufe brauchst
   du einen geschützten Zeitplan ohne Überschneidungen, Fehleralarme und
   eine Kontrolle der Wartezeit. Schütze die Ergebnisse. Pausiere während
   Sicherungen und Updates. Prüfe Konto- und Dateilöschung getrennt. Ein
   erfolgreicher Datenbanklauf bestätigt keine externe Löschung.

## Wartungsfenster mit Schreibsperre

1. Informiere die Mitglieder. Pausiere die externen Aufgaben und andere
   Änderungen. Prüfe eine aktuelle Sicherung. Setze in der betroffenen
   Umgebung `CHOIRSPACE_WRITE_FREEZE=1` und stelle neu bereit. Prüfe den
   Hinweis, abgewiesene Schreibzugriffe und gesperrte Anmeldung in einer
   neuen Sitzung. Lass die Sperre auch bei einem Versionswechsel aktiv.
2. Prüfe laufende Uploads, Aufgaben und Anfragen. Die App-Sperre erfasst
   weder direkte Supabase-Zugriffe und SQL noch andere Deployments, Cron
   oder privilegierte Skripte. Sperre weitere Zugänge bei Bedarf separat
   und pausiere relevante Zeitpläne für eine konsistente Sicherung.
   Halte den Ausgangszustand fest. Lass RLS eingeschaltet.
3. Warte laufende Vorgänge ab. Beobachte beispielsweise fünf ruhige Minuten
   und prüfe zusätzlich, dass wirklich niemand mehr schreibt. Halte frühere
   Deployments für Schreibzugriffe gesperrt.
4. Führe [Update](UPDATING.de.md) oder [Wiederherstellung](BACKUP_RESTORE.de.md)
   durch. Prüfe Schema, Buckets und lesende Zugriffe. Versetze die Aufträge
   vor `pnpm db:verify` in den ursprünglichen Zustand. Lass die Anwendung
   bei Fehlern bis zur Klärung gesperrt.
5. Stelle die geprüfte Fassung mit `CHOIRSPACE_WRITE_FREEZE=0` bereit.
   Teste Anmeldung, eine umkehrbare Änderung, Wiedergabe, PWA-Neustart und
   Mitgliederzugriff. Starte freigegebene Aufgaben und dokumentiere das Ergebnis.

## Schlüssel, E-Mail und Domain wechseln

Erzeuge Ersatzschlüssel im richtigen Projekt. Ändere nur die nötigen
Verbraucher, baue neu und stelle bereit. Prüfe Anmeldung, Upload und
Kalender und widerrufe die alten Schlüssel. Widerrufe offengelegte Schlüssel
sofort und untersuche mögliche Zugriffe. Aktualisiere Datenbankpasswort
und geschützte Wiederherstellungsunterlagen separat.

Sichere `CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY` mit der Datenbank. Bei Verlust
kann die App bestehende Kalenderadressen nicht mehr anzeigen. Die Links
bleiben gültig. Bei Offenlegung ersetze den Schlüssel, stelle neu bereit
und widerrufe die betroffenen Abos. Lass die Mitglieder neue Links anlegen
und alte Abos aus Kalenderprogrammen entfernen. Plane das auch bei einer
regulären Rotation ein.

Bestätige beim Wechsel des Mailanbieters Absenderdomain, SPF und DKIM.
Prüfe Rückläufer und Versandgrenzen. Ersetze die SMTP-Angaben in Supabase
Auth und teste Einladung, Passwortzurücksetzung und Spamfilter mit einem
eigenen Postfach. Prüfe die [E-Mail-Konfiguration](../installation/EMAIL.de.md).

Prüfe bei einer neuen Domain Inhaberschaft und TLS. Passe Site URL,
Weiterleitungen in Auth, `NEXT_PUBLIC_SITE_URL` und Betreiberlinks an.
Baue neu und teste. Entferne alte Weiterleitungen nach Ablauf offener
Links. Verschicke bei Bedarf neue Einladungen. Mitglieder müssen sich neu
anmelden, Kalender-Abos anpassen, die PWA erneut installieren und Dateien
neu speichern. Lösche alte Browserdaten erst nach Sicherung ausstehender
Änderungen. Behalte die Kontrolle über die frühere Domain, solange noch
alte Links und lokale Kopien genutzt werden.
