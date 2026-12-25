# Choirspace für einen Chor einrichten

Für nichtkommerziellen Eigenbetrieb und Änderungen gelten die [Lizenzbedingungen](../../LICENSE).
Beachtet die [Nutzungsbeispiele](../../README.de.md#lizenz-und-verwendete-komponenten).
Haltet `public/licenses/` und `public/alphatab/` einschließlich der Quelltexte
öffentlich zugänglich. Für das Hosting gelten die Bedingungen des Anbieters.

[English](SELF_HOSTING.md) · [Überblick](../../README.de.md) · [Fehlersuche](../operations/TROUBLESHOOTING.de.md)

Die Chorleitung kann Mitglieder, Musik und Proben in der App verwalten. Wer
den technischen Betrieb übernimmt, braucht außerdem Zugang zu Quellcode,
Hosting, Datenbank, E-Mail-Versand und Sicherungen. Vereinbart eine Vertretung
und regelt, wie ihr bei einem Wechsel der Verantwortlichen Zugang behaltet.

Verwende pro Installation eine private Codekopie, ein Supabase-Projekt und ein
Vercel-Projekt. Die Administration gilt für alle Ensembles eines Chors. Für
einen unabhängigen zweiten Chor brauchst du eine eigene Installation. Trenne
lokale Tests, Testbetrieb beim Anbieter und Livebetrieb. Nutze zum Testen
eigene Beispieldaten, eigene Testpostfächer und freigegebenes Material.

## 1. Voraussetzungen und Kosten klären

- Lies die [Lizenz](../../LICENSE), die [Hinweise zu Drittanbietern](../../THIRD_PARTY_NOTICES.md)
  und die [Sicherheitshinweise](../../SECURITY.md). Kläre für jedes Logo,
  jede Aufnahme und alle Noten, ob der Chor das Material hochladen, teilen
  und auf den Geräten der Mitglieder speichern darf.
- Prüfe Auftragsverarbeitung, Löschfristen, Zugriffsrechte, Informationen für
  die Mitglieder und Datenstandorte. Wähle die Region vor dem Einspielen von
  Daten. Sichere die Konten bei den Anbietern mit einem zweiten Faktor.
- Schätze den Verbrauch ab. Berücksichtige die Mitgliederzahl, gleichzeitige
  Zugriffe vor Proben, Einzelspuren, Aufnahmen, Downloads pro Gerät, Backups,
  Builds und Einladungen. Wenn 50 Geräte jeweils 30 MB herunterladen, sind
  das rund 1,5 GB. Wiederholungen und neue Dateiversionen kommen hinzu.
- Vercel beschränkt Hobby laut [Nutzungsbedingungen](https://vercel.com/legal/terms)
  auf persönliche oder nichtkommerzielle Nutzung. Prüfe gesondert, ob euer Chor
  oder Verein darunter fällt. Vergleiche die Konditionen von
  [Vercel](https://vercel.com/pricing) und [Supabase](https://supabase.com/pricing)
  zu Datenübertragung, Pausen bei Inaktivität, Backups und Dateigrößen.
  Plane Kosten für SMTP, Sicherungsspeicher, Überwachung und gegebenenfalls
  eine Domain ein. Freikontingente können sich ändern. Richte Kostenwarnungen ein.

Der Betrieb liegt in eurer Verantwortung. Es gibt keinen Hostingdienst,
keine individuelle Installationshilfe und keine garantierten Updates oder
Antwortzeiten.

## 2. Quellcode und Werkzeuge vorbereiten

Installiere Git, eine unterstützte Patchversion von Node.js **24.x** und
**pnpm 11.3.0**. Bei Bedarf installierst du pnpm mit
`npm install --global pnpm@11.3.0`. Der lokale Test braucht Docker mit
Linux-Containern. Für eigene Sicherungen und die Wiederherstellung benötigst
du die PostgreSQL-17-Werkzeuge `pg_dump`, `pg_dumpall` und `pg_restore`.
Arbeite mit einem normalen Benutzerkonto in einem privaten Verzeichnis.

```sh
git clone --branch main --single-branch https://github.com/daheym/choirspace.git choirspace
cd choirspace
git status --short
git rev-parse HEAD
node --version
pnpm --version
pnpm install --frozen-lockfile
```

Lies das [Änderungsprotokoll](../../CHANGELOG.md). Halte den geprüften Commit
fest. Verwende beim Hosting und auf dem Verwaltungsrechner denselben Stand.
Die Lockdatei gehört ins Repository. Übernimm keine alten Zugangsdaten,
Build-Verzeichnisse oder Testdaten.

## 3. Zuerst lokal testen

Folge der [lokalen Installation](../development/LOCAL_DEVELOPMENT.de.md)
in einer frischen Kopie. Sie umfasst eine echte Datenbank, einen lokalen
Mailempfang und den Produktionsbuild. Alle Testmails bleiben lokal. Richte
nach der [Anleitung für das erste Inhaberkonto](FIRST_OWNER.de.md) einen
Testchor ein.

## 4. Gehostete Installation vorbereiten

1. Erstelle in einem eigenen Konto ein **leeres privates** Git-Repository.
   Lass keine Dateien erzeugen und verbinde noch keinen automatischen
   Deployment-Dienst. Verwende einen eigenen sauberen Klon des geprüften
   Commits. Benenne die bisherige Quelle um und füge dein Repository hinzu.
   Ersetze die Platzhalter für Konto und Repository.

   ```sh
   git remote rename origin upstream
   git remote add origin https://github.com/YOUR-ACCOUNT/YOUR-PRIVATE-REPO.git
   git remote -v
   git push -u origin HEAD:main
   ```

   Prüfe Zugriffsrechte, GitHub Actions und Integrationen, die standardmäßig
   alle Repositories sehen. Verlange vor dem Zusammenführen und Bereitstellen
   eine Prüfung. Chordaten und private Dateien gehören nicht in Git.
2. Wähle eine dauerhafte HTTPS-Adresse. Die Produktionsadresse von Vercel
   reicht aus. Steht sie noch nicht fest, nutze das Verfahren für eine
   vorläufige Adresse in der [Vercel-Anleitung](VERCEL.de.md). Versende bis
   zur endgültigen Einrichtung keine Anmeldemails.
3. [Erstelle das Supabase-Projekt und spiele die Migrationen ein](SUPABASE.de.md).
   Prüfe Datenbank, private Buckets, öffentliches Logo, Auth-Trigger und
   geplante Aufgaben. Du brauchst eine direkte Datenbankverbindung oder den
   Session Pooler.
4. [Richte Auth und SMTP ein](EMAIL.de.md). Hinterlege alle drei
   E-Mail-Vorlagen und erlaubten Weiterleitungen. Die öffentliche Registrierung
   bleibt ausgeschaltet.
5. [Stelle die App bei Vercel bereit](VERCEL.de.md). Prüfe Adresse,
   Konfiguration, Zugriffsschutz, Build und Service Worker. Bei einer
   Adressänderung musst du auch die Auth-Einstellungen anpassen. Testbereitstellungen erhalten keinen Zugriff auf die Daten des Livebetriebs.
6. [Lege das erste Inhaberkonto an](FIRST_OWNER.de.md). Setze den Chornamen,
   erstelle ein Ensemble und richte Stimmgruppen ein. Lade ein eigenes
   Testkonto ein. Schließe die folgenden Prüfungen vor dem Start ab.

## 5. Installation beim Anbieter prüfen

Ein lokaler Test kann die Besonderheiten des Hostings nicht abdecken. Nutze
ein eigenes isoliertes Testprojekt und autorisierte Testpostfächer.

- [ ] Der Produktionsbuild unter Node 24 mit `pnpm run build` ist erfolgreich.
      `/login`, `/impressum`, `/datenschutz`, `/sw.js` und
      `/licenses/SOURCES.txt` sind per HTTPS erreichbar. Prüfe Netzwerkanfragen
      und Serverfehler, ohne Cookies, Tokens oder Mitgliederdaten zu kopieren.
- [ ] `pnpm setup:check` und `pnpm db:verify` prüfen dasselbe Ziel erfolgreich.
      Kontrolliere geplante Aufgaben, gesperrte Registrierung und die
      Sichtbarkeit der Buckets auch bei Supabase.
- [ ] Einrichtung, Einladung, erneuter Versand vor Annahme, Anmeldung und
      Passwortwechsel führen zur richtigen Adresse. Öffne mindestens einen
      Link auf einem anderen Gerät. Prüfe Zustellzeit und Spamfilter.
- [ ] Das Inhaberkonto verwaltet den Chor. Das Testmitglied sieht das richtige
      Ensemble und die richtige Stimmgruppe. Abgemeldete Personen und nicht
      berechtigte Mitglieder kommen weder an geschützte Noten noch an
      Verwaltungsfunktionen.
- [ ] Führe die [Probe mit Testmaterial](FIRST_OWNER.de.md#probe-mit-testmaterial)
      durch. Prüfe realistische Dateigrößen, Wiedergabe, Downloads und
      Offlinebetrieb mit den Browsern und Telefonen eures Chors.
- [ ] Eine externe Kalender-App kann den Kalender ohne Anmeldung bei Vercel
      abonnieren. Ein neu erstellter Link macht den alten unbrauchbar.
- [ ] Prüfe [Wartungsaufgaben](../operations/MAINTENANCE.de.md), Warnungen und
      Kosten. Teste [Sicherung und Wiederherstellung](../operations/BACKUP_RESTORE.de.md)
      in einer getrennten Umgebung. Halte die Ergebnisse intern fest.
- [ ] Prüfe rechtliche Angaben, Datenschutz, Musikrechte, Aufbewahrung und
      Zugriffsrechte. Entferne Testkonten und Testmaterial. Wiederhole die
      Initialisierung und Adressprüfung für ein neues Liveprojekt.

Für spätere Änderungen gilt die [Anleitung zum Aktualisieren](../operations/UPDATING.de.md).
Ein weiterer unabhängiger Chor braucht eigene Konten, Zugangsdaten, Speicher
und eine eigene Domain oder Produktionsadresse.
