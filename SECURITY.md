# Security

Please do not report vulnerabilities in public issues. Use **Security → Report a vulnerability** in this GitHub repository. German, Turkish and English are fine.

Bitte Sicherheitslücken nicht öffentlich melden, sondern über **Security → Report a vulnerability**.
Güvenlik açıklarını herkese açık yazmayın, **Security → Report a vulnerability** bölümünü kullanın.

Only the latest version gets fixes.

## What the app protects

- The interface is sandboxed, has no network access and can call only a fixed list of functions.
- XML files are read without external entities or network access, and with size limits.
- Mailbox access is read-only. TLS certificates are always checked.
- Mail passwords and the keys for connected services (shops, payment, cloud) are encrypted by the operating system (DPAPI, Keychain, Secret Service). Without a keyring on Linux, the app does not store them.
- The bank connection (FinTS) only reads. The app contains no call that starts a payment. It talks to the bank over HTTPS only, follows no redirect, and never repeats a rejected PIN by itself. The PIN stays in memory unless the user switches on the daily fetch.
- Filing directly with ELSTER uses ERiC, the tax administration’s closed-source library. The app does not contain or download it; the user points to a folder. The app checks the Windows signature where there is one, remembers a checksum of the library and refuses to load it after any change. ERiC runs in a process of its own, only while it works. A return is recorded before it is sent and is never sent a second time by itself when the outcome is unclear. The certificate is stored encrypted, the PIN is not stored. A backup from elsewhere cannot make the app load a library.
- Shop access is limited to what invoicing needs. For Shopify it is read-only. The file the app creates for xt:Commerce, modified and osCommerce shops only reads orders, answers only requests signed with a key made for that shop, and requires HTTPS. Customer data of orders that never become an invoice is removed after 30 days.

## What the server protects

The optional [server](docs/server.md) for several people is **beta**. It has not had an independent security review yet, so run it in your own network or behind a VPN, not openly on the internet. It adds:

- Every call is checked on the server against the role of the person in that company. The interface only hides what is not allowed.
- Passwords are stored as scrypt hashes. A second step (TOTP) is available for every account. Repeated wrong attempts are slowed down per account and per address.
- The session cookie is HttpOnly, SameSite and, over HTTPS, Secure. Requests that change something need a matching origin. The server answers only under its configured name and refuses to run without HTTPS except on the same computer.
- With PostgreSQL, daily work uses a database user who cannot remove the triggers that protect finalised records.
- Addresses entered in the settings cannot point to the server itself or to the metadata service of a hosting provider. The rest of the local network stays reachable, because mail servers are often there.
- Stored passwords for mail and shops and a stored bank PIN are encrypted with a key file that is kept outside the database and the backups.
- The container runs without root, without extra privileges and with a read-only file system. The database is not reachable from outside.

## Updates

- The app gets new versions only from the releases of this repository, over HTTPS, and compares the SHA-512 checksum before it installs anything.
- The installers are **not signed** with a purchased certificate yet. The checksum comes from the same place as the file, so it protects against damaged downloads, not against someone who has taken over the GitHub account. Publishing a release is therefore limited to the maintainers and always done by a person. The [code signing policy](CODE_SIGNING_POLICY.md) describes how releases are built and how they will be signed.
- The request contains no user ID. Automatic updates can be switched off under Settings → About.

## What it does not protect

- The database and backups are **not encrypted**. Anyone with access to your user account can read them. Use disk encryption such as BitLocker, FileVault or LUKS.
- Whoever administers the server or its database can read and delete everything. The key file and the data are on the same machine.
- The log chain makes later changes detectable. It cannot stop someone who replaces the whole database file, so keep backups in a second place.
