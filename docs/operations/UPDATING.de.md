# Installation aktualisieren

[English](UPDATING.md) · [Änderungsprotokoll](../../CHANGELOG.md) · [Sicherung und Wiederherstellung](BACKUP_RESTORE.de.md)

Halte den eingesetzten Git-Commit, die Migrationen, die Anbietereinstellungen
und den Softwarestand jeder Sicherung fest. Lege eigene Prüftermine für
Updates fest. Die Anwendung kontaktiert keinen Update-Server und aktualisiert
sich nicht selbst.

## Neue Version prüfen

Verwende eine saubere Arbeitskopie deines privaten Repositorys. In der
[Installationsanleitung](../installation/SELF_HOSTING.de.md) heißt das
ursprüngliche Repository `upstream` und deine Kopie `origin`. Prüfe beides
mit `git remote -v`. Lass die laufende Installation während der Prüfung
unverändert. Ersetze `NEW_COMMIT` durch den geprüften Commit.

```sh
git status --short
git fetch upstream main
git log --oneline HEAD..upstream/main
git diff --stat HEAD NEW_COMMIT
git diff HEAD NEW_COMMIT -- CHANGELOG.md package.json pnpm-lock.yaml .env.example supabase .github
git switch -c review-choirspace-update
git merge --no-ff --no-commit NEW_COMMIT
```

Beginne ohne lokale Änderungen beim eingesetzten Stand. Löse Konflikte
gezielt oder brich einen laufenden Merge mit `git merge --abort` ab.
Prüfe auch Änderungen an Installationsskripten, Lizenzen und Hinweisen,
Anforderungen der Anbieter, neue Variablen, URLs, Vorlagen und Reihenfolge
von Datenbank- und App-Updates. Behalte Betreiberangaben und Kalenderschlüssel.
Übernimm keine fremden Zugangsdaten. Pflege Logo und Namen in den
Choreinstellungen, Kontaktdaten in der Konfiguration und eigene Anpassungen
in kleinen separaten Commits. Nutze für Schemaänderungen neue datierte
Migrationen.

## Testen und bereitstellen

1. Verwende eine separate [Testinstallation mit Beispieldaten](../development/LOCAL_DEVELOPMENT.de.md).
   Teste Neuinstallation und Update von deiner bisherigen Version. Führe
   im lokalen Testprojekt `pnpm install --frozen-lockfile`, `pnpm db:migrate`,
   `pnpm setup:check`, `pnpm db:verify` und die [Qualitätsprüfungen](../development/TESTING.md)
   der neuen Version aus. Starte den Produktionsbuild. Prüfe die
   [Arbeitsschritte für Owner und Mitglied](../installation/FIRST_OWNER.de.md#probe-mit-testmaterial).
2. Speichere den geprüften Merge als Commit auf einem geschützten Branch.
   Halte produktive Zugangsdaten aus Testumgebungen heraus. Plane ein
   [Wartungsfenster](MAINTENANCE.de.md#wartungsfenster-mit-schreibsperre),
   prüfe die [Wiederherstellbarkeit der Sicherung](BACKUP_RESTORE.de.md)
   und stoppe andere Deployments und Wartungsaufgaben. Ein Push auf den
   Produktionsbranch kann sofort eine Vercel-Bereitstellung auslösen.
3. Bestimme genau eine Person für gehostete Migrationen. Vergleiche
   Supabase Connect, die erwartete Projektreferenz und `supabase/.temp/project-ref`.
   Verwende den [verknüpften Verwaltungsrechner](../installation/SUPABASE.de.md).
   Behalte die beiden ursprünglichen Migrationen. Fünf weitere folgen in
   Zeitreihenfolge bis 20261225000000. Wende nur ausstehende Dateien an.
   Sichere zuerst Datenbank, Objekte und Kalenderschlüssel. Pausiere
   Schreibzugriffe und koordiniere die Aktivitätsbereinigung vor der Übernahme
   der Erledigungen. Bereits gelöschte Angaben lassen sich nicht rekonstruieren.
   Prüfe ältere Audioersetzungen und passe Zeitmarken bei Bedarf neu an.
   Verwende für alte Sicherungen die zum Schema passenden Wiederherstellungswerkzeuge. Ändere nie bereits angewandte Migrationen.

   ```sh
   pnpm run test:db-history
   pnpm exec supabase migration list --linked
   pnpm exec supabase db push --linked --dry-run
   ```

   Vergleiche jede geplante Änderung mit den Versionshinweisen. Der Probelauf
   zeigt die ausstehenden Dateien. Stoppe bei Lücken, geänderter Reihenfolge
   oder unerklärten Versionen. Wende nur die freigegebenen Ergänzungen an.

   ```sh
   pnpm exec supabase db push --linked
   pnpm exec supabase migration list --linked
   pnpm db:verify
   ```

4. Beachte die Kompatibilitätshinweise der Version. Spiele im Regelfall
   rückwärtskompatible Erweiterungen zuerst ein. Entferne alte Strukturen
   erst, wenn ältere Clients und Builds sie nicht mehr brauchen. Plane für
   inkompatible Änderungen eine Ausfallzeit ein. Stelle den geprüften Commit
   mit [passender Konfiguration](../installation/VERCEL.de.md) bereit.
   Prüfe Version, Rechte, Zeitpläne, Buckets und Website-Adresse.
5. Beende die Wartung nach Anleitung. Prüfe Einladung und Passwortvergabe
   mit einem eigenen Testpostfach, Zugriff als Mitglied, Upload, Kalender und
   Stimmenmixer. Verbinde eine zuvor installierte PWA mit dem Netz, warte die
   Synchronisation ab und schließe alle Fenster. Öffne sie erneut online und
   prüfe danach die gespeicherte Musik offline. Dokumentiere das Ergebnis
   und die erste verifizierte Sicherung nach dem Update.

## Fehler beheben

- **Build oder Anwendung.** Stoppe die Freigabe. Passt die vorherige
  Version noch zur Datenbank und Konfiguration, schalte zu ihr zurück oder
  stelle diesen Commit mit geprüften aktuellen Werten neu bereit.
  [Vercel Instant Rollback](https://vercel.com/docs/instant-rollback)
  kann den alten Build mit seinen ursprünglichen Einstellungen ausliefern.
  Prüfe alte Zugangsdaten und Schreibsperre vorab. Datenbank und Dateien
  bleiben dabei unverändert.
- **Migration.** Lass Schreibzugriffe gesperrt. Vergleiche Schema und
  [Migrationshistorie](https://supabase.com/docs/guides/deployment/database-migrations).
  Frühere Dateien können bereits erfolgreich gewesen sein. Finde den ersten
  Fehler und stelle ihn in einer Kopie nach. Prüfe eine vorwärts gerichtete
  Korrektur. Setze niemals eine laufende Datenbank zurück, markiere keine
  fehlende Migration als ausgeführt und lass RLS aktiv. Ist eine sichere
  Korrektur unmöglich, stelle [Datenbank und Dateien desselben Standes](BACKUP_RESTORE.de.md)
  in einem getrennten Projekt wieder her.
- **Endgerät.** Sichere noch nicht übertragene Arbeit. Prüfe [alte Versionen im Cache](TROUBLESHOOTING.de.md),
  bevor du Browserdaten löschen lässt. Informiere Betroffene über Datenverluste.

## Pakete und Schema pflegen

Aktualisiere Abhängigkeiten separat auf einem Prüfbranch. Prüfe Node und
pnpm, Sicherheitshinweise, Versionsänderungen und Installationsskripte.
Aktualisiere feste Versionen und Lockdatei zusammen. Führe `pnpm audit`
aus, erneuere den [Lizenzkatalog](../../THIRD_PARTY_NOTICES.md) und teste
mit einer [Neuinstallation nach Lockdatei](https://pnpm.io/cli/install).
Prüfe Audio, Schriften, Worker, PWA-Caches und native Bibliotheken. Beachte
für neue Migrationen und Tests die [Entwicklungshinweise](../../CONTRIBUTING.md).
