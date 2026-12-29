# Privacy in Neu-Rechnung

[Deutsch](PRIVACY.md) · **English** · [Türkçe](PRIVACY.tr.md)

As of 29 December 2026, valid for Neu-Rechnung from version 0.3.0. If the versions differ, the German one applies.

## In short

- **Your data stays on your computer** or on the server you set up yourself. Ubden, the publisher, receives none of it and cannot see it.
- There is no account with us, no telemetry, no advertising, and no data is sold or passed on.
- On its own, the app only asks GitHub for a new version. You can switch that off. The Microsoft Store version does not ask there, Windows brings its updates.
- Every other connection exists only once you set it up, and you can disconnect it at any time.

## Who is responsible

The app runs on your side. Your business is therefore the controller for the data of your customers, suppliers and employees (Art. 4(7) GDPR). Ubden has no access to this data and does not process it.

If you connect a service, such as cloud storage, its terms and privacy notice apply. You sign that contract yourself.

## What the app stores and why

| Data | Why |
|---|---|
| Your business: name, address, tax numbers, bank accounts, logo | Details on invoices and in tax reports |
| Customers and suppliers: name, address, contact person, e-mail, phone, tax numbers, bank details, notes | Writing and sending invoices, quotes and reminders |
| Documents, payments, reminders, attachments | Bookkeeping and legal retention |
| Received invoices, expenses, photos of receipts | Checking, paying, keeping |
| Bank transactions you import or fetch: date, amount, name, IBAN, purpose | Matching payments to invoices |
| Online shop orders: name, address, e-mail, phone, items, payment method | Writing the invoices |
| Working times: person, date, activity, duration | Billing customers |
| Cash register, only up to version 0.8.0: receipts, amounts, TSE signatures. Newer versions keep them and write no new ones. | Recording and keeping cash sales as required by law |
| Card payments: amount, card type, transaction number, and the card number shortened as the terminal reports it | Matching the payment to the invoice |
| Sent e-mails: recipients, subject, time, names of the attachments | Proof of what was sent and when |
| Log of changes, from version 0.5.0 with the state of company, customers, products, templates and settings before and after each change. Passwords are never in it. | Making changes traceable and tampering with the books detectable |
| Procedure documentation: person in charge, other people with access, tax adviser | Describing the process for the tax office |
| Passwords and keys of the services you connect | Signing in there |
| Bank connection (FinTS), if switched on: registration number, bank, login name, list of accounts. The PIN only if you switch on the daily fetch. | Fetching transactions from the bank |
| Direct filing with ELSTER, if switched on: Hersteller-ID, location of ERiC, your certificate (encrypted), who confirmed the tax administration’s notice and when, every return with its reply, transfer ticket and protocol. The app does not store the PIN. | Filing VAT returns and proving it |

Which of this data exists depends on the modules you use.

## Where the data is and how it is protected

| System | Folder |
|---|---|
| Windows | `%APPDATA%\Neu-Rechnung\Daten` |
| Windows, Microsoft Store version | `%USERPROFILE%\Neu-Rechnung\Daten` |
| macOS | `~/Library/Application Support/Neu-Rechnung/Daten` |
| Linux | `~/.config/Neu-Rechnung/Daten` |

- If you used the app without the Store before, the Store version copies your data to its folder on the first start. From then on both versions work with this folder. The previous one stays as a copy until you delete it.
- The operating system encrypts passwords and keys. They work on this computer only.
- **The database itself is not encrypted.** Anyone who can open your user account can read it. Switch on disk encryption, for example BitLocker, FileVault or LUKS.
- Connections to the internet are always encrypted, and the certificate of the other side is checked.
- Card terminals in your own network, and Epson TSEs up to version 0.8.0, talk to the app without encryption. The app never asks for full card numbers or card PINs.
- Technical error messages are kept in the file `fehler.log` in the same folder. It is not sent anywhere.
- The file `stand.json` next to it only contains the number, checksum and time of the last log entry. The app uses it to notice if an older database was put in place.

## When data leaves your computer

Without any action from you:

| Connection | What is transferred | Switch off |
|---|---|---|
| **Update check** at GitHub, shortly after the start and then twice a day | No identifier and none of your data. Like any website, GitHub sees your IP address. The app downloads a new version from there; on macOS it only tells you about it. The Microsoft Store version does not make this connection. | Settings → About |

For the Microsoft Store, Microsoft’s own privacy statement applies to downloading and updating. Microsoft shows us aggregated figures about it, such as installations and crashes. Your invoices and customers are not among them.

Only if you set it up or trigger it:

| Connection | What is transferred | Switch off |
|---|---|---|
| **Sending e-mail** through your provider | Recipients, text and attachments. Invoices for shop orders go to the customer right after they are written, as long as this is switched on for the shop. | Settings → E-mail |
| **Fetching invoices from your mailbox** | The app signs in with your credentials and only reads. It downloads e-mails with a PDF or XML attachment and keeps the invoice, the sender and the message ID. | Settings → E-mail |
| **Cloud backup**, once a day | Your data, encrypted with AES-256 on your computer beforehand. The provider only sees size and time. Only you have the key. | Settings → Backup |
| **Backup to a folder**, once a day | An **unencrypted** copy in the folder you choose. If that folder is on a network or synchronised, the copy goes there too. | Settings → Backup |
| **fiskaly cloud TSE**, only up to version 0.8.0 | Identifier of the register, amounts per VAT rate, cash or non-cash, start and end of the transaction. No items and no customer names. | Settings → Devices |
| **SumUp card terminal** | Amount and a random identifier. The terminal reads the card and talks to SumUp itself. | Settings → Devices |
| **Shopify, Gambio, xt:Commerce, modified, osCommerce** | The app fetches orders about every 15 minutes while it is open. It changes nothing in the shop. For xt:Commerce, modified and osCommerce this uses a file on your web space, which you delete there after disconnecting. | Settings → Online shops |
| **Amazon** | The app fetches orders and refunds. It uploads your invoice as a PDF with order and invoice number, as long as this is switched on. | Settings → Online shops |
| **Bank connection (FinTS)** to your bank | Login name, PIN, your approval, the registration number and the requested period go encrypted straight to your bank. The list of accounts and the transactions come back. The app does not make payments. With a stored PIN it fetches once a day, otherwise only when you click. | Settings → Bank and cash |
| **ELSTER**, if you file directly | Your advance VAT return with company, address and tax number, the Hersteller-ID, your certificate for signing and the type of your operating system go encrypted to the tax administration. ERiC, the tax administration’s software, does the sending, only when you click and with your PIN. What the tax administration does with the data is in its [information letter](https://www.idee.bayern.de/datenschutz/Steuer-Informationsschreiben.pdf) (German). The app deletes the log that ERiC writes about its work right afterwards. | Settings → Company |
| **Finding devices** | When you click the button, the app asks the devices in your own network. Nothing goes outside. | Only when you click |

The app sends nothing to DATEV, something to the tax office only when you file directly, and something to banks only for the bank connection. It creates files that you pass on or upload yourself. Links, for example to ELSTER, open in your browser. If you write to support, the app prepares an e-mail that contains only the app version and operating system. You see it before you send it.

## Keeping and deleting

- **Finalised documents, payments and received invoices cannot be deleted in the app.** German law requires invoices to be kept for eight years ([§ 14b UStG](https://www.gesetze-im-internet.de/ustg_1980/__14b.html)), books and records for ten ([§ 147 AO](https://www.gesetze-im-internet.de/ao_1977/__147.html)). The app does not delete anything by itself afterwards.
- You can delete drafts, times and measurements that have not been billed, and bank statements that have not been matched. When times and measurements are deleted, the old content stays in the log.
- **Customers without documents** can be deleted with “Delete” in the customer's window. Only the internal number stays in the log, the history of the details goes too. The exceptions are dates and prices of deleted recurring invoices and the content of deleted times and measurements. If the customer still has drafts, recurring invoices, times or site measurements, delete those first. **Customers with documents** only disappear from the list, and their details stay stored, from version 0.5.0 including earlier versions of them. Version 0.3.0 cannot delete customers yet: there, overwrite the details, save, and then remove the customer from the list.
- For skipped and cancelled shop orders, the app removes name, address, e-mail and phone after 30 days. If you disconnect the shop, all orders without a document disappear at once.
- Every version of the procedure documentation and entries from closed months stay stored.
- If a new version converts the database, the old state stays in the folder `Vor dem Update` for 30 days.
- The backup folder keeps the last 14 copies. The cloud keeps the five newest, plus one per day for 14 days and one per month for twelve months. What you delete in the app remains in the backups for that long. When you restore a backup, the app puts the previous state into the folder `backups`. That copy stays until you delete it.
- **Uninstalling does not delete your data.** To remove everything, delete the folder `Neu-Rechnung` from the table above afterwards (both, if you moved from the previous version to the Store), along with your backups and the files at your cloud provider. Mind the retention periods first.

## On your own server

From version 0.8.0, Neu-Rechnung can also run as a server for several people ([guide, in German](docs/server.md)). Everything above applies there too, with these differences:

- **You are the operator.** If the server is with a hosting provider, that provider processes your data on your behalf. You need a data processing agreement with them.
- **Users:** the server stores name, login name, role, language, last sign-in, a hash of the password and, if switched on, the encrypted key for the second step. The password itself is not stored anywhere.
- **The log and the documents name the person** who did something. This remains when someone leaves: the account is locked, and the name is part of records that must be kept.
- **Signed-in devices:** browser, system and time of last activity, so that everyone can spot and sign out unknown devices. A sign-in ends after 12 hours without activity, with “Stay signed in” after 30 days.
- **IP addresses** are used only in memory, to slow down further attempts after wrong passwords. Neu-Rechnung does not write an access log. A web server in front of it may do so.
- **Cookies:** a single one, for the sign-in. The browser also remembers the language, your name and the name of the company until you sign out.
- **Phone:** the device holds the program files, but no invoices and no customer list. Photos and times recorded without a connection or after your sign-in has expired wait there unencrypted until they are sent, even after you sign out. The app points this out when you sign out. You can delete them before that. Protect the device with a screen lock.
- **Keys:** the server encrypts the passwords for e-mail and shops and the PIN for the daily bank fetch itself. The key is in the file `schluessel.txt` in the data folder, not in the database and not in the backups.
- **Connections:** the server does not look for new versions. With its own name on the internet, the included web server Caddy fetches a certificate, for example from Let’s Encrypt. As with any website, the name of the server then appears in public certificate logs.

## Rights of the people concerned

Anyone who wants to know what a business has stored about them in Neu-Rechnung, or wants it corrected or deleted, should contact that business. Ubden does not have this data and cannot give any information about it. The business finds it in the app and can export all documents as a ZIP archive.

## The browser demo

The [demo](https://ubden.github.io/neu-rechnung/?lang=en) runs entirely in your browser and uses invented data. What you type is not uploaded and is gone as soon as you close the page. The demo sets no cookies. The page is hosted on GitHub Pages. GitHub processes your IP address when you open it; see the [GitHub privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

## Questions and changes

Write to [support@ubden.com](mailto:support@ubden.com). Please do not send real invoices or customer data. The website ubden.com has its [own privacy notice](https://www.ubden.com/privacy-notice?lang=en).

If anything changes, you will find it here. The [history of this file](https://github.com/ubden/neu-rechnung/commits/main/PRIVACY.en.md) shows every version. Because the source code is open, every statement can be checked.
