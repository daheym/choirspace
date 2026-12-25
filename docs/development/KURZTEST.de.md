# Kurztest für die erste unabhängige Installation

Nur für einen ausdrücklich freigegebenen Testchor mit synthetischen Konten und Dateien. Löschen und Wiederherstellen ausschließlich in entbehrlichen Umgebungen. Reale Anbieter erst nach eigener Freigabe testen. Keine Passwörter, Abolinks oder Mail-Token protokollieren.

Datum __________ · Testperson __________ · App- und Website-Revision __________ · Gerät, Betriebssystem und Browser __________

Status je Zeile durch **bestanden**, **fehlgeschlagen** oder **blockiert** ersetzen. Bei Fehlern tatsächliches Ergebnis und Schritte notieren. **B** blockiert die Freigabe, **H** ist hoch, **M** mittel. Bei falschem Zugriff, Datenverlust oder unklarem Ziel sofort stoppen und die Projektleitung informieren.

[Lokale Installation](LOCAL_DEVELOPMENT.de.md) · [Vollständige Abnahme](ABNAHME.de.md)

| ID | Rolle | Gerät | Voraussetzung | Aktion | Erwartet | Status | Notizen | Schwere |
|---|---|---|---|---|---|---|---|---|
| A01 | Betreiber | PC | Freigegebener Teststand | Beide Repositorys auschecken und SHA vergleichen | Beide Revisionen und Handbuch-Pin stimmen mit dem Bericht überein | offen | … | H |
| A02 | Betreiber | PC | Leere Testumgebung | Node 24, pnpm 11, Docker und freie Ports prüfen, mit eingefrorener Sperrdatei installieren | Keine Änderungen an Abhängigkeiten | offen | … | B |
| A03 | Betreiber | PC | Getrennte Testprojekte | Test-URL, erlaubte Rückleitungen und Schlüssel setzen, setup:check ausführen | Ziel stimmt, private Schlüssel fehlen im Browser | offen | … | B |
| A04 | Betreiber | PC | Leeres Supabase-Projekt | Sieben Migrationen der Reihe nach anwenden, Leerprüfung ausführen | 60 geschützte Tabellen, 126 geprüfte Funktionen und leere Buckets | offen | … | B |
| A05 | Betreiber | PC | Lokales Postfach | Offene Registrierung prüfen, erste Inhabereinladung an Testadresse senden | Registrierung geschlossen, genau eine passende Mail | offen | … | B |
| A06 | Inhaber | PC | Frischer Link | Link bestätigen, Passwort wählen, neu anmelden und Chor benennen | Genau ein aktiver Inhaber, Name bleibt nach Neuladen | offen | … | B |
| B01 | Admin | PC | Testchor | Zwei Ensembles anlegen, je zwei Stimmgruppen einrichten | Zuordnungen bleiben je Ensemble getrennt | offen | … | H |
| B02 | Admin | PC | Testadressen | Mitglied und zeitlich begrenzten Gast einladen, nur einem Ensemble zuweisen | Rolle, Stimme und Ablauf stimmen, keine Dubletten | offen | … | H |
| B04 | Admin | PC | Teststück | Stück veröffentlichen, Lernen, Bereit und Archiviert wechseln | Aktuell zeigt nur Lernen, freigegebene ältere Stücke bleiben auffindbar | offen | … | H |
| B05 | Admin | PC | Eigene Testdateien | PDF und MusicXML hochladen, Stimmfreigabe prüfen | Nur passende Konten sehen die Dateien | offen | … | B |
| C01 | Mitglied | Handy | Neue Testeinladung | Einladung annehmen und nach Passwortwahl neu anmelden | Zugewiesene Stimme und Ensemble sichtbar | offen | … | B |
| C02 | Mitglied | Handy | Erster Start | Erst Sprache, dann Anzeigename und Downloadmodus wählen, Installation überspringen | Oberfläche wechselt, erneute Anmeldung startet keine neue Einführung | offen | … | H |
| C06 | Mitglied | Kopfhörer | Testaudio | Abspielen, springen, Tempo und Schleife ändern | Ton läuft nachvollziehbar und stoppt auf Wunsch | offen | … | H |
| E02 | Mitglied | Handy | Erste Einrichtung | Nur manuell herunterladen wählen, Stück öffnen, einzeln speichern | Kein automatisches Paket, geöffnete Datei kann im Cache sein | offen | … | H |
| G04 | Alle | PC | Tastatur | Nach Offline, Ueben, Noten und Voice Mixer suchen, Treffer öffnen | Passender Abschnitt, Fokus sichtbar, keine externe Suche | offen | … | H |
| H01 | Betreiber | Isolierte Umgebung | Nur Testdaten, Schreibpause | Datenbank und Objekte sichern, Manifest getrennt prüfen | Vollständig, keine Zugangsdaten im Protokoll | offen | … | B |
