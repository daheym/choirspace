# Audio und Stimmenmixer

[Handbuch](README.md) · [English](../en/audio-and-voice-mixer.md)

## Eine Stimme lernen

Öffne **Stücke**, wähle einen Titel und suche unter **Playbacks**. **Meine Stimme** grenzt klassische Aufnahmen auf passende Spuren ein. **Alle Stimmen** kann weitere Stimmen zeigen. Eine Referenzaufnahme dient als Hörbeispiel. Einen fertigen Gesamtmix kannst du hier nicht in einzelne Stimmen zerlegen.

Wähle im **Stimmenmixer** das **Übeset** und prüfe **Meine Stimme**. Normalerweise steht das neueste verfügbare Set vorn. Eine Passage kann ein anderes Set öffnen. Choirspace wählt deine Ensemble-Stimme nur bei passender Stimmspur aus. Wähle sonst selbst eine Stimme. Beginne leise.

![Beispiel für den Alt im Stimmenmixer](../../images/voices-de.png)

| Voreinstellung | Deine Stimme | Andere Stimmen | Begleitung |
| --- | --- | --- | --- |
| Meine Stimme lernen (anfangs) | 100 % | 45 % | 72 % |
| Im Ensemble üben | 85 % | 62 % | 72 % |
| Nur meine Stimme | 100 % | 0 % | 0 % |
| Alle Stimmen | 70 % | 70 % | 68 % |

Das sind Reglerwerte. Die empfundene Lautstärke kann abweichen. Ohne Zuordnung kann **Nur meine Stimme** alles stummschalten. Regle einzelne Spuren oder schalte sie stumm. Ein Set-Wechsel setzt die Mischung zurück. Wechselst du nach eigener Anpassung die Stimme, gilt wieder **Meine Stimme lernen**. Das betrifft nur den aktuellen Player. Mitgliedschaft und Mischung anderer bleiben gleich.

## Den Einsatz wiederholen

Reduziere **Tempo**. Versuche 75 %, dann 90 %, dann 100 %. Markiere während der Wiedergabe Start und Ende für eine schnelle Wiederholung nach Zeit. Taktsprünge brauchen eine Taktzuordnung für die Aufnahme oder das Set. Prüfe wiederholte Takte nach Gehör. Eine Aufgabe kann Bereich und Starttempo bereits vorgeben.

Fehlt der Ton, tippe erneut auf **Abspielen**, prüfe die Tonausgabe und versuche normales Tempo. Der Mixer lädt mehrere Spuren in den Arbeitsspeicher und startet sie auf einer gemeinsamen Zeitleiste. Große Sets, Unterbrechungen und fehlende Wiedergabe mit Tonhöhenausgleich können ihn stoppen. Versuche eine klassische Einzelspur. [Teste offline](offline-mode.md), bevor du das WLAN verlässt.

## Spuren für den Chor vorbereiten

1. Exportiere getrennte Spuren mit exakt gleichem Anfang und Ende. Behalte Stille am Anfang. Verwende etwa `Sopran.mp3`, `Alt.mp3` und `Klavier.mp3`. Nutze die eingerichteten Gruppennamen und ergänze Teilungen wie Alt 2.
2. Wähle beim Stück **Playbacks gesammelt importieren**, das richtige Ensemble und **Getrennte Spuren für einen Stimmenmixer**. Für bereits mit Begleitung gemischte Einzelaufnahmen nutze **Klassische Übe-Playbacks**.
3. Wähle 1–32 Audiodateien (MP3, WAV, M4A, AAC oder OGG) mit jeweils bis zu 50 MiB. Je nach Installation kann das Limit niedriger sein. Prüfe jeden Vorschlag. Die App vergleicht Wörter, Kürzel und Zahlen im Dateinamen mit Gruppennamen und Kurzformen. Mehrdeutige Namen können offenbleiben. Es gibt keine Erkennung durch Anhören.
4. Ordne mindestens eine Stimmspur zu. Ein Mixer erlaubt eine separate Begleitung. Klassische Sets enthalten nur Stimmspuren. **Alle Mixerspuren werden mit dem ausgewählten Ensemble geteilt.** Beim Mixer-Import darf der Längenunterschied höchstens 0,25 Sekunden oder 0,1 % der längsten Spur betragen, je nachdem, was größer ist. Gleiche Dauer erkennt keinen verspäteten Einsatz.
5. Wähle für Taktwiederholungen **Taktzuordnung hinzufügen** oder verwende eine passende vorhandene Zuordnung. Einfache Takt-Zeit-Zeilen verwenden Sekunden und eine END-Zeile als Abschluss. Beim Sammelimport addiert die vorausgewählte **NotePerformer-Wiedergabe** nur bei detaillierten Plug-in-Zeitwerten eine Sekunde. Entferne den Haken für unveränderte Plug-in-Zeiten. Im Editor kannst du Zeiten auch durch Mittippen aufnehmen.
6. Prüfe die Übersicht, wähle **Playbacks importieren** und höre Anfang, mittleren Einsatz und Schluss aus Mitgliedersicht ab. Teste auch die Wiederholung.

## Taktzuordnung ohne Notensatzprogramm erstellen

Öffne **Admin → Choirspace-Plug-ins → Downloads öffnen**. Wähle unter **Taktzuordnung erstellen** eine lokale Aufnahme. Spiele sie ab und tippe zu jedem Taktanfang auf **Takt markieren**. Ändere vor einer Wiederholung **Nächster Takt** auf die Nummer des Takts, zu dem du zurückkehrst. Bei einem Fehler hilft **Letzte Markierung entfernen**. Wähle vor einem Dateiwechsel **CSV herunterladen**. Die Aufnahme bleibt dabei auf diesem Gerät. Importiere die Zeiten anschließend mit dem passenden Playback.

Auf derselben Seite findest du Werkzeuge für Sibelius und MuseScore. Der Sibelius-Export für Stimmen mit Klavier behandelt die letzten beiden Notensysteme als Klavier. Am Ende hebt er alle Solo- und Stummschaltungen auf. Notiere dir vorher, welche Einstellungen du wiederherstellen möchtest.

## Aufnahme ersetzen

Sichere vor dem Austausch unter **Dateien → Playback-Datei austauschen** das Original. Titel und Zielgruppe bleiben. Die alte Taktzuordnung wird inaktiv, verknüpfte Zeitbereiche entfallen und betroffene Mixersätze sind nicht mehr spielbar. Importiere die passenden Taktzeiten und ein neu geprüftes Set. Teste Wiederholungen und bitte den Chor um einen Online-Abgleich. [Konzertaufnahmen](concerts-and-recordings.md) sind getrennt.
