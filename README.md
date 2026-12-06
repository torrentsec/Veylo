# Veylo

_A T-money card reader._

Read a Korean **T-money** transit card (or another KS X 6924 card, like Cashbee) to see:

- **Balance**: current stored value, card number, user type, issue and expiry dates
- **History**: recent payments and top-ups with amount, balance after, and time
- **Advanced**: raw data, including every purse-info field with its offset and raw bytes,
  the SELECT response TLV tree, a hex dump of each transaction record, the
  proprietary `90 78` records, and the full APDU log

This branch holds the **web app** (`web/`, TypeScript + React + Vite, deployed on
Cloudflare Workers). The mobile apps that scan the card are in development on
their own branches:

| Branch | App | Reads the card with |
|---|---|---|
| [`android`](../../tree/android) | Kotlin, Jetpack Compose | IsoDep over NFC |
| [`ios`](../../tree/ios) | Swift, SwiftUI | Core NFC (ISO 7816) |

All apps share one decoder design and one export format, **`tmoney-dump/1`** JSON.
See [`docs/PROTOCOL.md`](docs/PROTOCOL.md) for the commands, byte layouts and dump format.
Every card command is an unauthenticated read, and nothing is written to the card.

## Why the web app can't scan

Browsers' [Web NFC](https://developer.mozilla.org/docs/Web/API/Web_NFC_API) API
(Chrome on Android only) supports NDEF tags only. It can't send the ISO 7816 APDUs
a T-money chip needs. The web app instead decodes a scan exported from a mobile app
(drop the `.json` on the page). It also has a **Load sample data** button with a
synthetic card, so you can try the UI.

## Develop

Requires Node.js 22.18 or later.

```bash
cd web
npm install
npm run dev      # http://localhost:5173
npm test         # decoder tests (vitest)
npm run build    # production build
```

## Deploy (Cloudflare Workers)

The site is served as [Workers static assets](https://developers.cloudflare.com/workers/static-assets/)
in single-page-app mode. Configuration is in `web/cloudflare.config.ts`.

```bash
cd web
npx cf auth login   # once
npm run deploy      # builds and deploys with `cf deploy`
```

## Accuracy

The byte layouts come from public reverse-engineering (mainly
[Metrodroid](https://github.com/metrodroid/metrodroid)), not an official spec.
Balance, card number, dates, amounts and times are well established. Labels such as
user type and transaction type are best-effort. Check them against the raw bytes in
the Advanced pane. The tests use a **synthetic** card built to the documented layout.
They haven't been checked against a real card yet. If a real scan decodes
oddly, compare the export against `docs/PROTOCOL.md`.
