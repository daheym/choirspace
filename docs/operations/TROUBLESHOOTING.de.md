# Fehler in der Installation beheben

[English](TROUBLESHOOTING.md) · [Installation](../installation/SELF_HOSTING.de.md) · [Wiederherstellung](BACKUP_RESTORE.de.md)

Für Mitglieder und Chor-Admins gibt es [häufige Probleme](../guide/de/troubleshooting.md),
[Offline-Vorbereitung](../guide/de/offline-mode.md) und [Kalender-Abos](../guide/de/calendar-and-events.md).

Prüfe zuerst die tatsächlich laufende Version und verwende auf dem
Verwaltungsrechner denselben Stand. Kläre, ob ein Gerät, ein Konto oder
alle betroffen sind. Notiere nur Handlung, Uhrzeit, Status und bereinigte
Fehlerkategorie. Teile keine E-Mail-Links, Kalenderadressen, Passwörter,
Codes, Cookies, CLI-Statusausgaben, Datenbankadressen, Archive oder
Netzwerkmitschnitte. Beachte für vertrauliche Meldungen die
[Sicherheitshinweise](../../SECURITY.md).

## Build und Konfiguration

- **Installation oder Build scheitert.** Prüfe `node --version` (24.x),
  `pnpm --version` (11.3.0) und Speicherplatz. Führe in einer sauberen
  Arbeitskopie `pnpm install --frozen-lockfile` einschließlich der
  Entwicklungswerkzeuge aus. Behalte die Lockdatei. Prüfe mit
  `pnpm setup:check`, `pnpm build` und `pnpm test:client-artifacts`.
  Stoppe vorher andere Next-Prozesse in dieser Arbeitskopie. Vergleiche bei
  Vercel Branch, Stammverzeichnis, Laufzeit, Corepack, Build-Befehl und
  Geltungsbereich der Variablen mit der [Anleitung](../installation/VERCEL.de.md).
- **Wert fehlt oder Ziel stimmt nicht.** Vergleiche die Namen mit der
  [Referenz](../configuration/ENVIRONMENT.de.md). Prüfe geerbte Variablen,
  Anführungszeichen, Leerzeichen und ältere dotenv-Dateien. Verwende überall
  dieselbe Projektadresse und erwartete Referenz. Website-Adressen brauchen
  keinen Pfad. Starte oder baue nach Änderungen neu. Stelle einen vorhandenen
  Kalenderschlüssel aus der Sicherung wieder her. Erzeuge nur für eine neue
  Installation einen neuen Schlüssel.
- **Ungewollte Schreibsperre.** Prüfe `CHOIRSPACE_WRITE_FREEZE` im aktiven
  Build. Beende ein [Wartungsfenster](MAINTENANCE.de.md) erst nach Prüfung
  ausstehender Schreibvorgänge, Datenintegrität und Rückfallmöglichkeit.

## Datenbank und Inhaberkonto

- **Lokale Dienste starten nicht.** Starte Docker mit Linux-Containern.
  Prüfe Speicherplatz, Image-Downloads, Ports 29510–29517, Projekt-ID und
  etwaige vorherige Installationen. Nutze `pnpm db:start` und
  `pnpm db:migrate`. Verwende für eine Neuinstallation eine eigene
  Docker-Umgebung. Setze keine unbekannten Projekte zurück und übernimm
  keine Testdaten für den regulären Betrieb.
- **Migration oder Prüfung beim Anbieter scheitert.** Prüfe verknüpfte
  Projektreferenz, direkte Verbindung oder Sitzungspooler auf Port 5432,
  Passwortcodierung und CA. Bei reinem IPv4-Zugang versuche den
  Sitzungspooler. Prüfe `pnpm exec supabase migration list --linked`,
  Rollenrechte, Erweiterungen, Berechtigungen und verwaltete Objekte.
  Stoppe bei Schemaabweichungen, fehlenden Rechten oder unerwarteten
  Richtlinien. Folge der [Fehlerbehebung](UPDATING.de.md#fehler-beheben).
  Öffne niemals den öffentlichen Zugriff, um eine Prüfung zu bestehen.
- **Owner fehlt.** Nutze `pnpm db:verify`. Verwende `--empty` nur vor dem
  ersten Konto. Prüfe Anmeldeadresse und Projekt. Wiederhole eine
  unterbrochene Einrichtung mit denselben Argumenten. Nutze `--resend`
  erst nach Korrektur der Zustellung und Ablauf der Sperrfrist.
  Vorhandene Mitgliedschaften blockieren den Vorgang. Siehe
  [Erstes Inhaberkonto](../installation/FIRST_OWNER.de.md).
- **Fehler bei der ersten Einladung oder Mitgliedschaftsänderung wegen
  einer unsicheren SQL-Aktualisierung.** Prüfe alle sieben Migrationen, insbesondere
  `20261223101510_constrain_owner_lock.sql`. Lass die Schutzfunktion
  eingeschaltet. Prüfe den offenen Eintrag vor dem erneuten Versuch. Lege
  kein zweites Auth-Konto an. Übertrage die Inhaberrolle vor dem Entfernen
  des letzten Owners an einen aktiven Admin.

## Zugriff und E-Mail

- **Keine Nachricht.** Prüfe lokal [Mailpit](http://127.0.0.1:29514).
  Prüfe beim Hosting Empfänger, Auth-Zustellprotokolle, SMTP-Verifizierung,
  Rückläufer und Spam. Der Standardabsender kann Adressen außerhalb des
  Projektteams ablehnen. Eine neutrale Antwort beim Passwortreset bestätigt
  keine Zustellung. Beachte [Versandgrenzen](https://supabase.com/docs/guides/auth/rate-limits).
  Warte die Sperrfrist ab, verkleinere Versandgruppen und wiederhole nur die
  betroffene Einladung.
- **Falsche Website, abgelaufener oder benutzter Link.** Prüfe Site URL,
  Weiterleitungen und alle drei [Vorlagen](../installation/EMAIL.de.md).
  Verwende die neueste E-Mail auf der richtigen Website. Erhalte das
  Linkfragment. Deaktiviere Linktracking. Beachte die Gültigkeit von
  Einladung und Auth-Token. Verwende den Wiederherstellungscode nur im
  zugehörigen Ablauf. Ein Admin kann eine unbestätigte Einladung erneut
  senden. Lass die freie Registrierung abgeschaltet.
- **Ensemble oder Musik fehlt.** Entferne Listenfilter. Prüfe aktive
  Mitgliedschaft, angenommene Einladung, Mitwirkung, Stimmgruppe, Gastfrist,
  Veröffentlichung und Zielgruppe. Mitsingende Admins können in den
  Ensemble-Einstellungen beitreten. Fehlende Admin-Links oder eine 404
  können für Mitglieder die beabsichtigte Zugriffsbeschränkung sein.

## Dateien und Üben

- **Upload oder Download scheitert.** Prüfe Typ, Dateigröße, Bucket- und
  [Projektgrenzen](../installation/SUPABASE.de.md). Prüfe bei HTTP 413
  auch die [Hostinggrenzen](../installation/VERCEL.de.md). Erlaube die
  Storage- und Upload-Adressen des Projekts. Prüfe Buckets und Richtlinien
  mit `pnpm db:verify`. Kontrolliere Berechtigung und Upload-Reservierung.
  Nutze die App für Uploads. Einer direkt kopierten Datei kann die Zuordnung
  fehlen. Lass Noten und Aufnahmen privat.
- **Leere Noten oder kein Ton.** Teste die [kleinen Beispieldateien](../installation/FIRST_OWNER.de.md#probe-mit-testmaterial).
  Prüfe Lautstärke und Ausgabegerät und starte erneut. Teste einen aktuellen
  Browser. Prüfe Worker und Arbeitsspeicher. Verwende für erzeugte
  Wiedergabe unkomprimierte `.musicxml`- oder `.xml`-Dateien. `.mxl` dient
  nur zur Anzeige. Komplexe Wiederholungen und Sprünge können Wiedergabe
  verhindern. Prüfe Dateioptionen, Freigaben, synchrone Spurlängen,
  Stimmzuordnung und Taktzeiten.

## Updates, Offlinebetrieb und Kalender

- **Alte App oder keine Installation möglich.** Verwende HTTPS oder localhost
  und einen Produktionsbuild. Prüfe Manifest, JavaScript unter `/sw.js`,
  aktiven Service Worker und Browserunterstützung. Schließe nach dem Speichern
  alle Tabs und App-Fenster und öffne die App online neu. Teste ein frisches
  Browserprofil. Das Löschen von Websitedaten entfernt Downloads und noch
  nicht übertragene Arbeit und ist der letzte Ausweg.
- **Offline nicht verfügbar.** Verwende dasselbe Profil, Konto und dieselbe
  Website-Adresse. Prüfe den Offlinebereich im **Profil**, Gerätespeicher,
  Downloadstatus und Uhrzeit. Öffne das Stück vor der Reise online. Bestätige
  den Zugang mindestens alle 30 Tage online. Platzmangel, privates Surfen und
  Kontowechsel können den Zugriff früher beenden. Offline ist nur Gespeichertes
  verfügbar. Verwaltung und Speichern auf dem Server erfordern Internet.
- **Kalender fehlt oder ist veraltet.** Aktive Mitglieder können unter
  **Profil** ein Abo anlegen. Gäste haben diese Möglichkeit nicht.
  Abonniere die aktuelle Adresse. Ein Dateiimport ist eine statische Kopie.
  Prüfe Zeitpunkt, Zielgruppe, Kontostatus, Aktualisierungsintervall und
  zusätzlichen Zugriffsschutz beim Hoster. Der Feed liefert nur künftige
  Einträge. Ein widerrufener Link liefert 404. Ersetze einen offengelegten
  Link und entferne alte Kopien.
- **Zeitüberschreitungen, Kontingent oder Kostenalarm.** Prüfe Projektstatus,
  Datenbank, ausgehenden Datenverkehr, Speicherplatz, Laufzeit, CPU, SMTP
  und Bandbreite. Pausiere große Vorgänge, teste kleinere Dateien und
  prüfe vor Tarifwechseln die [Nutzung und Grenzen](MAINTENANCE.de.md).
