# Fima Coffee House Rewards

A prototype loyalty card: customers show a QR code, and staff scan it to add stamps or redeem a coffee. The Node.js server generates the QR and stores rewards in a local JSON file.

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

Both devices must reach the same running server. Camera access requires HTTPS (or localhost) and a browser supporting `BarcodeDetector`; some browsers, including Safari versions without this API, must use manual entry. A plain static website host cannot run the API.

## Before using with real customers

This is a prototype, not a production-ready system. The default passcode is publicly known; changing it alone does not make the app secure. Staff authentication, rate limiting, customer accounts and recovery, robust storage/backups, and deployment security are needed before real-world use. The customer ID currently lives only in that browser's local storage: clearing it or changing devices loses access to the card. The server stores data in `data/store.json`, which must be retained and backed up; ephemeral hosting can lose it on restart or redeployment. A public deployment also needs HTTPS and a persistent backend accessible to both devices.
