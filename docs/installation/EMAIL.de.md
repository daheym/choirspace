# E-Mail-Versand und Anmeldung

[English](EMAIL.md) · [Supabase](SUPABASE.de.md) · [App bereitstellen](VERCEL.de.md)

Choirspace verwendet **Supabase Auth** für die Anmeldung mit E-Mail-Adresse
und Passwort. Einladungen, Einrichtungslinks und Wiederherstellung laufen
über den Auth-Dienst eures Projekts. Kalender-Apps rufen ihr Abonnement
selbst ab. Die App hat keinen eigenen SMTP- oder Push-Dienst.

## Zugang nur auf Einladung

Aktiviere im gehosteten Projekt den E-Mail-Anbieter. Schalte **Allow new
users to sign up** aus und lass **Confirm email** eingeschaltet. Anonyme
Anmeldungen und ungenutzte Anmeldeanbieter bleiben aus. Verlange mindestens
zwölf Zeichen für Passwörter und aktiviere die Rotation von Aktualisierungstokens.
Trage als **Site URL** dieselbe HTTPS-Adresse wie bei `NEXT_PUBLIC_SITE_URL`
ein, ohne abschließenden Schrägstrich. Prüfe vor dem ersten Versand die
endgültige Produktionsadresse. Die Werte in
[config.toml](../../supabase/config.toml) gelten nur lokal.

Trage diese vier Muster für die
[erlaubten Weiterleitungen](https://supabase.com/docs/guides/auth/redirect-urls)
einzeln ein. Ersetze den Host jedes Mal. Die Endung berücksichtigt
Abfrageparameter, darunter die Einladungs-ID und die Angaben zum
Passwortwechsel. Erlaube nur euren eigenen Host und keine pauschalen
Vorschau-Domains.

```text
https://choir.example.org/auth/setup**
https://choir.example.org/auth/invitation**
https://choir.example.org/auth/recovery-redirect**
https://choir.example.org/auth/callback**
```

Wähle die Gültigkeitsdauer der E-Mail-Tokens so kurz, wie es Sicherheitsbedarf
und Zustellzeiten erlauben. Ein Beispiel sind 3.600 Sekunden bei Supabase und
`CHOIR_INVITATION_EXPIRY_HOURS=1` in der App. Lokal gelten 86.400 Sekunden
und 24 Stunden. Einladungsdatensatz und Auth-Token laufen unabhängig ab.
Sobald einer von beiden abgelaufen ist, kann eine neue Nachricht nötig sein.
Prüfe vor großen Einladungslisten die [Versandgrenzen von Auth](https://supabase.com/docs/guides/auth/rate-limits)
und die Kontingente des Versanddienstes.

## Absender einrichten

1. Richte beim SMTP-Anbieter ein Konto ein. Bestätige Absenderadresse und
   Domain nach dessen Vorgaben. Setze gegebenenfalls SPF, DKIM und DMARC.
   Wähle einen erkennbaren Chornamen und eine betreute Adresse. Schalte
   Tracking und das Umschreiben von Links für diese E-Mails aus.
2. Hinterlege in den **Custom SMTP**-Einstellungen von Supabase Auth den
   Absendernamen, die Absenderadresse, SMTP-Host, Port, Benutzer und Passwort.
   Nutze den vom Dienst vorgeschriebenen sicheren Übertragungsweg. Diese
   Zugangsdaten gehören weder in die App noch in Vercel oder ein Ticket.
3. Aktiviere den eigenen Versand. Der [Standardversand von Supabase](https://supabase.com/docs/guides/auth/auth-smtp)
   ist auf Teamadressen und kleine Kontingente beschränkt. Richte SMTP vor
   den ersten Einladungen ein. Im lokalen Test hält Mailpit alle Nachrichten
   zurück.

## Drei Vorlagen hinterlegen

Öffne die [E-Mail-Vorlagen von Auth](https://supabase.com/docs/guides/auth/auth-email-templates)
und ersetze jeweils den kompletten HTML-Quelltext durch den Dateiinhalt
dieser Version. Wähle einen eindeutigen Betreff.

| Vorlage in Supabase | HTML-Quelle | Beispiel für den Betreff |
|---|---|---|
| Invite user | [invite.html](../../supabase/templates/invite.html) | Einladung zu Choirspace |
| Magic link | [magic-link.html](../../supabase/templates/magic-link.html) | In Choirspace fortfahren |
| Reset password | [recovery.html](../../supabase/templates/recovery.html) | Choirspace-Passwort festlegen |

Lass die Variablen, das Fragment ab `#token_hash=`, den Aktionstyp und die
HTML-Kodierung unverändert. Der Browser verarbeitet das Fragment lokal
und wartet auf **Sicher fortfahren**. Eine normale Linkvorschau soll den
Einmalcode nicht verbrauchen. Die Wiederherstellungsvorlage enthält zusätzlich
einen Code zur manuellen Eingabe. Übernimm keinen abweichenden Standardlink.
Deaktiviere das Tracking auch beim erneuten Versand. Protokolliere keine
Mailinhalte, Codes, Einladungslinks oder authentifizierten Netzwerkmitschnitte.

## Alle Wege prüfen

- Fordere nach dem [Deployment](VERCEL.de.md) über den
  [Einrichtungsbefehl](FIRST_OWNER.de.md) die erste Nachricht an. Sie nutzt
  die Vorlage zur Wiederherstellung. Lege ein Passwort fest, melde dich an
  und teste anschließend **Passwort vergessen?**. Bei umgeschriebenen Links
  teste den Code separat.
- Lade unter **Admin → Mitglieder** eine neue Adresse ein. Sende nach Ablauf
  der Wartezeit vor der Annahme eine weitere Einladung. Öffne die neueste
  Nachricht in einem anderen Browser. Unbestätigte Konten erhalten erneut
  eine Einladung. Bei bestätigten Konten kann ein Magic Link kommen.
  Ein normales Mitglied darf keine Verwaltungsrechte erhalten.
- Für ein bestätigtes Konto mit unterbrochener Einrichtung gibt es auf der
  Anmeldeseite **Kontoeinrichtung fortsetzen**. Wer die Einladung noch nicht
  bestätigt hat, braucht gegebenenfalls eine neue Einladung aus der
  Administration. Die öffentliche Rückmeldung verrät weder das Vorhandensein
  eines Kontos noch den Zustellstatus.
- Prüfe die Zieladresse, Darstellung auf Telefon und Computer sowie das
  Verhalten bei abgelaufenen oder wiederverwendeten Links. Siehe die
  [Fehlersuche](../operations/TROUBLESHOOTING.de.md) bei abgelehnten Mails
  und Versandbeschränkungen.
