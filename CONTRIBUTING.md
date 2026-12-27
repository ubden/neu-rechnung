# Contributing

Issues and pull requests are welcome in German, Turkish or English. Please never attach real invoices or customer data. `npm run demo` creates invented data you can use instead.

## Setup

You need Node.js 24 or newer.

```bash
npm ci
npm start          # compiles the rules, builds and opens the app
```

| Command | Purpose |
|---|---|
| `npm run dev` | UI in the browser with hot reload, data in `.dev-data` |
| `npm run demo` | creates demo data in `.dev-data` |
| `npm test` | all tests, about 20 seconds |
| `npm run typecheck` | TypeScript check |
| `npm run dist` | installer for the current system in `release/` |
| `npm run store` | package for the Microsoft Store from `release/win-unpacked`, needs the Windows SDK |
| `npm run notices` | rebuilds `THIRD_PARTY_NOTICES.md` after dependency changes |

To open the app with a separate data folder: `npx electron . --daten=/path/to/folder`

To try the cash register without a contract, start the simulated TSE with `node scripts/dev-tse.ts access.json` and paste the two values from that file into the app. `npm run dev` finds it by itself, the desktop app needs `--tse=http://127.0.0.1:5198`. Only addresses on this computer are accepted, and every receipt is marked as a test.

`node scripts/dev-devices.ts access.json` starts a simulated card terminal (ZVT), SumUp reader and Epson TSE. `npm run dev` finds them by itself, the desktop app needs `--geraete=zvt:5196,sumup:5195,epson:5194`. The head of the script shows how to make a payment fail or the connection drop. The tests never search a real network and never send anything to a real printer.

`node scripts/dev-shops.ts access.json` starts simulated shops (Shopify, Amazon, Gambio, xt:Commerce, modified, osCommerce) with a few invented orders and writes the credentials to that file. `npm run dev` finds them by itself, the desktop app needs `--shops=shopify:5190,amazon:5191`. The head of the script shows how to add refunds, cancel an order or make the services fail. The tests never call the real services.

## Layout

| Folder | Content |
|---|---|
| `src/core` | document model, exact amounts, tax cases, dated legal rules (`legal-rules.ts`) |
| `src/einvoice` | CII and UBL writers, reader, PDF embedding, GiroCode |
| `src/validation` | XML schema and official rules in a worker thread |
| `src/pdf` | PDF/A-3b renderer and templates |
| `src/db`, `src/service` | SQLite, document locking, audit log, business logic |
| `src/mail`, `src/export` | SMTP, IMAP, DATEV, DSFinV-K, archive |
| `src/tse` | security module of the cash register (fiskaly, Epson) |
| `src/shops` | orders from the online shops, reading and tax rules (`order.ts`), the PHP file for shops on their own web space (`connectorfile.ts`) |
| `src/devices` | card terminals (ZVT, SumUp), device search, raw data to printers |
| `src/main`, `src/preload` | Electron, updates (`update.ts`) |
| `src/ui` | React interface, texts in `i18n/messages.ts` and `i18n/en.ts` |
| `resources/rules` | official KoSIT and CEN files, unchanged |

## Rules for changes

- **Legal rules** need a primary source (law, BMF letter, standard) in the pull request. Dates and limits belong in `src/core/legal-rules.ts`.
- **Every text** needs German and Turkish (`messages.ts`) and English (`en.ts`). The type check fails if one is missing.
- **Cash only through the TSE.** A program that can record cash counts as a cash register in Germany and needs a certified security module (§ 146a AO, AEAO zu § 146a No. 1.2). Cash payments go through `src/service/till.ts` and nowhere else, and the module stays off by default.
- **Card payments** are written to `card_ops` before the order leaves the computer, and no document is created without a confirmed payment. After a lost connection the app asks the terminal first and the seller only if the terminal does not know.
- **Shop orders** become an invoice only if nothing is unclear. Every doubt gets a reason in `judge()` (`src/shops/order.ts`) and is shown to the user. One order never leads to two invoices.
- **Invoice output** must pass the matrix tests. Please also run the samples through the official [KoSIT validator](https://github.com/itplr-kosit/validator): `SAMPLES_DIR=/tmp/samples npm test` writes them.
- **Finalised documents** must stay unchangeable. Database changes need a migration that keeps old data readable.
- **No network calls** other than to services and devices the user has connected. The only exception is the update check in `src/main/update.ts`.

## New official rules

Put the new KoSIT release in its own folder under `resources/rules`, update the version in `src/validation/label.ts`, and run all tests. The app runs the official files unchanged. `tests/rules.test.ts` compares our results with a second XSLT processor. New rules change these results, so compare them with the official [KoSIT validator](https://github.com/itplr-kosit/validator) before you update `tests/fixtures/rule-messages.json`.

## Releases

1. Raise the version in `package.json`, `package-lock.json` and `src/service/app.ts`, and describe the changes in `CHANGELOG.md`. Users read this text when they click "What's new".
2. Push a tag such as `v0.2.0`. GitHub Actions builds the installers and creates a draft release. It stops if the tag and the version differ.
3. Install the files from the draft and try them, then publish the release. From that moment every installed copy finds the new version within half a day.
4. Run the workflow “Installierte Fassung” with the previous version. It installs that version on clean Windows, macOS and Linux machines, waits for the update from GitHub and checks that company, settings and invoices are unchanged.

Never replace the files of a published release. The checksums in `latest.yml` belong to exactly these files, so publish a new version instead.

To try an update without GitHub, serve a folder with `latest.yml` and the new installer on this computer and start the installed app with `--daten=/path/to/folder --update=5189` (the port of that server).
