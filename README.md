# Veylo

_A T-money card reader for web, Android and iOS._

Read a Korean **T-money** transit card (or another KS X 6924 card, like Cashbee) to see:

- **Balance**: current stored value, card number, user type, issue and expiry dates
- **History**: recent payments and top-ups with amount, balance after, and time
- **Advanced**: raw data, including every purse-info field with its offset and raw bytes,
  the SELECT response TLV tree, a hex dump of each transaction record, the
  proprietary `90 78` records, and the full APDU log

| Platform | Reads the card? | Stack |
|---|---|---|
| `android/` | ✅ IsoDep over NFC | Kotlin, Jetpack Compose |
| `ios/` | ✅ Core NFC (ISO 7816) | Swift, SwiftUI |
| `web/` | ❌ (see below), opens scans exported from the apps | TypeScript, React, Vite |

All three share one decoder design (`ksx6924.ts`, `Ksx6924.kt`, `KSX6924.swift`) and
one export format, **`tmoney-dump/1`** JSON. See [`docs/PROTOCOL.md`](docs/PROTOCOL.md)
for the commands, byte layouts and dump format.

The apps only *read*. Every command is an unauthenticated read, and nothing is written to the card.

## Why the web app can't scan

Browsers' [Web NFC](https://developer.mozilla.org/docs/Web/API/Web_NFC_API) API
(Chrome on Android only) supports NDEF tags only. It can't send the ISO 7816 APDUs
a T-money chip needs. The web app instead decodes a scan exported from either
mobile app (**Export** → share the `.json` → drop it on the page). It also has a
**Load sample data** button with a synthetic card, so you can try the UI.

## Web

```bash
cd web
npm install
npm run dev      # http://localhost:5173
npm test         # decoder tests (vitest)
npm run build    # static site in web/dist, host anywhere
```

## Android

Requires Android Studio (or the Android SDK, platform 35) and a phone with NFC.

```bash
cd android
./gradlew installDebug          # or open the folder in Android Studio and Run
./gradlew testDebugUnitTest     # decoder unit tests
```

Open the app and hold the card against the back of the phone. The app also launches
when you tap a card while it's closed.

## iOS

Requires a Mac with Xcode 15+, an iPhone 7 or newer, and a **paid Apple Developer
account**: the NFC Tag Reading capability isn't available to free accounts.

```bash
cd ios
brew install xcodegen
xcodegen                 # generates TMoneyReader.xcodeproj, Info.plist, entitlements
open TMoneyReader.xcodeproj
```

In Xcode, choose your team under *Signing & Capabilities*, then run on a real device
(the simulator has no NFC). Tap **Scan card** and hold the card near the top of the phone.

The AIDs the app may SELECT are listed in `project.yml`
(`com.apple.developer.nfc.readersession.iso7816.select-identifiers`). Core NFC
refuses any AID that isn't listed there.

## Accuracy

The byte layouts come from public reverse-engineering (mainly
[Metrodroid](https://github.com/metrodroid/metrodroid)), not an official spec.
Balance, card number, dates, amounts and times are well established. Labels such as
user type and transaction type are best-effort. Check them against the raw bytes in
the Advanced pane. The tests use a **synthetic** card built to the documented layout.
They haven't been checked against a real card yet. If a real scan decodes
oddly, export it and compare it against `docs/PROTOCOL.md`.
