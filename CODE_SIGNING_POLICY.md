# Code signing policy

**Status:** The Windows installers are not signed yet. We are preparing an application to the SignPath Foundation, which signs open-source software free of charge. The rules below apply to every release from the day the project is accepted. Until then, compare your download with `SHA256SUMS.txt` on the [release page](https://github.com/ubden/neu-rechnung/releases).

*Deutsch: Die Windows-Setups sind noch nicht signiert. Diese Seite beschreibt, wer sie nach der Aufnahme bei der SignPath Foundation bauen, prüfen und freigeben darf.*
*Türkçe: Windows kurulum dosyaları henüz imzalı değil. Bu sayfa, SignPath Foundation'a kabul edildikten sonra dosyaları kimin derleyip denetleyeceğini ve onaylayacağını açıklar.*

## Signature

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

Windows therefore names “SignPath Foundation” as the publisher. The program itself is made and maintained by Ubden®.

## What is signed

- `Neu-Rechnung.exe`, the program
- `Neu-Rechnung-Setup-<version>.exe`, the installer

Both carry the product name “Neu-Rechnung” and the version of the release. SignPath refuses files where these do not match. Libraries that come from other projects, such as those of Electron, are not signed in our name.

## How a release is made

1. All code is in this public repository, and every library we add is open source. [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) lists them with their licences. Electron's Windows package also contains Microsoft's Direct3D compiler (`d3dcompiler_47.dll`).
2. A version tag starts the workflow [release.yml](.github/workflows/release.yml) on machines run by GitHub. It runs all tests and builds the files from exactly this tag. Nothing built on a private computer is signed.
3. SignPath checks that the files come from this repository and this workflow. An approver then confirms each signature by hand.
4. The files are published as a draft. A person installs and tries them before the release goes public.

## Team

| Role | Members |
|---|---|
| Authors, may change the code | [ubden](https://github.com/ubden) |
| Reviewers, check contributions from others before they are merged | [ubden](https://github.com/ubden) |
| Approvers, confirm each signature | [ubden](https://github.com/ubden) |

Everyone in these roles uses multi-factor authentication for GitHub and SignPath.

## Privacy

The program stores your data on your own computer and has no server of its own. It sends data to other systems only when you ask for it or connect a service, such as your mailbox, a shop or a cloud backup. The only exception is the search for new versions on GitHub. It carries no user ID and can be switched off under Settings → About. The [privacy notice](PRIVACY.en.md) lists every connection ([Deutsch](PRIVACY.md), [Türkçe](PRIVACY.tr.md)).

## Removing the program

Uninstall it in Windows under Settings → Apps → Neu-Rechnung. Your invoices stay in `%APPDATA%\Neu-Rechnung` (in `%USERPROFILE%\Neu-Rechnung` if you used the Microsoft Store version), because German law requires you to keep them. Delete this folder yourself if you no longer need it.

## Reporting a problem

If a signed file behaves in a way it should not, please use **Security → Report a vulnerability** in this repository. SignPath can revoke a signature.
