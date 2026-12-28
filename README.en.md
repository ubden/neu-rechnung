# Neu-Rechnung: free, open-source invoicing software for German e-invoices (XRechnung, ZUGFeRD)

[Deutsch](README.md) | [Türkçe](README.tr.md) | **English**

![Neu-Rechnung: write, validate, send and receive XRechnung and ZUGFeRD, no subscription and no cloud](docs/images/en-hero.png)

[![Tests](https://github.com/ubden/neu-rechnung/actions/workflows/test.yml/badge.svg)](https://github.com/ubden/neu-rechnung/actions/workflows/test.yml) [![Version](https://img.shields.io/github/v/release/ubden/neu-rechnung?label=Version)](https://github.com/ubden/neu-rechnung/releases/latest) [![Licence](https://img.shields.io/badge/Licence-Apache--2.0-0b6e4f)](LICENSE) ![Windows, macOS, Linux](https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-0b6e4f)

**Write, validate, send and receive XRechnung and ZUGFeRD (Factur-X).** Quotes, payment reminders, bank matching, an income and expense overview (EÜR) and DATEV export are included; a cash register, stock and online shops are there if you want them. The app runs on your own computer: no account, no subscription, no invoice limit. Made for freelancers, small businesses, trades and shops in Germany.

### [Download Neu-Rechnung for free](https://github.com/ubden/neu-rechnung/releases/latest)

For Windows, macOS and Linux. The app starts in German; you choose English in the settings. More pictures and the three steps are on the [product page](https://www.ubden.com/services/software-development/products/neu-rechnung).

### [Try the demo in your browser](https://ubden.github.io/neu-rechnung/?lang=en)

Nothing to install, no sign-up, with a made-up company. What you enter stays in the browser and is gone once you close the tab.

[Why](#what-makes-neu-rechnung-different) · [Comparison](#how-it-compares) · [Features](#features) · [Install](#install) · [Server](#for-several-people-and-your-phone) · [Questions](#frequently-asked-questions) · [Limits](#limits)

> **E-invoicing is mandatory in Germany:** businesses have had to be able to receive e-invoices since 1 January 2025. For invoices issued to other businesses in Germany, the transition period ends on 31 December 2026, or on 31 December 2027 if last year's turnover was no more than €800,000 ([section 27 (38) UStG, in German](https://www.gesetze-im-internet.de/ustg_1980/__27.html)). Small businesses under section 19 (Kleinunternehmer) may keep issuing other kinds of invoices, but they must be able to receive e-invoices too.

## What makes Neu-Rechnung different

- **Faulty e-invoices do not go out.** Every e-invoice runs through the official KoSIT rules before it is finalised. If it fails, the app tells you what is missing. 108 of 108 sample invoices also pass the [official validator](#validation).
- **Your figures stay with you.** Invoices, customers and receipts are in one folder on your computer. No account, no telemetry. There is a cloud backup only if you switch it on, encrypted with your own key.
- **Free, with no catch.** Every feature, as many invoices, customers and companies as you like. The source code is under Apache-2.0. Costs only arise with third parties, for example for the security device (TSE) of a cash register.
- **As little typing as possible.** The app reads supplier, amount and date from PDFs and e-invoices, suggests the matching invoice for bank payments and remembers what comes back regularly.
- **One app instead of many.** Quotes, invoices, reminders, expenses, bank, EÜR, stock, labels, time, site measurement, cash register and online shops. Switch off what you do not need and it disappears from the menu.
- **Double-click and go.** No Java, LibreOffice, Docker, database or administrator rights. Updates arrive by themselves.
- **Together, if you like.** As your own [server](docs/server.md) (beta), Neu-Rechnung runs in the browser and on the phone, with users and roles. The data still stays with you.

![Writing an invoice with a live PDF preview](docs/images/en-editor.png)

## How it compares

As of 2026-12-29, based on what the vendors state on their own pages.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/en-vergleich-dunkel.png">
  <img alt="Neu-Rechnung, Fakturama, Rechly Desktop, Lexware Office and sevdesk compared by price, open source, location of the data, e-invoices, reminders, online shops, cash register, bank, VAT and phone. Everything is also written out in the table below." src="docs/images/en-vergleich.png">
</picture>

<details>
<summary>The comparison as a table with all details</summary>

| | Neu-Rechnung | Fakturama | Rechly Desktop | Lexware Office | sevdesk |
|---|---|---|---|---|---|
| Price | **€0** | €0 | €0 | from €7.90 a month, with e-invoices from €12.90 | 3 invoices a month free, then €11.90 a month, from €8.90 with a 24-month term |
| Open source | **yes, Apache-2.0** | yes | yes, AGPL-3.0 | no | no |
| Where the data is | **on your computer or your server** | on your computer | on your computer | with the vendor (cloud) | with the vendor (cloud) |
| Runs on | Windows, macOS, Linux, browser with your own server | Windows, macOS, Linux | Windows, macOS | browser, Android, iOS | browser, mobile apps |
| Also needs | **nothing** | LibreOffice or OpenOffice | nothing | nothing | nothing |
| XRechnung and ZUGFeRD | yes | yes | yes | yes | yes |
| Payment reminders | yes, three levels | yes | overview of overdue invoices, levels in the web version | yes | yes, with levels, from plan Buchhaltung |
| Online shops | Shopify, Amazon, Gambio, xt:Commerce, modified, osCommerce ¹ | xt:Commerce, modified, Gambio, osCommerce, WooCommerce in testing | – | through extensions | through partner integrations |
| Cash register with TSE | **Epson, fiskaly** ¹ | – | – | – | – |
| Bank transactions | statement as a file, any number of accounts. Direct fetch (FinTS) with your own registration ¹ | – | – | online banking | online banking, from plan Buchhaltung |
| Cash book (Kassenbuch) | yes | – | – | yes, from plan L | [yes](https://hilfe.sevdesk.de/de/articles/9360787-kassenbuch), from plan Buchhaltung |
| Advance VAT return (Umsatzsteuer-Voranmeldung) | figures and a file to upload in Mein ELSTER. Direct filing with your own developer access ¹ | through partner software | – | yes, from plan L | yes, from plan Buchhaltung |
| Phone app | with your own server, installed from the browser ¹ | – | web version | yes | yes |

</details>

– : not stated on the pages listed. ¹ Not yet tested with real devices, shops or a real submission, see [Limits](#limits). Prices without VAT and without limited-time discounts.

Sources (in German): Fakturama ([features](https://www.fakturama.info/), [download](https://www.fakturama.info/download/), [version 2.2.0](https://www.fakturama.info/version-2-2-0/)), [Rechly Desktop](https://rechly.de/desktop), [Lexware Office](https://www.lexware.de/preise/), sevdesk ([prices](https://sevdesk.de/preise/), [integrations](https://sevdesk.de/integrationen/)). Something out of date? Please open an [issue](../../issues) and we will correct it.

**When another product suits you better:** you want to file the advance VAT return without Mein ELSTER and without developer access of your own, connect your bank account online without registering for it yourself or work from your phone without setting up a server of your own. Cloud services such as Lexware Office and sevdesk are made for that.

## A look inside

| | |
|---|---|
| ![Overview with open items and revenue](docs/images/en-home.png)<br>**Overview:** open items, overdue amounts, revenue | ![Received e-invoice with a content error explained](docs/images/en-pruefung.png)<br>**Incoming:** readable e-invoice, errors explained |
| ![Bank accounts, PayPal and cash book with their balances](docs/images/en-konten.png)<br>**Bank and cash:** all accounts with their balance | ![Advance VAT return with amount, deadline and file for ELSTER](docs/images/en-ustva.png)<br>**VAT return:** amount, deadline, file for ELSTER |
| ![Income and expenses per month and by line of the official form](docs/images/en-profit.png)<br>**Income and expenses:** in the order of the official form | ![Orders from the online shops, ready to invoice](docs/images/de-shops.png)<br>**Online shops:** one click, all invoices (German screen) |
| ![Bank page with fetched transactions and matching suggestions](docs/images/en-kontoabruf.png)<br>**Bank connection (beta):** transactions straight from the bank | ![Advance VAT return with the button for sending it directly to ELSTER](docs/images/en-elster.png)<br>**ELSTER (beta):** file the VAT return directly |
| ![Archive, log check, procedure documentation and month closing on one page](docs/images/en-ordnung.png)<br>**Tax audit:** everything needed on one page | ![Users with their roles, from owner to tax audit](docs/images/en-benutzer.png)<br>**Users:** everyone with their own role |

All companies and people in the pictures are invented.

## Features

### Invoices and e-invoices

- **Writes e-invoices** as ZUGFeRD (PDF with embedded data) or XRechnung (CII and UBL). Every e-invoice runs through the official rules before it is finalised. An invalid one cannot be finalised.
- **Validates e-invoices**: drop an XML or PDF file. The report separates format errors, business rule violations and content errors.
- **Receives invoices** from files, saved e-mails or your mailbox (IMAP, read-only).
- **Sends invoices** through your own mail server (SMTP).
- **Templates**: five ready layouts with logo, bank details and GiroCode (EPC QR), plus an editor with live preview.
- **From quote to invoice**: quotes with optional items, order confirmations, delivery notes (partial deliveries too) and collective invoices. The app keeps track of what is still to be delivered and billed.
- **Open items, payment reminders and recurring invoices.**
- **Internal notes and attachments** on every document, CC and BCC, your own file names.

It covers standard, partial, prepayment, final, cancellation, correction, credit and self-billing invoices (BT-3 codes 380, 381, 384, 389, 326, 875, 876, 877) and the common German VAT cases.

### Money and tax

- **Bank accounts**: the IBAN from the setup is your default account and appears on every invoice, in the GiroCode and in the e-invoice. Further accounts only need their IBAN. You can choose another one for a single invoice, and every payment shows where the money arrived. PayPal and credit cards fit into the list too.
- **Statements**: drop a statement file from your online banking (CAMT, MT940, CSV or Excel). The app recognises the account from the file.
- **Filing directly with ELSTER (beta)**, off until you need it: VAT returns, corrections, the permanent extension and the special prepayment go to the tax office from within the app. The official check runs first, and the transfer ticket and protocol are kept. You need your own developer access at ELSTER and the tax administration’s ERiC software. It does not come with the app, and your application may be declined. For most people the file remains the easier way.
- **Bank connection (FinTS, beta)**, off until you need it: transactions come straight from your German bank at the push of a button or daily, approved in the banking app or with photoTAN or chipTAN. For this you apply once for a free registration number from the German banking industry committee; the app guides you through the steps. It only reads and cannot transfer money.
- **Cash book**, off until you need it: for businesses that take cash now and then and write a receipt by hand. Balance, payments for invoices, expenses, bank deposits, counting and a monthly sheet as PDF. Entries can only be reversed with a counter-entry.
- **Advance VAT return (Umsatzsteuer-Voranmeldung)**: the app works out the figures from invoices and expenses, names the deadline and creates the file to upload in Mein ELSTER. It shows the documents behind every figure. You submit it there yourself. The app suggests the matching invoice for payments, including early-payment discounts, part payments and collective transfers, and remembers recurring ones.
- **Expenses**: drop a receipt as a photo, PDF or e-invoice. From PDFs and e-invoices the app reads supplier, amount, date and VAT; for photos there are usually three fields to fill in.
- **Income and expense overview (EÜR)** in the order of the official Anlage EÜR form, with depreciation, 70 % business meals and mileage, as PDF and CSV for your tax adviser.
- **DATEV export** (EXTF 700 posting batches for SKR03 and SKR04) and a ZIP archive of all documents.
- **Records in order for a tax audit**: close months, after which corrections are only possible as counter entries. The app fills in the German procedure documentation (Verfahrensdokumentation) from your settings and keeps every version. The archive contains all lists with an index.xml following the description standard of the tax authorities.

### Trades and services

- **Time**: type "8-12, 13-16:30" or let the timer run. Customer, activity and rate are filled in from last time. Open time becomes an invoice with a timesheet attached in a few clicks, or a sheet for the customer to sign first.
- **Site measurement (Aufmaß)**: measure a room once and the app works out walls, ceiling, floor and perimeter; it also understands calculations such as "3,20 x 2,50 - 0,8". Items and prices come from the quote or order. Bill the measured quantity, also as a progress or final invoice, with the measurement sheet attached.
- **Labour costs for private customers** (section 35a EStG) appear on the invoice automatically once the share is known.

### Shop and cash register

- **Quick sale**: scan or tap products, then sell by card, GiroCode or on invoice. Print on A4 or on 80 and 58 mm receipt paper; returns take a few clicks.
- **Card terminal and cash drawer**: connect them once under Settings, Devices. The amount goes to the terminal by itself and the document appears once the payment went through, also for returns, cancellations and open invoices. If the connection drops, the app asks the terminal whether the payment was made. The drawer opens for cash.
- **Cash register**, off until you need it: tap the banknote and see the change. Every transaction is signed by a TSE, either the Epson USB stick or microSD card or the fiskaly cloud, and the receipt carries the QR code. Includes float, cash expenses, daily closing, the details for registering with the tax office, the DSFinV-K 2.4 export with the TSE data and a cash book for DATEV. See [Limits](#limits) for the requirements.
- **Stock**: sales and delivery notes reduce stock, and a supplier's e-invoice can add to it. Count with a hand scanner, get a warning when goods run low, export an inventory list with values.
- **Labels**: price tags with barcode, unit price (Grundpreis) and deposit for common A4 sheets and label printers. The app continues on partly used sheets. Design your own labels with the mouse.

### Online sales

- **Online shops**, off until you need them: orders from Shopify, Amazon, Gambio, xt:Commerce, modified and osCommerce arrive by themselves. One click writes all invoices that are ready and e-mails them to the customers or uploads them to the customer’s Amazon account. Refunds become invoice corrections. Anything unclear is shown with the reason instead of being guessed. Sales to other EU countries use the VAT rate of the destination, with the figures for the OSS return. Amazon also works without a registration, using the report from Seller Central. For xt:Commerce, modified and osCommerce the app creates a small file that you upload to the shop: it can only read and only answers your app.

### Office and safety

- **Several people** with your own server (beta): roles from owner to tax adviser, roles of your own, approval of drafts, two-step sign-in.
- **Several companies** in one app, each with its own database, numbers and backup.
- **Import from your old software**: customers and products from CSV or Excel, with columns recognised automatically.
- **Modules**: switch off what you do not need and it disappears from the menu.
- **Cloud backup**, if you want it: encrypted, daily, with ready entries for Hetzner, IONOS, OVHcloud, AWS and Wasabi, or through an existing OneDrive, Dropbox, Nextcloud or iCloud folder.
- **Three languages**: German, English and Turkish, switchable in the settings. Documents for your customers stay in German.

## Install

Download the file for your system from [Releases](https://github.com/ubden/neu-rechnung/releases/latest): Windows `.exe`, macOS `.dmg`, Linux `.AppImage`. On Windows, a double-click installs the app without questions or administrator rights and then starts it. Nothing else is needed, no Java, Docker or database. Updating or uninstalling keeps your invoices, on Windows in `%APPDATA%\Neu-Rechnung`. The files are not signed with a purchased certificate yet, so Windows and macOS show a warning. Each release has a `SHA256SUMS.txt`. For Windows we are applying for free code signing by the [SignPath Foundation](https://signpath.org/). The [code signing policy](CODE_SIGNING_POLICY.md) says who builds and approves the files.

**Updates install themselves.** The app looks for a new version on GitHub, downloads it in the background and installs it when you quit, or right away with “Restart now” at the bottom left. You can switch this off under Settings → About. On macOS the app only tells you about a new version, because Apple requires a purchased certificate for self-installing updates.

## For several people and your phone

With Docker, Neu-Rechnung becomes a server that everyone uses in the browser. [One file](packaging/docker/compose.yaml), one command:

```sh
docker compose up -d
```

![Neu-Rechnung on the phone: overview, photographing a receipt, recording time](docs/images/en-telefon.png)

- **Roles:** owner, accounting, office, staff, tax adviser, tax audit or your own. Anyone who may not finalise submits drafts for approval.
- **Phone:** put it on the home screen, photograph receipts, record time, even without a connection.
- **PostgreSQL** is included and sets itself up. Certificate, daily backup and checks run by themselves.
- **Moving** takes one file, from the computer to the server and back.

**The server is beta.** It has not had an independent security review yet. Run it in your own network or behind a VPN, not openly on the internet.

The cash register is not included, it exists only in the installed app. For everything else see the [server guide](docs/server.md) (in German).

## Frequently asked questions

**Is Neu-Rechnung really free?**
Yes. There is no paid plan, no invoice limit and no locked feature. The source code is available under Apache-2.0.

**Can I create XRechnung and ZUGFeRD invoices for free?**
Yes, both. XRechnung comes as CII or UBL, for example for public authorities that require a Leitweg-ID. ZUGFeRD is a PDF that anyone can open.

**Can I just open and check an e-invoice?**
Yes. Drop an XML or PDF file into the window. The app shows the content in readable form and explains the errors it finds.

**Does it work offline?**
Yes. Writing, validating, printing and saving need no connection. Only e-mail, updates and the services you switch on use the internet.

**Is it an alternative to Lexware Office (formerly lexoffice) or sevdesk?**
For invoices, quotes, reminders, expenses, preparing the EÜR and the figures of the advance VAT return, yes. Bank transfers, payroll and an app from the app stores are not available here.

**May I take cash?**
Yes. If it happens only now and then, you write a receipt by hand and enter it in the app’s cash book. If you sell over the counter and let the app print the receipt, you need the cash register with a TSE. From 2028 an electronic cash register becomes [mandatory](https://www.haufe.de/steuern/gesetzgebung-politik/gesetz-zur-einfuehrung-einer-kassenpflicht_168_691756.html) for many businesses with a total turnover above 100,000 euros a year.

**Is it suitable for small businesses under section 19 UStG?**
Yes. Tick one box during setup and the app writes invoices without VAT and adds the required note.

**Is it GoBD-certified?**
No. Finalised documents are locked against changes and a log makes tampering detectable, months can be closed, and the app fills in the process documentation for you. Whether your process meets the GoBD also depends on you. There is no official seal for it.

**Can several people work with it at the same time?**
Yes, with your [own server](docs/server.md). Everyone has an account and a role, and everyone sees changes at once. The installed app is meant for one person on one computer.

**Can I get my data out again?**
Yes. All documents as a ZIP archive, postings for DATEV, reports as CSV. The database is an ordinary SQLite file, on the server optionally PostgreSQL.

## Validation

The app runs the official KoSIT rules for XRechnung 3.0.2 (2026-08-31), the EN 16931 rules 1.3.16 and the XML schemas, all on your machine. As of 2026-12-25:

- 108 of 108 generated sample invoices also pass the [official KoSIT validator](https://github.com/itplr-kosit/validator).
- 8 of 8 e-invoices from simulated shop orders pass the KoSIT validator and veraPDF.
- The official XRechnung test suite runs without false alarms.
- 9 of 9 sample PDFs pass veraPDF as PDF/A-3b.

## Data and privacy

All data is in one folder on your computer (`%APPDATA%\Neu-Rechnung\Daten` on Windows). There is no telemetry, and the app connects only to your own mail server and, if you switch them on, to your own cloud storage, the TSE of the cash register, the card terminal, your bank, ELSTER and your online shops. Twice a day it asks GitHub for a new version; the request contains no identifier and none of your data, and you can switch it off. It searches your network for devices only when you click the button. The operating system encrypts mail passwords. Finalised documents are locked against changes, and a hash-chained log makes tampering detectable. If a new version converts the database, the old state stays in the folder `Vor dem Update` for 30 days. Backups are up to you: choose a folder under Settings and the app makes a daily copy, or set up the cloud backup there. It is encrypted with AES-256 before upload, and only your recovery file can open it.

The [privacy notice](PRIVACY.en.md) explains in detail what is stored, when something leaves your computer and how to delete it.

## Limits

Please read these points before you rely on the app.

- This is not tax advice, and the software is not GoBD-certified.
- **So far the cash register, TSEs, card terminals and cash drawer have only been tested against simulations, not real devices or accounts.** Try them in a separate test company first, with a fiskaly test key or an Epson developer TSE, and have your tax adviser look at the setup and the export before you record real cash. The DSFinV-K export was checked against the published specification, not with the tax authority’s audit software. Records from 2029 on require a newer version.
- **The online shop connections have only been tested against simulations, not real shops and accounts.** The file for xt:Commerce, modified and osCommerce did run on real PHP (5.6 to 8.4) with MySQL and MariaDB, but with tables we created ourselves. Start with a few orders and leave “Write invoices automatically” switched off at first.
- **The bank connection (FinTS) has only been tested against a simulated bank, not a real one.** Compare the first transactions with your bank’s statement.
- **The advance VAT return has not been tried with a real submission yet.** Without developer access of your own the app sends nothing; it creates a file that you upload, check and submit in Mein ELSTER. Direct filing has only been tested against a simulated ERiC. Switch on “Test only” there first, and compare every figure the first time. ERiC does not exist for Linux on ARM processors.
- **The cash book does not replace a cash register.** It takes over what you have already recorded on paper and therefore prints no receipt itself. Ask your tax adviser whether it is enough for your business.
- The DATEV export contains outgoing invoices, not self-billing or incoming ones. Do a test import with your tax adviser before you rely on it.
- The installed app is for one person on one computer. For several people there is the [server](docs/server.md). **It is beta.** It is tested automatically, including with PostgreSQL. It has not had an independent security review yet and is not proven in daily work and on many phones. There is no cash register, card terminal or cash drawer on it.
- On macOS and Linux, every version is installed, started and checked with an e-invoice automatically. It has seen little everyday use there so far.

<details>
<summary>All other limits in detail</summary>

- Microsoft 365 and Outlook.com do not allow mailbox access with a password. Import those files by hand.
- The income and expense overview is not a tax return and does not replace a balance sheet. Line numbers follow the 2025 and 2026 forms. Private use of a company car, reserves and special depreciation are missing.
- The bank connection works with German banks that offer FinTS with PIN and TAN. The app knows the address of some of them; for the others it is on the bank’s website. Credit cards, securities accounts and accounts in other currencies are not fetched. CSV files are recognised by their columns. This was tested with self-made samples, not with a real file from every bank.
- The app does not read text on photos. Expenses are not part of the DATEV export yet.
- Selling for cash and printing the receipt requires a certified security device (TSE) under [§ 146a AO](https://www.gesetze-im-internet.de/ao_1977/__146a.html). The app supports the Epson TSE and the fiskaly cloud TSE; you sign the paid fiskaly contract yourself. The Epson USB stick goes into the computer and needs the Epson driver for Windows. Epson receipt printers with a network connection take the microSD version. Swissbit and Diebold Nixdorf TSEs do not work because their interfaces are not open.
- One register per company. Tips, vouchers and several cashiers are missing.
- Card terminals must be on the network and offer the ZVT cash register interface, which your payment provider enables. The SumUp Solo works too. Terminals with only a serial or USB cable are not supported.
- The cash drawer must be connected to the receipt printer. Drawers with their own USB port do not work.
- Shopify requires your own app in the Dev Dashboard, the steps are shown in the app. It hands out orders of the last 60 days. A business customer’s VAT ID only comes along if it is stored in the customer record or the company location.
- Automatic fetching from Amazon needs a Professional seller account and Amazon’s approval for names and addresses. Amazon decides on this itself and [requires](https://developer.amazonservices.com/policy-update-for-sp-api), among other things, an encrypted drive. If Amazon writes the invoices for you (VAT Calculation Service), do not use this module, or there will be two invoices.
- For refunds Amazon only reports its own bookings. The app suggests the amount and you confirm it. Invoice corrections are not uploaded to Amazon.
- Gambio needs an API token from the Gambio admin area. For xt:Commerce, modified and osCommerce the shop needs HTTPS and you need access to its files. These shops do not report refunds one by one: if an order gets smaller, the app proposes an invoice correction. Orders paid in cash or picked up are only shown.
- Payouts and fees are not matched to the bank account, and no stock is reported back to the shops. Orders are fetched while the app is open with that company.
- Goods stored abroad, for example shipped by Amazon from Poland, are only presented for review. You file the OSS return yourself.
- Labels and receipts are checked for size as PDF, but not on every label or receipt printer. Print a single label first. The old price and the lowest price of the last 30 days (§ 11 PAngV) come from the prices saved in the app.
- Time entries are for billing customers. They do not replace the statutory record of employees' working hours.
- Site measurement treats rooms as rectangles; enter slopes and other shapes as a calculation. The rules for not deducting small openings (VOB/C) only apply if VOB was agreed, and they differ by trade. The default deducts everything.
- Timesheets and measurement sheets are in German and are signed on paper.
- The cloud backup is tested against a simulated S3 storage and the examples published by AWS, not yet with an account at every provider.

</details>

## Help

Write to [support@ubden.com](mailto:support@ubden.com). Version and operating system are shown under Settings, About.

## Contributing and licence

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md). Licensed under [Apache-2.0](LICENSE). All third-party libraries are open source too. They are listed with their licences in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). If you redistribute the program, keep the [NOTICE](NOTICE) file.

Amazon, DATEV, Epson, Fakturama, fiskaly, Gambio, Lexware, modified, osCommerce, PayPal, Rechly, sevdesk, Shopify, SumUp, xt:Commerce, ELSTER, ZUGFeRD and XRechnung are names of their respective owners. This project is not affiliated with them.

Powered by [Ubden®](https://www.ubden.com/)
