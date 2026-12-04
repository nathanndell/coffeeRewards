# Fima Coffee House Rewards

A prototype loyalty card: customers show a QR code, and staff scan it to add stamps or redeem a coffee. The Node.js server generates the QR and stores rewards in a local JSON file by default or in PostgreSQL when configured.

## Run locally

Requires Node.js 18 or newer.

```sh
npm install
npm start
```

Open `http://localhost:3000`. Run the automated QR and API checks with `npm test`.

1. On the customer's device, choose **Show my code**.
2. On the staff device, choose **Staff**, enter the passcode (the prototype default is `1234`), then choose **Start camera scan** and allow camera access. Alternatively, type the displayed customer code and select **Lookup**.
3. Choose **Add stamp** or **Redeem**. The customer card updates after the QR dialog is closed.

Both devices must reach the same running server. Camera access requires HTTPS (or localhost), camera permission, and a browser with camera support. The scanner uses a bundled QR decoder, including on browsers without `BarcodeDetector`; manual entry remains available. A plain static website host cannot run the API.

## Install the PWA on a phone

This is an installable web app, not an app-store build. The Node server must be running and reachable through HTTPS from the phone; Supabase stores the data but does not host this server. Use the same HTTPS address for both devices. On Android, open the address in Chrome and use its menu to choose **Install app** or **Add to Home screen**. On iPhone, open it in Safari, tap **Share**, then **Add to Home Screen**. Labels may vary with browser and OS versions.

A Codespace forwarded HTTPS port can be used temporarily for testing; make sure the phone can access it, and remember the app stops working when the Codespace/server stops. A publicly accessible port exposes this prototype and its known default staff passcode, so use dummy data only and make the port private again afterwards. For continued testing, use a stable HTTPS address and a running backend.

The installed app needs a network connection to fetch a card, display its QR, add stamps and redeem. The service worker caches only a generic offline message, not customer or API data. If a connection fails while the app is already open, it warns that the displayed card may be out of date. Camera scanning still depends on camera support and permission; if unavailable, use manual entry.

Customer identity currently lives in browser storage, tied to the app's origin and storage context. Changing the URL, clearing storage, changing phones, or installing on iOS (where the home-screen app can have separate storage from Safari) may create a new test card. Customer recovery and account support are needed before using real rewards. Icons are derived from the supplied 225×225 logo; a larger source would look sharper.

## Connect a Supabase PostgreSQL database for testing

The Node backend must continue running: the app does not connect directly to Supabase. Use a separate Supabase project for test data.

1. In the Supabase SQL editor, run `db/schema.sql`. It creates the reward table and enables row-level security; the frontend must not be given direct database privileges.
2. In Supabase, find the **Postgres connection string** under Connect. For serverless/IPv4 environments, use the transaction pooler if appropriate, with SSL enabled. This is a **server-side secret**, not a browser setting or an API key. Never commit it or share it in chat.
3. Set `DATABASE_URL` in the backend's environment, then start `npm start`. For a temporary local shell, you can enter it without echoing it or saving it in shell history:

   ```sh
   read -r -s -p "Database URL: " DATABASE_URL; echo
   export DATABASE_URL
   npm start
   ```

   Use your host's secret/environment-variable settings when deploying instead. The server logs whether it is using PostgreSQL or local JSON. If the connection fails, requests fail rather than silently using local data. The SQL adapter test uses an in-memory PostgreSQL emulator; it does not replace testing with an actual Supabase project.

The Supabase database starts empty: existing `data/store.json` test rewards are not migrated automatically. Without `DATABASE_URL`, the local JSON prototype remains available for development. The prototype staff passcode can be overridden with `STAFF_PASSCODE` on the server, but this is not production-grade authentication.

## Before using with real customers

This is a prototype, not a production-ready system. The default passcode is publicly known; changing it alone does not make the app secure. Staff authentication, rate limiting, customer accounts and recovery, robust storage/backups, and deployment security are needed before real-world use. The customer ID currently lives only in that browser's local storage: clearing it or changing devices loses access to the card. When using local mode, the server stores data in `data/store.json`, which must be retained and backed up; ephemeral hosting can lose it on restart or redeployment. A hosted database also needs an appropriate backup and recovery plan. A public deployment also needs HTTPS and a persistent backend accessible to both devices.
