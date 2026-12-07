# Fima Coffee House Rewards

A prototype loyalty card: customers sign in using an emailed link and show a QR code; staff scan or enter it to add stamps and redeem rewards. The backend uses a local JSON store by default or PostgreSQL when configured. Customer accounts use Supabase Auth in either mode.

## Configure Supabase for test sign-in

1. Use a separate Supabase project for testing. In its SQL Editor, run the entire `db/schema.sql` file. It is additive and can be rerun on the existing test database; it adds the marketing-preference columns without deleting existing cards. Back up your database first.
2. Enable email sign-in and email confirmation in Supabase Auth. The default **Magic Link** and **Confirm signup** email templates work; no template change is needed. Under **Authentication → URL Configuration**, add the full HTTPS app origin (with `/` at the end) to the Redirect URLs. For a Codespace test, use its current forwarded HTTPS address; a changed Codespace address must also be added. The app requests a redirect to the origin it is opened on. A disallowed redirect can fall back to the configured Site URL instead of your test app.
3. Find your project URL and **publishable or legacy anon key** in your project's Connect/API settings. These are public client configuration; never use a secret or service-role key as `SUPABASE_ANON_KEY`. Never expose the database connection string in browser code or commit it.
4. Supabase's built-in email service is for testing: it sends only to organisation team members and has a low email rate limit. Set up custom SMTP or an Auth Send Email hook before testing with other addresses or launching. Check Supabase's current limits and sender requirements.

Requires Node.js 18 or newer. In a terminal, install the dependencies and set the environment for the server. In a new shell, also supply the database connection string if you want the hosted database:

```sh
npm install
read -r -s -p "Database URL: " DATABASE_URL; echo
export DATABASE_URL
read -r -p "Supabase project URL: " SUPABASE_URL
export SUPABASE_URL
read -r -s -p "Supabase publishable or anon key: " SUPABASE_ANON_KEY; echo
export SUPABASE_ANON_KEY
npm start
```

Paste each value only at its prompt. Do not put a password, connection string or private key in chat or Git. In a deployment, set values through the host's environment/secret settings. `SUPABASE_URL` and `SUPABASE_ANON_KEY` are exposed to the browser by design; `DATABASE_URL` is not. Set `STAFF_PASSCODE` on the backend to change the prototype default (`1234`); changing it alone is not production-grade security.

Open `http://localhost:3000`. Run `npm test` for automated tests. They simulate Supabase Auth and PostgreSQL; they do not send a real email or connect to a real Supabase project. Test sign-up, returning sign-in and recovery with real test email addresses and the configured project as a separate step. Supabase's email-link flow and iPhone clipboard/installed-app behaviour have not been verified against a live Supabase project by these tests.

## Customer and staff flow

1. A customer enters their email, optionally selects the marketing checkbox, and receives a single-use sign-in link. In a normal browser they can open the link; Supabase redirects them to the app. On an iPhone home-screen app, an email link may open in Safari instead of the app. To sign in inside the installed app, copy the **unused** link from the email, return to the app, paste it into the sign-in screen and select **Continue in this app**. Keep the link private like a password; it is a one-time login credential and should never be shared or pasted into chat. Don't tap the link first: opening it consumes it. If the link is expired or already used, request another.
2. Their verified Supabase account ID identifies their rewards card. The session is remembered on that device; after sign-out or session expiry they verify their email again. They can use the same email on another device to access the same card. If the link opens in a separate browser, that browser has its own session and a new customer is asked to review the optional marketing preference there. The original home-screen app will not automatically be signed in.
3. The optional marketing preference is recorded once when the account's card is created. Signing in again does not overwrite it. The customer can change it under **Rewards → Email preferences**. The database records the choice, time and wording version. This app does not send marketing emails; a separate compliant sending and unsubscribe process would be needed before using that preference for campaigns.
4. The customer chooses **Show my code**. Staff select **Staff**, enter the passcode, then choose **Start camera scan** and allow camera access. Alternatively, type the customer code and select **Lookup**. Choose **Add stamp** or **Redeem**; the customer card updates after the QR dialog is closed. An unknown customer code returns a not-found message and never creates a card.

The previous anonymous device-only test cards remain in the database but are **not automatically linked** to a new email account. New accounts begin with a new card. There is no automated migration or recovery for those old test cards; do not assume their stamps have transferred. Do not use real customer data while this is a prototype.

Both devices must reach the same running backend. Camera access requires HTTPS (or localhost), camera permission, and a browser with camera support. Manual entry remains available.

## Install the PWA on a phone

This is an installable web app, not an app-store build. The Node server must be running and reachable through HTTPS from the phone; Supabase stores the data but does not host this server. Use the same HTTPS address for both devices. On Android, open the address in Chrome and use its menu to choose **Install app** or **Add to Home screen**. On iPhone, open it in Safari, tap **Share**, then **Add to Home Screen**. Labels may vary with browser and OS versions.

A Codespace forwarded HTTPS port can be used temporarily for testing; ensure the phone can access it. The app stops working when the Codespace/server stops. A public port exposes this prototype and its staff sign-in, so use dummy data only and make the port private afterwards. For continued testing, use a stable HTTPS address and a running backend.

The app needs a network connection for sign-in, the card, QR, stamps and redemption. Its service worker caches only a generic offline message, not customer or API data. On iOS the home-screen app may have a separate session from Safari: sign in again with the same email to recover the same card. Icons are derived from the supplied 225×225 logo; a larger source would look sharper.

## Staff passcode attempt limit

Staff continue to use the same shared passcode; no individual accounts are required. Fifteen incorrect passcode attempts from the same network address within 15 minutes lock staff requests from that address for 15 minutes, even if the correct passcode is then supplied. A correct passcode before lockout resets that address's failures. The limit covers sign-in, lookup, stamping and redemption. Devices sharing a shop network can share the lockout, while different network addresses are counted separately; a distributed attacker can use multiple addresses, so this is not complete protection. Vercel's forwarded client address is used only on Vercel; other hosting uses the direct socket address.

With PostgreSQL, counters are shared across serverless instances and require the `staff_passcode_attempts` table in `db/schema.sql`. Its row-level security is enabled, public roles have no access, and it stores no passcodes or plaintext addresses. Expired counters are periodically deleted. If the database is unavailable, staff access fails closed. Local JSON development uses an in-memory limiter, reset when the server restarts. As before, only verified customer registration creates a new loyalty card; staff lookup, stamping and redemption do not create unknown cards.

## Vercel test deployment

Vercel supports this Express app as a function and serves PWA files from `public/`. The `vercel.json` includes runtime files and revalidation headers for the service worker and manifest. You do not need to purchase a domain; a Vercel-provided HTTPS address is sufficient for testing.

**Use only a separate Supabase test project and dummy data.** This prototype is not ready for real customers or unprotected public use. In particular, staff access is still a shared passcode without brute-force protection. Use Vercel Deployment Protection where available, limit who can access the demo, and check the terms of your chosen Vercel plan for the intended demo. Depending on protection settings, testers may need to authenticate with Vercel and iPhone PWA installation or sign-in can require additional testing.

1. Create a separate Supabase test project, run `db/schema.sql`, enable email sign-in and confirmations, and note the project's public URL, publishable/anon key and transaction-pooler database connection string. The default email service sends only to organisation team members and has a low rate limit; a custom SMTP provider is needed to test with arbitrary addresses. Don't put credentials in Git or chat.
2. In Vercel, import the GitHub repository and choose the Express framework if asked. Keep Vercel system environment variables enabled (the default), so the server recognises the hosted environment. Use the project root; do not set an output directory. Before deploying, set these environment variables in the Vercel project settings for the environments you intend to use (Preview and/or Production):
   - `DATABASE_URL` — the Supabase **test** database's transaction-pooler URI. Treat as secret.
   - `SUPABASE_URL` — the Supabase project URL.
   - `SUPABASE_ANON_KEY` — the public publishable or legacy anon key, **never** the service-role or secret key.
   - `STAFF_PASSCODE` — a new random staff passcode with at least 8 characters. Treat as secret. A strong passcode does not replace proper staff authentication or rate limiting.
3. Deploy, then add the deployed HTTPS app address (including trailing `/`) under Supabase **Authentication → URL Configuration → Redirect URLs**. If using Vercel deployment URLs, each different preview address needs to be allowed; use a stable assigned production address for repeat testing. A change of origin requires a new sign-in and installation; the same verified email still identifies the same account in the same Supabase project.
4. Open the HTTPS app, test email-link sign-in with an eligible test email, marketing preferences, the QR, scanning and redemption. Install on a phone as described above. Use only dummy data. Verify the database is updating and survives a redeployment; then check the offline message and sign-in recovery. Environment-variable changes require a redeployment.

On Vercel the app intentionally refuses to start unless all four settings are present and the staff passcode is non-default and at least eight characters. It never falls back to local JSON if database settings are missing or the database is unavailable. Automated tests cover this fail-closed configuration and the application's API behaviour, but a real Vercel/Supabase deployment still needs an end-to-end test.

## Before using with real customers

This is a prototype, not a production-ready system. Staff authentication and rate limiting, privacy information, marketing compliance and unsubscribe handling, email delivery, monitoring, secure hosting, and tested backups/recovery are needed before real-world use. Local `data/store.json` is development-only and can be lost on ephemeral hosting. Supabase and other hosting products also need appropriate backup, availability and recovery plans. Do not expose administrative database or Supabase keys to the browser. Review row-level security and access policies in Supabase before deploying.
