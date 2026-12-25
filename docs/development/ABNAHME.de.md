# Phase 23 · Abnahme von Choirspace

Nur für einen ausdrücklich freigegebenen Testchor mit synthetischen Konten und Dateien. Löschen und Wiederherstellen ausschließlich in entbehrlichen Umgebungen. Reale Anbieter erst nach eigener Freigabe testen. Keine Passwörter, Abolinks oder Mail-Token protokollieren.

Datum __________ · Testperson __________ · App- und Website-Revision __________ · Gerät, Betriebssystem und Browser __________

Status je Zeile durch **bestanden**, **fehlgeschlagen** oder **blockiert** ersetzen. Bei Fehlern tatsächliches Ergebnis und Schritte notieren. **B** blockiert die Freigabe, **H** ist hoch, **M** mittel. Bei falschem Zugriff, Datenverlust oder unklarem Ziel sofort stoppen und die Projektleitung informieren.

## A · Unabhängige Installation

| ID | Rolle | Gerät | Voraussetzung | Aktion | Erwartet | Status | Notizen | Schwere |
|---|---|---|---|---|---|---|---|---|
| A01 | Betreiber | PC | Freigegebener Teststand | Beide Repositorys auschecken und SHA vergleichen | Beide Revisionen und Handbuch-Pin stimmen mit dem Bericht überein | offen | … | H |
| A02 | Betreiber | PC | Leere Testumgebung | Node 24, pnpm 11, Docker und freie Ports prüfen, mit eingefrorener Sperrdatei installieren | Keine Änderungen an Abhängigkeiten | offen | … | B |
| A03 | Betreiber | PC | Getrennte Testprojekte | Test-URL, erlaubte Rückleitungen und Schlüssel setzen, setup:check ausführen | Ziel stimmt, private Schlüssel fehlen im Browser | offen | … | B |
| A04 | Betreiber | PC | Leeres Supabase-Projekt | Sieben Migrationen der Reihe nach anwenden, Leerprüfung ausführen | 60 geschützte Tabellen, 126 geprüfte Funktionen und leere Buckets | offen | … | B |
| A05 | Betreiber | PC | Lokales Postfach | Offene Registrierung prüfen, erste Inhabereinladung an Testadresse senden | Registrierung geschlossen, genau eine passende Mail | offen | … | B |
| A06 | Inhaber | PC | Frischer Link | Link bestätigen, Passwort wählen, neu anmelden und Chor benennen | Genau ein aktiver Inhaber, Name bleibt nach Neuladen | offen | … | B |
| A07 | Betreiber | PC | Privates Sicherungsziel | Sicherung für Datenbank und Dateien einrichten, Schlüssel getrennt verwahren | Prüfsumme und Termin der nächsten Sicherung sind dokumentiert | offen | … | B |

## B · Chorverwaltung

| ID | Rolle | Gerät | Voraussetzung | Aktion | Erwartet | Status | Notizen | Schwere |
|---|---|---|---|---|---|---|---|---|
| B01 | Admin | PC | Testchor | Zwei Ensembles anlegen, je zwei Stimmgruppen einrichten | Zuordnungen bleiben je Ensemble getrennt | offen | … | H |
| B02 | Admin | PC | Testadressen | Mitglied und zeitlich begrenzten Gast einladen, nur einem Ensemble zuweisen | Rolle, Stimme und Ablauf stimmen, keine Dubletten | offen | … | H |
| B03 | Admin | PC | Zwei Ensembles | Ohne eigene Teilnahme verwalten und anschließend Sängeransicht prüfen | Verwaltung möglich, keine erfundene Stimmzuordnung | offen | … | B |
| B04 | Admin | PC | Teststück | Stück veröffentlichen, Lernen, Bereit und Archiviert wechseln | Aktuell zeigt nur Lernen, freigegebene ältere Stücke bleiben auffindbar | offen | … | H |
| B05 | Admin | PC | Eigene Testdateien | PDF und MusicXML hochladen, Stimmfreigabe prüfen | Nur passende Konten sehen die Dateien | offen | … | B |
| B06 | Admin | PC | Testaufnahme | Audio und Mixerspuren hochladen, Audio ersetzen | Neue Fassung hörbar, frühere Zeitmarken müssen geprüft werden | offen | … | H |
| B07 | Admin | PC | Zwei Stimmen | Aufgabe für eine Stimme anlegen und Erledigung verfolgen | Nur Zielgruppe bekommt sie, Markierung bleibt nach Bereinigung erhalten | offen | … | H |
| B08 | Admin | Zwei Browser | Beendete Probe | Anwesenheit und Nachbereitung parallel ändern, Entfernung prüfen | Veraltetes Speichern scheitert, keine unbestätigte Löschung | offen | … | H |
| B09 | Admin | PC | Zwei Ensembles | Konzert einem Ensemble zuweisen, Programm veröffentlichen, Aufnahme freigeben | Richtiges Publikum sieht Programm und freigegebene Aufnahme | offen | … | B |

## C · Erlebnis der Singenden

| ID | Rolle | Gerät | Voraussetzung | Aktion | Erwartet | Status | Notizen | Schwere |
|---|---|---|---|---|---|---|---|---|
| C01 | Mitglied | Handy | Neue Testeinladung | Einladung annehmen und nach Passwortwahl neu anmelden | Zugewiesene Stimme und Ensemble sichtbar | offen | … | B |
| C02 | Mitglied | Handy | Erster Start | Erst Sprache, dann Anzeigename und Downloadmodus wählen, Installation überspringen | Oberfläche wechselt, erneute Anmeldung startet keine neue Einführung | offen | … | H |
| C03 | Mitglied | PC | Gleiche und fremde Stimme | Startseite und Profil vergleichen, Adressbuch suchen | Eigene Stimmgruppe mit Anzeigenamen, keine fremden E-Mails | offen | … | B |
| C04 | Gast | Handy | Befristeter Zugang | Vor und nach Frist Konzert, PDF und Profil prüfen | Nur Freigegebenes, kein Abo oder Offline-Modus, nach Frist kein Zugang | offen | … | B |
| C05 | Mitglied | Handy | Freigegebene Stücke | Suchen, Filtern und Stück öffnen | Titel und freigegebene Noten stimmen | offen | … | H |
| C06 | Mitglied | Kopfhörer | Testaudio | Abspielen, springen, Tempo und Schleife ändern | Ton läuft nachvollziehbar und stoppt auf Wunsch | offen | … | H |
| C07 | Mitglied | Handy | Mixerset | Stimmen mischen, Solo und Stumm testen | Spuren bleiben synchron | offen | … | H |
| C08 | Mitglied | Tablet | PDF und MusicXML | PDF blättern und markieren, freigegebene Ebene prüfen, MusicXML öffnen | Eigene Markierung bleibt privat, andere Ebene ist getrennt | offen | … | B |
| C09 | Mitglied | Handy | Gezielte Aufgabe | Geführt üben, weitergehen, danach explizit erledigen | Nur explizite Aktion setzt Erledigung | offen | … | H |
| C10 | Mitglied | Handy | Geplante Probe | Kalender öffnen und Uhrzeit, Ort sowie Absage prüfen | Passende Termine ohne interne Notizen | offen | … | B |

## D · Physische Geräte

| ID | Rolle | Gerät | Voraussetzung | Aktion | Erwartet | Status | Notizen | Schwere |
|---|---|---|---|---|---|---|---|---|
| D01 | Mitglied | Echtes iPhone | Safari, WLAN | Zum Home-Bildschirm hinzufügen, kalt starten und Ton per Tipp starten | Installierte App öffnet sich, Ton nach Nutzeraktion | offen | … | H |
| D02 | Mitglied | Echtes Android | Chrome, WLAN | PWA installieren, neu starten und PDF sowie Audio testen | Navigation, Ton und Noten nutzbar | offen | … | H |
| D03 | Mitglied | Beide Handys | Bluetooth-Headset | Während der Wiedergabe verbinden und trennen | Ausgabe kontrollierbar, kein doppelter Ton | offen | … | H |
| D04 | Mitglied | Beide Handys | Laufende Übung | Anruf simulieren, sperren, Hintergrund und Rückkehr testen | Kein unerwarteter Neustart, Fortsetzen möglich, Betriebssystemgrenzen notiert | offen | … | H |
| D05 | Mitglied | Testhandy | Begrenzter freier Speicher | Download starten, Platz schaffen und erneut laden | Keine falsche Vollständigkeit, Wiederholung möglich | offen | … | H |
| D06 | Mitglied | Beide PWAs | Geprüfte Kopien | Flugmodus, App schließen, neu öffnen und Mixer sowie PDF prüfen | Geprüfte Inhalte innerhalb der Frist nutzbar | offen | … | H |
| D07 | Mitglied | Beide PWAs | Manueller Modus, Testupdate | Update einspielen lassen und neu starten | Modus und gültige Kopien bleiben, keine ungefragten Pakete | offen | … | H |

## E · Offline und Abgleich

| ID | Rolle | Gerät | Voraussetzung | Aktion | Erwartet | Status | Notizen | Schwere |
|---|---|---|---|---|---|---|---|---|
| E01 | Mitglied | Handy | Frisches Profil im WLAN | Über 60 Lernstücke abgleichen und Übersicht prüfen | Alle berechtigten Zuordnungen berücksichtigt, Fehler erkennbar | offen | … | H |
| E02 | Mitglied | Handy | Erste Einrichtung | Nur manuell herunterladen wählen, Stück öffnen, einzeln speichern | Kein automatisches Paket, geöffnete Datei kann im Cache sein | offen | … | H |
| E03 | Mitglied | Handy | Laufender Download | Pausieren, neu starten, fortsetzen und auf manuell wechseln | Pause bleibt, laufende Datei darf enden, Kopien bleiben erhalten | offen | … | H |
| E04 | Mitglied | Zwei Geräte | Dasselbe Konto | Verschiedene Modi wählen, anschließend Benutzer wechseln | Geräte unabhängig, keine fremden Kopien oder Einstellungen | offen | … | B |
| E05 | Mitglied | Handy | Gespeichertes Lernstück | Status oder Zuweisung ändern und neu verbinden | Auswahl aktualisiert, entzogene Inhalte gesperrt | offen | … | B |
| E06 | Mitglied | Handy | Manuell behaltenes Stück | Datei ersetzen lassen, online prüfen, Aktualisieren und behalten wählen | Fehlende Fassung erkennbar, Paket erst nach Aktion vollständig | offen | … | H |
| E07 | Mitglied | Handy | Pause aktiv | Berechtigung entziehen lassen, erneut verbinden und offline öffnen | Sperre trotz Pause, kein Zugriff mit altem Stand | offen | … | B |
| E08 | Mitglied | Testhandy | Abgelaufene Offline-Freigabe | Nach mehr als 30 Tagen offline öffnen, dann gültig anmelden | Vor Prüfung gesperrt, danach nur erlaubte Musik | offen | … | B |
| E09 | Mitglied | Handy | Abgebrochene Übertragung | Verbindung trennen und wiederherstellen, einzeln erneut laden und lokale Kopie entfernen | Keine beschädigte Kopie, Original und persönliche Notizen bleiben | offen | … | H |

## F · Externe Integrationen

| ID | Rolle | Gerät | Voraussetzung | Aktion | Erwartet | Status | Notizen | Schwere |
|---|---|---|---|---|---|---|---|---|
| F01 | Betreiber | Testpostfach | Versand separat genehmigt | Einladung und Passwortwiederherstellung über echten Anbieter prüfen | Richtige Domain, Einmal-Link, kein ungewollter Versand | offen | … | B |
| F02 | Mitglied | Kalender-App | Separater Testkalender | Abo hinzufügen, laufende Probe ändern, Abrufzeit erfassen, Link widerrufen | Gleiche ID, bis kurz vor Ende enthalten, alter Link gesperrt | offen | … | H |
| F03 | Mitglied | Zwei Zeitzonen | Zeitumstellung und Nachtprobe | Vor Beginn, währenddessen und genau am Ende Server und Client vergleichen | Ortszeiten stimmen, Abrufverzug separat erfasst | offen | … | H |
| F04 | Leitung | Sibelius | Unterstützte Version, Testpartitur | Beide Audioexporte und Taktzuordnung ausführen | Stimmen, Klavierbegleitung und Zuordnung im Teststück korrekt | offen | … | H |
| F05 | Leitung | MuseScore und Python | Unterstützte Versionen | Taktzuordnung exportieren und Stimmenwerkzeug ausführen | Dateien lassen sich dem Teststück zuordnen | offen | … | H |
| F06 | Leitung | PC | Test-MIDI | Measure Map erstellen und mit Audio abgleichen | Taktgrenzen und Wiederholungen passen | offen | … | H |

## G · Website und Dokumentation

| ID | Rolle | Gerät | Voraussetzung | Aktion | Erwartet | Status | Notizen | Schwere |
|---|---|---|---|---|---|---|---|---|
| G01 | Alle | PC | Lokale Website | Startseite, Animationen, Galerie, Funktionen und Fußzeile prüfen | Bedienbar, kein Kauf- oder Registrierungsweg | offen | … | M |
| G02 | Alle | Handy | 360–390 px | Menü, Themen, Abschnitte, Tabellen und Bilder öffnen | Lesbar, Tabelle separat scrollbar, keine abgeschnittene Seite | offen | … | H |
| G03 | Alle | PC | Deutscher Abschnitt | Sprache wechseln, zurück und vor navigieren | Entsprechender englischer Abschnitt, gültige Links | offen | … | M |
| G04 | Alle | PC | Tastatur | Nach Offline, Ueben, Noten und Voice Mixer suchen, Treffer öffnen | Passender Abschnitt, Fokus sichtbar, keine externe Suche | offen | … | H |
| G05 | Betreiber | PC | Leserechte | Installation, Quelllinks, Lizenz und Pluginseiten vergleichen | Pin stimmt, vor Freigabe private Ziele als blockiert erfassen | offen | … | H |
| G06 | Admin | Handy | Testkonto | Handbuch mit Rollen, Kalender und Downloads der App vergleichen | Beschreibung und Zugriff stimmen überein | offen | … | H |

## H · Betriebsbereitschaft

| ID | Rolle | Gerät | Voraussetzung | Aktion | Erwartet | Status | Notizen | Schwere |
|---|---|---|---|---|---|---|---|---|
| H01 | Betreiber | Isolierte Umgebung | Nur Testdaten, Schreibpause | Datenbank und Objekte sichern, Manifest getrennt prüfen | Vollständig, keine Zugangsdaten im Protokoll | offen | … | B |
| H02 | Betreiber | Leeres Ziel | Gleicher Schemastand | Daten wiederherstellen, Dateien separat laden und prüfen | Rollen, Erledigungen, Dateischlüssel und Prüfsummen stimmen | offen | … | B |
| H03 | Betreiber | Testsystem | Fällige Testdaten | Wartungsjobs und Bereinigung ausführen, Protokolle prüfen | Keine aktiven Referenzen gelöscht, keine doppelten Läufe | offen | … | B |
| H04 | Admin | Testsystem | Entbehrliches Mitglied | Deaktivieren und entfernen, Anwesenheit und Abo prüfen | Kein weiterer Zugriff, anonymisierte Historie, Erledigungen entfernt | offen | … | B |
| H05 | Mitglied | Testsystem | Entbehrliches Konto | Kontolöschung bestätigen, letzte Inhaberrolle gesondert prüfen | Zugang endet, letzter Inhaber bleibt geschützt | offen | … | B |
| H06 | Betreiber | Testsystem | Gelöschte Testdatei | Speicherbereinigung und Wiederherstellung aus Sicherung prüfen | Nur verwaiste Daten bereinigt, Testdatei wiederherstellbar | offen | … | B |
| H07 | Betreiber | Testsystem | Gesicherter früherer Stand | Update nach Anleitung durchführen und Rückweg proben | Nur fehlende Migrationen, erneuter Test und neue Sicherung erfolgreich | offen | … | B |
