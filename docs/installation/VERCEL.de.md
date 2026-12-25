# Bereitstellung bei Vercel

[English](VERCEL.md) · [Installation](SELF_HOSTING.de.md) · [Umgebungsvariablen](../configuration/ENVIRONMENT.de.md)

Lege ein neues Projekt im eigenen Vercel-Konto an. Choirspace braucht
serverseitige Darstellung, Route Handler, Server Actions, Node-Worker und
einen Service Worker. Behalte die Next.js-Voreinstellung und das übliche
Ausgabeverzeichnis bei. Ein statischer Export reicht nicht aus.

## Import und Build

1. Prüfe [Tarifbedingungen](https://vercel.com/legal/terms), Teammitglieder,
   Repository-Zugriff, Build-Kontingente und Abrechnung. Nutze den
   [Git-Import](https://vercel.com/docs/getting-started-with-vercel) mit
   eurer privaten Kopie. Prüfe Konto, Repository, Branch `main` und Commit.
   Wähle das Hauptverzeichnis mit der `package.json`. Die Git-Integration
   kann bei späteren Pushes automatisch deployen. Schütze den Branch und
   beschränke den Zugriff auf Builds mit echten Zugangsdaten.
2. Wähle ausdrücklich [Node.js 24.x](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions).
   Setze in den [Build-Einstellungen](https://vercel.com/docs/builds/configure-a-build)
   als Install Command `pnpm install --frozen-lockfile` und als Build
   Command **`pnpm run build`**. Installiere beim Build auch die
   Entwicklungswerkzeuge. Aktiviere [Corepack](https://vercel.com/docs/package-managers)
   mit `ENABLE_EXPERIMENTAL_COREPACK=1`. Prüfe im Protokoll die pnpm-Version
   **11.3.0**. Der Build erzeugt die MusicXML-Worker, baut Next und führt
   Serwist aus. Bei `next build` allein fehlen Schritte. Verwende die
   Node-Laufzeit für den Server.
3. Wähle nach Möglichkeit eine Rechenregion in der Nähe der Datenbank.
   Prüfe Laufzeit, Speicher und Bandbreite. Die Seite für Sammeleinladungen
   fordert bis zu 60 Sekunden an. Teile große Listen bei Bedarf auf. Es
   werden weder Vercel Cron noch Analytics, ein externes CDN oder eine
   zusätzliche Build-Integration benötigt.

## Produktionswerte hinterlegen

Übernimm die Werte aus der lokalen **Hosting-Konfiguration** in die
[Produktionsumgebung](https://vercel.com/docs/environment-variables).
Trage die Werte einzeln und ohne äußere Anführungszeichen ein. Schütze
die beiden Geheimnisse mit den Zugriffskontrollen des Anbieters. Lade keine
Umgebungsdatei, CLI-Zugangsdaten, Datenbank-URI, SMTP- oder Wartungszugänge hoch.

| Name | Wert |
|---|---|
| `NEXT_PUBLIC_SITE_URL` | Dauerhafte HTTPS-Adresse ohne Pfad |
| `NEXT_PUBLIC_SUPABASE_URL` | Reguläre Supabase-Projekt-URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Öffentlicher Schlüssel dieses Projekts |
| `EXPECTED_SUPABASE_PROJECT_REF` | Exakte Projektreferenz |
| `SUPABASE_SERVICE_ROLE_KEY` | Geheimer Supabase-Schlüssel oder älterer Service-Role-Schlüssel, nur für den Server |
| `CALENDAR_SUBSCRIPTION_ENCRYPTION_KEY` | Derselbe geheime Schlüssel wie bei `pnpm setup:key` |
| `ENABLE_EXPERIMENTAL_COREPACK` | `1` für den Build |

Ergänze die Betreiberangaben und optionalen Werte aus der
[Konfiguration](../configuration/ENVIRONMENT.de.md). Prüfe auf dem
Verwaltungsrechner dieselben Werte mit `pnpm setup:check`. Nach Änderungen
musst du neu bauen und bereitstellen. Alle Werte mit dem Präfix `NEXT_PUBLIC_`
sind öffentlich lesbar.

Verwende die dauerhafte **Produktionsdomain** des Projekts. Adressen für
einzelne Builds und Branches können wechseln. Wenn die Domain beim Import
noch nicht feststeht, kannst du bei einem leeren Projekt vorübergehend
`https://choir.example.org` für den ersten Build verwenden. Bis zum Austausch
darfst du keine E-Mails versenden, dich anmelden, Links weitergeben oder
Kalender erstellen. Übernimm die tatsächliche Domain aus der Domainübersicht,
ändere `NEXT_PUBLIC_SITE_URL` lokal und bei Vercel, passe die
[Auth-Adressen](EMAIL.de.md) an und stelle die App erneut bereit. Prüfe die
Zuordnung zum eigenen Projekt. Siehe [generierte URLs](https://vercel.com/docs/deployments/generated-urls).

## Vorschauen isolieren

Schütze Vorschauen mit [Deployment Protection](https://vercel.com/docs/deployment-protection).
Halte echte Zugangsdaten aus Preview und Development heraus. Prüfe auch
automatisch bereitgestellte Variablen aus Integrationen. Deaktiviere
Vorschauen oder lass Builds mit unvollständiger Konfiguration scheitern.
Für Tests brauchst du ein eigenes Supabase-Projekt, Testpostfächer, einen
eigenen Kalenderschlüssel und eine ausdrücklich zugelassene Testadresse.
E-Mail-Links können bei Vorschauen `VERCEL_URL` verwenden. Richte dort kein
erstes Inhaberkonto ein. Prüfe fremde Codeänderungen ohne Hosting-Zugänge.

## Ergebnis prüfen

- Kontrolliere Produktionscommit, Node- und pnpm-Version, beide MusicXML-Worker
  und den Serwist-Cache. `/sw.js` und `/alphatab/musicxml-compiler-worker.js`
  müssen JavaScript liefern. Prüfe die Icons im Manifest, den Chornamen unter
  `/login` sowie Impressum und Datenschutzhinweise.
- Teste die Anmeldung und ein externes Kalender-Abo. Ein zusätzlicher
  Passwortschutz beim Anbieter kann E-Mail-Links, installierte Apps und
  Kalenderprogramme blockieren. Schütze den Testbetrieb. Mache den Livebetrieb
  nur gemäß euren Zugriffs- und Datenschutzregeln erreichbar.
- Prüfe die [Funktionsgrenzen](https://vercel.com/docs/functions/limitations).
  Standardmäßig gilt für Anfragen eine Grenze von 4,5 MB. Auch Antworten
  ohne Streaming sind begrenzt. Ein höheres Limit im Framework hebt
  diese Grenzen nicht auf. Größere verwaltete Dateien verwenden
  [fortsetzbare Uploads](https://supabase.com/docs/guides/storage/uploads/resumable-uploads)
  zu Supabase Storage. Erlaube den Projekthost mit der Endung
  `.storage.supabase.co`. Teste typische Größen, Streaming und unterbrochene
  Uploads vor dem Livebetrieb.
- Gehe die [Prüfliste für das Hosting](SELF_HOSTING.de.md#5-installation-beim-anbieter-prüfen)
  durch. Prüfe Datenbank, Zustellung und den ersten Start eines
  MusicXML-Workers separat auf dem gebuchten Tarif.

## Eigene Domain bei Bedarf

Folge der [Domainanleitung von Vercel](https://vercel.com/docs/domains/working-with-domains/add-a-domain).
Prüfe zuerst Inhaberschaft, DNS und HTTPS. Aktualisiere anschließend
Verwaltungsrechner, Vercel, Site URL, erlaubte Auth-Weiterleitungen und
öffentliche Betreiberlinks. Stelle die App erneut bereit. Plane den Umzug
bestehender Kalender-Abos, Lesezeichen, installierter Apps und lokaler Daten
nach der [Wartungsanleitung](../operations/MAINTENANCE.de.md).
