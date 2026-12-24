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
- Shop access is limited to what invoicing needs. For Shopify it is read-only. Customer data of orders that never become an invoice is removed after 30 days.

## What it does not protect

- The database and backups are **not encrypted**. Anyone with access to your user account can read them. Use disk encryption such as BitLocker, FileVault or LUKS.
- The log chain makes later changes detectable. It cannot stop someone who replaces the whole database file, so keep backups in a second place.
