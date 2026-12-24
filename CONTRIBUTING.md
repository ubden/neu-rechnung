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
| `npm run notices` | rebuilds `THIRD_PARTY_NOTICES.md` after dependency changes |

To open the app with a separate data folder: `npx electron . --daten=/path/to/folder`

To try the cash register without a contract, start the simulated TSE with `node scripts/dev-tse.ts access.json` and paste the two values from that file into the app. `npm run dev` finds it by itself, the desktop app needs `--tse=http://127.0.0.1:5198`. Only addresses on this computer are accepted, and every receipt is marked as a test.

## Layout

| Folder | Content |
|---|---|
| `src/core` | document model, exact amounts, tax cases, dated legal rules (`legal-rules.ts`) |
| `src/einvoice` | CII and UBL writers, reader, PDF embedding, GiroCode |
| `src/validation` | XML schema and official rules in a worker thread |
| `src/pdf` | PDF/A-3b renderer and templates |
| `src/db`, `src/service` | SQLite, document locking, audit log, business logic |
| `src/mail`, `src/export` | SMTP, IMAP, DATEV, DSFinV-K, archive |
| `src/tse` | security module of the cash register (fiskaly) |
| `src/main`, `src/preload` | Electron |
| `src/ui` | React interface, texts in `i18n/messages.ts` and `i18n/en.ts` |
| `resources/rules` | official KoSIT and CEN files, unchanged |

## Rules for changes

- **Legal rules** need a primary source (law, BMF letter, standard) in the pull request. Dates and limits belong in `src/core/legal-rules.ts`.
- **Every text** needs German and Turkish (`messages.ts`) and English (`en.ts`). The type check fails if one is missing.
- **Cash only through the TSE.** A program that can record cash counts as a cash register in Germany and needs a certified security module (§ 146a AO, AEAO zu § 146a No. 1.2). Cash payments go through `src/service/till.ts` and nowhere else, and the module stays off by default.
- **Invoice output** must pass the matrix tests. Please also run the samples through the official [KoSIT validator](https://github.com/itplr-kosit/validator): `SAMPLES_DIR=/tmp/samples npm test` writes them.
- **Finalised documents** must stay unchangeable. Database changes need a migration that keeps old data readable.
- **No network calls** other than to the user's mail server.

## New official rules

Put the new KoSIT release in its own folder under `resources/rules`, update the version in `scripts/build-rules.mjs` and `src/validation`, and run all tests. The build stops if the IBAN function that is replaced for SaxonJS has changed.

## Releases

Raise the version in `package.json` and push a tag such as `v0.1.0`. GitHub Actions builds the installers and creates a draft release for a person to check and publish.
