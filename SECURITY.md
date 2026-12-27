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
- Shop access is limited to what invoicing needs. For Shopify it is read-only. The file the app creates for xt:Commerce, modified and osCommerce shops only reads orders, answers only requests signed with a key made for that shop, and requires HTTPS. Customer data of orders that never become an invoice is removed after 30 days.

## Updates

- The app gets new versions only from the releases of this repository, over HTTPS, and compares the SHA-512 checksum before it installs anything.
- The installers are **not signed** with a purchased certificate yet. The checksum comes from the same place as the file, so it protects against damaged downloads, not against someone who has taken over the GitHub account. Publishing a release is therefore limited to the maintainers and always done by a person. The [code signing policy](CODE_SIGNING_POLICY.md) describes how releases are built and how they will be signed.
- The request contains no user ID. Automatic updates can be switched off under Settings → About.

## What it does not protect

- The database and backups are **not encrypted**. Anyone with access to your user account can read them. Use disk encryption such as BitLocker, FileVault or LUKS.
- The log chain makes later changes detectable. It cannot stop someone who replaces the whole database file, so keep backups in a second place.
