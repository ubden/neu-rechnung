# Neu-Rechnung

[Deutsch](README.md) | [Türkçe](README.tr.md) | **English**

Desktop software for German e-invoices: write, validate, send and receive. Free, open source and local, with no account. The user interface is in German; English and Turkish are available in the settings.

![Writing an invoice with a live PDF preview](docs/images/de-editor.png)

## What it does

- **Writes e-invoices** as ZUGFeRD (PDF with embedded data) or XRechnung (CII and UBL). Every e-invoice runs through the official rules before it is finalised. An invalid one cannot be finalised.
- **Validates e-invoices**: drop an XML or PDF file. The report separates format errors, business rule violations and content errors.
- **Receives invoices** from files, saved e-mails or your mailbox (IMAP, read-only).
- **Sends invoices** through your own mail server (SMTP).
- **Templates**: five ready layouts with logo, bank details and GiroCode (EPC QR), plus an editor with live preview.
- **From quote to invoice**: quotes with optional items, order confirmations, delivery notes (partial deliveries too) and collective invoices. The app keeps track of what is still to be delivered and billed.
- **Open items, payment reminders and recurring invoices.**
- **Bank**: drop a statement file from your online banking (CAMT, MT940, CSV or Excel). The app suggests the matching invoice for payments, including early-payment discounts, part payments and collective transfers, and remembers recurring ones.
- **Expenses**: drop a receipt as a photo, PDF or e-invoice. From PDFs and e-invoices the app reads supplier, amount, date and VAT; for photos there are usually three fields to fill in.
- **Income and expense overview (EÜR)** in the order of the official Anlage EÜR form, with depreciation, 70 % business meals and mileage, as PDF and CSV for your tax adviser.
- **Quick sale**: scan or tap products, then sell by card, GiroCode or on invoice. Print on A4 or on 80 and 58 mm receipt paper; returns take a few clicks.
- **Card terminal and cash drawer**: connect them once under Settings, Devices. The amount goes to the terminal by itself and the document appears once the payment went through, also for returns, cancellations and open invoices. If the connection drops, the app asks the terminal whether the payment was made. The drawer opens for cash.
- **Cash register**, off until you need it: tap the banknote and see the change. Every transaction is signed by a TSE, either the Epson USB stick or microSD card or the fiskaly cloud, and the receipt carries the QR code. Includes float, cash expenses, daily closing, the details for registering with the tax office, the DSFinV-K 2.4 export with the TSE data and a cash book for DATEV. See [Limits](#limits) for the requirements.
- **Online shops**, off until you need them: orders from Shopify and Amazon arrive by themselves. One click writes all invoices that are ready and e-mails them to the customers or uploads them to the customer’s Amazon account. Refunds become invoice corrections. Anything unclear is shown with the reason instead of being guessed. Sales to other EU countries use the VAT rate of the destination, with the figures for the OSS return. Amazon also works without a registration, using the report from Seller Central.
- **Stock**: sales and delivery notes reduce stock, and a supplier's e-invoice can add to it. Count with a hand scanner, get a warning when goods run low, export an inventory list with values.
- **Labels**: price tags with barcode, unit price (Grundpreis) and deposit for common A4 sheets and label printers. The app continues on partly used sheets. Design your own labels with the mouse.
- **Time**: type "8-12, 13-16:30" or let the timer run. Customer, activity and rate are filled in from last time. Open time becomes an invoice with a timesheet attached in a few clicks, or a sheet for the customer to sign first.
- **Site measurement (Aufmaß)**: measure a room once and the app works out walls, ceiling, floor and perimeter; it also understands calculations such as "3,20 x 2,50 - 0,8". Items and prices come from the quote or order. Bill the measured quantity, also as a progress or final invoice, with the measurement sheet attached.
- **Labour costs for private customers** (section 35a EStG) appear on the invoice automatically once the share is known.
- **Several companies** in one app, each with its own database, numbers and backup.
- **Import from your old software**: customers and products from CSV or Excel, with columns recognised automatically.
- **Modules**: switch off what you do not need and it disappears from the menu.
- **Internal notes and attachments** on every document, CC and BCC, your own file names.
- **Cloud backup**, if you want it: encrypted, daily, with ready entries for Hetzner, IONOS, OVHcloud, AWS and Wasabi, or through an existing OneDrive, Dropbox, Nextcloud or iCloud folder.
- **DATEV export** (EXTF 700 posting batches for SKR03 and SKR04) and a ZIP archive of all documents.

It covers standard, partial, prepayment, final, cancellation, correction, credit and self-billing invoices (BT-3 codes 380, 381, 384, 389, 326, 875, 876, 877) and the common German VAT cases.

## Install

Download the file for your system from [Releases](https://github.com/ubden/neu-rechnung/releases/latest): Windows `.exe`, macOS `.dmg`, Linux `.AppImage`. On Windows, a double-click installs the app without questions or administrator rights and then starts it. Nothing else is needed, no Java, Docker or database. Updating or uninstalling keeps your invoices, on Windows in `%APPDATA%\Neu-Rechnung`. The files are not signed with a purchased certificate yet, so Windows and macOS show a warning. Each release has a `SHA256SUMS.txt`.

**Updates install themselves.** The app looks for a new version on GitHub, downloads it in the background and installs it when you quit, or right away with “Restart now” at the bottom left. You can switch this off under Settings → About. On macOS the app only tells you about a new version, because Apple requires a purchased certificate for self-installing updates.

## Validation

The app runs the official KoSIT rules for XRechnung 3.0.2 (2026-08-31), the EN 16931 rules 1.3.16 and the XML schemas, all on your machine. As of 2026-12-24:

- 108 of 108 generated sample invoices also pass the [official KoSIT validator](https://github.com/itplr-kosit/validator).
- The official XRechnung test suite runs without false alarms.
- 9 of 9 sample PDFs pass veraPDF as PDF/A-3b.

## Data and privacy

All data is in one folder on your computer (`%APPDATA%\Neu-Rechnung\Daten` on Windows). There is no telemetry, and the app connects only to your own mail server and, if you switch them on, to your own cloud storage, the TSE of the cash register, the card terminal, and Shopify or Amazon. Twice a day it asks GitHub for a new version; the request contains no identifier and none of your data, and you can switch it off. It searches your network for devices only when you click the button. The operating system encrypts mail passwords. Finalised documents are locked against changes, and a hash-chained log makes tampering detectable. If a new version converts the database, the old state stays in the folder `Vor dem Update` for 30 days. Backups are up to you: choose a folder under Settings and the app makes a daily copy, or set up the cloud backup there. It is encrypted with AES-256 before upload, and only your recovery file can open it.

## Limits

- This is not tax advice, and the software is not GoBD-certified.
- Microsoft 365 and Outlook.com do not allow mailbox access with a password. Import those files by hand.
- The DATEV export contains outgoing invoices, not self-billing or incoming ones. Do a test import with your tax adviser before you rely on it.
- The income and expense overview is not a tax return and does not replace a balance sheet. Line numbers follow the 2025 and 2026 forms. Private use of a company car, reserves and special depreciation are missing.
- Bank statements come in as files; there is no direct connection to banks. CSV files are recognised by their columns. This was tested with self-made samples, not with a real file from every bank.
- The app does not read text on photos. Expenses are not part of the DATEV export yet.
- Taking cash requires a certified security device (TSE) under [§ 146a AO](https://www.gesetze-im-internet.de/ao_1977/__146a.html). The app supports the Epson TSE and the fiskaly cloud TSE; you sign the paid fiskaly contract yourself. The Epson USB stick goes into the computer and needs the Epson driver for Windows. Epson receipt printers with a network connection take the microSD version. Swissbit and Diebold Nixdorf TSEs do not work because their interfaces are not open.
- **So far the cash register, TSEs, card terminals and cash drawer have only been tested against simulations, not real devices or accounts.** Try them in a separate test company first, with a fiskaly test key or an Epson developer TSE, and have your tax adviser look at the setup and the export before you record real cash. The DSFinV-K export was checked against the published specification, not with the tax authority’s audit software. Records from 2029 on require a newer version.
- One register per company. Tips, vouchers and several cashiers are missing.
- Card terminals must be on the network and offer the ZVT cash register interface, which your payment provider enables. The SumUp Solo works too. Terminals with only a serial or USB cable are not supported.
- The cash drawer must be connected to the receipt printer. Drawers with their own USB port do not work.
- **Shopify and Amazon have only been tested against simulations, not real accounts.** Start with a few orders and leave “Write invoices automatically” switched off at first.
- Shopify requires your own app in the Dev Dashboard, the steps are shown in the app. It hands out orders of the last 60 days. A business customer’s VAT ID only comes along if it is stored in the customer record or the company location.
- Automatic fetching from Amazon needs a Professional seller account and Amazon’s approval for names and addresses. Amazon decides on this itself and [requires](https://developer.amazonservices.com/policy-update-for-sp-api), among other things, an encrypted drive. If Amazon writes the invoices for you (VAT Calculation Service), do not use this module, or there will be two invoices.
- For refunds Amazon only reports its own bookings. The app suggests the amount and you confirm it. Invoice corrections are not uploaded to Amazon.
- Payouts and fees are not matched to the bank account, and no stock is reported back to Shopify. Orders are fetched while the app is open with that company.
- Goods stored abroad, for example shipped by Amazon from Poland, are only presented for review. You file the OSS return yourself.
- Labels and receipts are checked for size as PDF, but not on every label or receipt printer. Print a single label first. The old price and the lowest price of the last 30 days (§ 11 PAngV) come from the prices saved in the app.
- Time entries are for billing customers. They do not replace the statutory record of employees' working hours.
- Site measurement treats rooms as rectangles; enter slopes and other shapes as a calculation. The rules for not deducting small openings (VOB/C) only apply if VOB was agreed, and they differ by trade. The default deducts everything.
- Timesheets and measurement sheets are in German and are signed on paper.
- The cloud backup is tested against a simulated S3 storage and the examples published by AWS, not yet with an account at every provider.
- One user, one computer.
- macOS and Linux builds are produced automatically but have had little testing.

## Help

Write to [support@ubden.com](mailto:support@ubden.com). Version and operating system are shown under Settings, About.

## Contributing and licence

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md). Licensed under [Apache-2.0](LICENSE). Validation uses SaxonJS by Saxonica, which is free but not open source. All third-party components are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). If you redistribute the program, keep the [NOTICE](NOTICE) file.

Amazon, DATEV, Epson, fiskaly, Shopify, SumUp, ZUGFeRD and XRechnung are names of their respective owners. This project is not affiliated with them.

Powered by [Ubden®](https://www.ubden.com/)
