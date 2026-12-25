# Erstes Inhaberkonto und Chor einrichten

[English](FIRST_OWNER.md) · [Lokale Installation](../development/LOCAL_DEVELOPMENT.de.md) · [Hosting](SELF_HOSTING.de.md)

Für den Alltag gibt es die [Chorverwaltung](../guide/de/choir-administration.md)
und für neue Mitglieder den [Einstieg zur ersten Probe](../guide/de/getting-started.md).

## Die erste E-Mail zur Passworteinrichtung anfordern

Arbeite auf einem geschützten Verwaltungsrechner mit der geprüften Version.
Bestätige Projekt und Adresse mit der Person, die den Chor verwalten soll.
Name und E-Mail-Adresse können im Befehlsverlauf stehen bleiben. Schütze
diesen Verlauf. Übergib niemals Passwörter, Serverschlüssel oder
Bestätigungscodes als Argument.

1. Schließe [Datenbankeinrichtung](SUPABASE.de.md), [E-Mail-Konfiguration](EMAIL.de.md)
   und [Bereitstellung](VERCEL.de.md) ab oder starte die lokale Installation.
   Die Website muss erreichbar, die Schreibsperre aufgehoben und die freie
   Registrierung abgeschaltet sein. Prüfe vor dem ersten Konto mit
   `pnpm setup:check` und `pnpm db:verify -- --empty` die Installation.
2. **Nur lokal** führst du einmal den folgenden Befehl aus, falls das in der
   lokalen Anleitung noch nicht geschehen ist.

   ```sh
   pnpm setup:owner -- --email owner@example.invalid --name "Chorleitung"
   ```

   **Beim Hosting** brauchst du die zugehörigen Dateien `.env.local` und
   `.env.setup`. Ersetze alle drei Beispielangaben. Nimm die echte
   Projektreferenz und ein persönliches Postfach der künftigen
   Inhaberin oder des künftigen Inhabers. Die Datenbankverbindung für die
   Verwaltung bleibt auf dem Verwaltungsrechner.

   ```sh
   pnpm setup:owner -- --project YOUR_PROJECT_REF --email owner@example.org --name "Chorleitung"
   ```

3. Öffne die neueste E-Mail im richtigen Postfach, lokal in
   [Mailpit](http://127.0.0.1:29514). Prüfe die Zieladresse. Wähle **Sicher
   fortfahren**, gib zweimal ein eigenes Passwort mit mindestens 12 Zeichen
   ein und wähle **Passwort ändern**. Melde dich auf `/login` an. Wähle
   Deutsch oder Englisch und bestätige deinen Anzeigenamen. Wenn die App
   es anbietet, kannst du sie installieren oder **Im Browser fortfahren**.
   Später änderst du die Sprache unter **Profil → Sprache**.
4. Öffne `/app`. Prüfe, ob **Owner** und **Admin** verfügbar sind. Solange
   es noch kein Ensemble gibt, findest du auf der Startseite Hinweise zur
   Einrichtung. Prüfe bei fehlendem Zugriff zuerst Konto, Website und Projekt.

Der Befehl legt ein von der Serverseite gekennzeichnetes Auth-Konto ohne
anfängliches Passwort an. Er speichert die aktive Mitgliedschaft mit
Inhaberrolle und das zugehörige Adminprofil, bevor er die E-Mail zur
Passwortvergabe anfordert. Es gibt weder ein Standardpasswort noch eine
öffentliche Möglichkeit, die Inhaberrolle zu beanspruchen.

**Nach einer Unterbrechung** prüfst du mit `pnpm db:verify` ohne `--empty`
den Zustand. Wiederhole denselben Befehl mit derselben Adresse. Eine
passende, unterbrochene Einrichtung lässt sich fortsetzen. Für ein bereits
wartendes Konto wird keine zweite E-Mail verschickt. Bei Zustellproblemen
korrigierst du [Absender oder Weiterleitungen](EMAIL.de.md), wartest die
Sperrfrist ab und ergänzt `--resend`. Ein fertiges Inhaberkonto, ein fremdes
Konto oder widersprüchliche Daten stoppen den Vorgang. Lösche keine
Konten und ändere weder Rollen noch Metadaten direkt. Nutze bei einem
fertigen Konto **Passwort vergessen?**. Später kannst du unter **Owner →
Mitglieder** eine Person zum Admin ernennen oder die Inhaberrolle an ein
aktives Admin-Konto übertragen. Halte immer ein aktives Inhaberkonto vor.

## Chor einrichten und eine Person einladen

1. Öffne **Owner → Choreinstellungen**. Schalte **Seiteneinstellungen
   aktivieren** ein und bestätige den Schritt. Trage Chornamen und
   Kurzbezeichnung ein und wähle **Änderungen speichern**. Wähle eine
   einzelne, unbewegte PNG-, JPEG- oder WebP-Datei mit höchstens 2 MiB und
   2048 × 2048 Pixeln. Klicke separat auf **Logo speichern** und lade die
   Seite neu. Das Logo ist öffentlich. Prüfe die Nutzungsrechte. Für einen
   lokalen Test eignet sich das [App-Symbol](../../public/icons/choirspace-icon-192.png).
2. Trage unter **Admin → Ensembles** einen Namen wie *Community Voices*
   ein und wähle **Ensemble erstellen**. Öffne die
   **Ensemble-Einstellungen**. Lege über **Stimmgruppe erstellen** zum
   Beispiel *Sopran* und *Alt* an. Singst du selbst mit, kannst du über
   **Meine Mitwirkung → Meine Stimmgruppe → Ensemble beitreten** eine
   Stimme wählen. Deine Verwaltungsrechte bleiben erhalten.
3. Wähle **Admin → Mitglieder → Ein Mitglied einladen**. Gib einen Namen
   und eine eigene Testadresse ein, lokal etwa `member@example.invalid`.
   Wähle die Rolle **Mitglied**, das aktive Ensemble und *Alt*. Prüfe
   bei nur einem aktiven Ensemble die automatische Auswahl. Klicke auf
   **Einladung senden**. Falls die Mitgliederliste leer erscheint, prüfe
   die Filter für Mitwirkung und Status.
4. Öffne die neueste Einladung in einem **separaten Browserprofil**.
   Wähle **Sicher fortfahren**, gib zweimal ein eigenes Passwort ein und
   wähle **Kontoeinrichtung abschließen**. Melde dich an und schließe die
   Einführung ab. Kontrolliere unter **Profil** Ensemble, Stimmgruppe und
   Rolle. Das Mitglied darf weder `/app/owner/settings` öffnen noch andere
   Mitglieder verwalten. Melde dich ab und teste **Passwort vergessen?**
   mit einer frischen E-Mail.

## Probe mit Testmaterial

Dieses Beispiel nutzt **Bereit** zum manuellen Speichern. Suche unter **Alle (A-Z)**.
Teste für automatische Downloads gesondert **Lernen** und prüfe die
[Statustabelle](../guide/de/repertoire.md) und die [Offline-Grenzen](../guide/de/offline-mode.md).
Prüfe vor der Konzertfreigabe, [wer die Termine erhält](../guide/de/calendar-and-events.md).

Stelle die Lautstärke für die gleichmäßigen Testtöne niedrig ein.
Verwende in einem Testprojekt ausschließlich dafür bestimmtes Material.

1. Gib unter **Admin → Stücke → Stück erstellen** einen Titel ein, wähle
   **Bereit** und das Ensemble, aktiviere **Für Mitglieder veröffentlicht**
   und speichere. Lade unter **Dateien** das [Test-PDF](../../scripts/fixtures/offline-protected-media-fixture.pdf)
   als **Noten**, [einen Testton](../../scripts/fixtures/voice-mixer-440hz.mp3)
   als **Playbacks** und [Short arcs](../../tests/fixtures/musicxml-exporters/short-arcs.musicxml)
   als **MusicXML** hoch. Lass Notenanzeige und erzeugtes Playback aktiviert.
2. Wähle **Playbacks gesammelt importieren → Getrennte Spuren für einen
   Stimmenmixer**. Nenne das Set *Zwei Stimmen*. Füge den ersten Ton und
   den [zweiten Ton](../../scripts/fixtures/voice-mixer-660hz.mp3) hinzu.
   Weise jeder Stimme eine Spur zu. Für die automatische Zuordnung kannst
   du Kopien mit den Namen `Sopran.mp3` und `Alt.mp3` verwenden. Wähle
   **Taktzuordnung hinzufügen** und füge vor der Prüfung die folgenden
   Zeilen ein. Die Zeiten sind Sekundenangaben.

   ```csv
   bar,time
   1,0
   2,3
   3,6
   4,9
   END,12
   ```

3. Prüfe beide Spuren und wähle **Playbacks importieren**. Öffne das Stück
   als Mitglied. Prüfe PDF, interaktive Noten, die Auswahl deiner Stimme,
   Mischverhältnis, Wiedergabe, Pause und erzeugtes Playback.
4. Erstelle im Ensemble unter **Admin → Proben** eine zukünftige Probe
   mit Ort. Wähle unter **Weitere Stücke hinzufügen** das Teststück.
   Lege unter **Admin → Kalender** einen künftigen Workshop für Mitglieder
   an. Beide Termine müssen im Kalender des Mitglieds stehen.
5. Lege im Ensemble unter **Admin → Üben** eine aktive Aufgabe für
   **Ausgewählte Stimmgruppen → Alt** an. Wähle Stück, Probe und *Zwei
   Stimmen*. Begrenze die Aufgabe über **Takte eingeben** auf Takt 2 bis 3,
   setze **Starttempo (%)** auf 80 und wähle **Auch als schwierige Stelle
   anzeigen**. Öffne die Aufgabe als Mitglied unter **Üben**. Prüfe den
   Abschnitt 0:03–0:09 und das Tempo von 80 %. Wähle **Daran habe ich
   gearbeitet** und prüfe den Status **Für jetzt erledigt**.
6. Wähle **Profil → Kalender-Abo → Kalender-Link erstellen**. Schütze
   die Adresse wie ein Passwort. Abonniere den Kalender, erstelle den
   Link neu und widerrufe ihn. Die alte Adresse muss jeweils ungültig
   werden. Für lokale Tests brauchst du eine lokale Kalenderanwendung.
   Ein externer Dienst kann die lokale Adresse nicht erreichen.
7. Nutze den Produktionsbuild auf einem privaten Gerät. Öffne das Stück
   online und wähle **Auf diesem Gerät speichern** oder **Auf diesem Gerät
   behalten**. Warte auf **Auf diesem Gerät gespeichert**. Trenne die
   Verbindung, öffne das gespeicherte Stück und prüfe Noten, Stimmenmixer
   und Termine. Gehe vor Änderungen wieder online. Browser können lokale
   Daten löschen. Wiederhole den Test mit den Geräten des Chors.

![Stimmenmixer mit hervorgehobener Altstimme](../images/voices-de.png)

Schließe vor weiteren Einladungen die [Prüfung beim Anbieter](SELF_HOSTING.de.md#5-installation-beim-anbieter-prüfen)
und eine [Testwiederherstellung](../operations/BACKUP_RESTORE.de.md) ab.
