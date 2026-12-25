# Email delivery and authentication

[Deutsch](EMAIL.de.md) · [Supabase](SUPABASE.md) · [Deploy the application](VERCEL.md)

Use **Supabase Auth** for email and password sign-in. Choirspace sends
invitations, setup links and password recovery through this project's Auth
service. These are account messages. Calendar subscribers fetch a feed.
This release has no separate application SMTP relay or push service.

## Keep access invitation-only

In the hosted project's Auth settings enable the email provider, turn
**Allow new users to sign up** off and keep **Confirm email** on. Keep
anonymous sign-ins and unused identity providers off. Set the minimum
password length to at least 12 characters. Leave refresh token rotation
enabled. Set the **Site URL** to the exact HTTPS origin used by
`NEXT_PUBLIC_SITE_URL`, without a trailing slash. Check the final Vercel
production alias before sending anything. The local values in
[config.toml](../../supabase/config.toml) do not configure hosted Auth.

Enter these four [redirect allowlist](https://supabase.com/docs/guides/auth/redirect-urls)
patterns separately. Replace the host in each one. The suffix accommodates
the application query parameters, including the invitation ID and recovery
intent. Use only a host you control. Do not allow arbitrary preview domains.

```text
https://choir.example.org/auth/setup**
https://choir.example.org/auth/invitation**
https://choir.example.org/auth/recovery-redirect**
https://choir.example.org/auth/callback**
```

Choose a short email token lifetime appropriate to your threat model and
delivery delays. For example, set 3,600 seconds at the provider and set
`CHOIR_INVITATION_EXPIRY_HOURS=1` in the application. The local rehearsal
uses 86,400 seconds and 24 hours respectively. The invitation record and
the provider token expire independently. The earlier expiry can require
a new email. Review [Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits)
and the provider's sending quota before importing a long list.

## Configure the sender

1. Set up an account with an SMTP provider. Verify the sender address and
   domain as instructed by the provider. Configure its SPF, DKIM and DMARC
   records as applicable. Use a recognizable choir name and a monitored
   address. Disable tracking and link rewriting for these messages.
2. Enter the sender name and email, SMTP host, submission port, SMTP user
   and password in **Supabase Auth's custom SMTP settings**. Use the secure
   port and transport required by the provider. Do not put SMTP credentials
   in Choirspace, a Vercel build or an issue.
3. Enable custom delivery. Supabase's [default sender](https://supabase.com/docs/guides/auth/auth-smtp)
   restricts delivery to team addresses and has low limits. Configure
   custom SMTP before inviting singers. The local stack uses Mailpit
   without delivery to any external mailbox.

## Install the three templates

In [Auth email templates](https://supabase.com/docs/guides/auth/auth-email-templates),
replace the full HTML **source** for each matching action. Use the file
contents from this exact revision. Set a clear subject, for example the
subjects below.

| Supabase template | HTML source | Suggested subject |
|---|---|---|
| Invite user | [invite.html](../../supabase/templates/invite.html) | Choirspace invitation |
| Magic link | [magic-link.html](../../supabase/templates/magic-link.html) | Continue in Choirspace |
| Reset password | [recovery.html](../../supabase/templates/recovery.html) | Set your Choirspace password |

Keep the template variables, fragment beginning with `#token_hash=`, action
type and HTML escaping intact. The browser handles the fragment locally
and waits for **Continue securely**. Normal link previewing should leave
the one-time code unused. The recovery template also includes the code for
manual entry. Don't substitute a default confirmation link. Disable
tracking at the mail provider, including for retries. Never log email bodies,
codes, invitation URLs or authenticated network captures.

## Test each path

- After [deployment](VERCEL.md), send the first owner message using
  [the operator command](FIRST_OWNER.md). It uses the recovery template.
  Set a password and sign in. Use **Forgot password?** once to test a new
  reset. Try the fallback code in a separate test if links are rewritten.
- Invite a fresh address in **Admin → Members**. Resend before acceptance
  after the configured cooldown. Use the newest message in a different
  browser. Unconfirmed accounts receive another invitation. A confirmed
  account can receive a magic link. A normal singer must never gain
  administration rights.
- For an existing confirmed account with incomplete setup, use **Finish
  account setup** from sign-in. An unconfirmed invitee needs an invitation
  from an administrator. A public reset or continuation response does not
  confirm that an account exists or that mail was delivered.
- Check that the opened site is your production origin, emails are readable
  on mobile and desktop, and an expired or reused link offers a safe path
  back. Investigate provider rejections and rate limits in the
  [troubleshooting guide](../operations/TROUBLESHOOTING.md).
