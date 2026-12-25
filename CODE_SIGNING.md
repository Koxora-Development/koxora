# Code signing policy

**[Koxora Studio](https://github.com/Koxora-Development/koxora/releases/latest)** ships Windows x64 EXE and MSI installers and a universal macOS DMG as **unsigned previews**. The maintainer has tested Studio in a Windows 11 virtual machine. The macOS preview is untested and the DMG is unnotarized. Files marked `_test_` are for manual testing only and receive no automatic updates. Keep operating system protections enabled and back up your projects before testing.

The [SignPath Foundation](https://signpath.org/) declined the application. Windows downloads will remain unsigned for now. We may reapply as the project gains wider recognition. The Windows signing process below is a proposal for a future integration.

## What you can verify today

Download from [Koxora](https://koxora.app/en/download/) or [GitHub Releases](https://github.com/Koxora-Development/koxora/releases). For files attached to the GitHub release, match the version, exact filename, size and SHA-256 with the corresponding entry in the release's `candidate.json`. GitHub's [release approval attestation](docs/development/release-process.md#verify-publication-approval) binds that manifest to the approved source commit and release. A matching checksum alone cannot establish the Windows publisher.

| Distribution               | Verification and updates                                                                                                                                                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AppImage                   | Studio's updater verifies the signed version and AppImage payload using the embedded public key. The release includes the detached `.sig` file.                                                                                             |
| DEB and APT                | APT verifies the signed `InRelease` index and package hashes. For a manually downloaded DEB, compare the file with the approved manifest.                                                                                                   |
| Flatpak                    | Compare the signed bundle's SHA-256 with the [download page](https://koxora.app/en/download/#linux). Verify the key fingerprint independently and check the detached signature. Flatpak verifies signed OSTree content and manages updates. |
| Windows and macOS previews | Check the file against the manifest. The release attestation covers its digest but supplies no Authenticode or Apple Developer ID signature.                                                                                                |

The manifest's `flatpakInput` identifies the tested **unsigned input**, so its hash differs from the distributed bundle. A separate signed receipt binds the finished bundle and repository to the approved manifest.

To check the downloaded EXE **without running it**, open PowerShell in your download folder. Substitute your release version for 0.4.0 below. Use the MSI filename to check that package.

```powershell
$file = '.\Koxora_0.4.0_test_x64.exe'
Get-FileHash -LiteralPath $file -Algorithm SHA256
Get-AuthenticodeSignature -LiteralPath $file |
  Format-List Status, SignerCertificate, TimeStamperCertificate
```

Expect `NotSigned` for these previews. For a release advertised as signed, require a valid signature, the publisher announced for that release and a trusted timestamp. Stop if a file, hash, signature or publisher differs from the release information. Follow [security reporting](SECURITY.md) to contact the project privately.

## Proposed Windows signing process

The proposed author, reviewer of outside contributions and signing approver is the project maintainer [@Dyhnen](https://github.com/Dyhnen). These roles must be confirmed before the first signing request. No SignPath permissions are implied. Everyone with repository write or signing access must use multi-factor authentication on GitHub and SignPath where applicable.

1. A maintainer reviews contributions before merge, including changes to dependencies, build scripts and workflows. Only reviewed source from the [public Studio repository](https://github.com/Koxora-Development/koxora) on protected `main` is eligible. Pull request builds, forks, user uploads and test packages cannot request production signing.
2. GitHub Actions must build from the exact reviewed commit with locked dependencies. Sign only Koxora's own program and its NSIS EXE and MSI installers. Enforce the product name `Koxora` and a consistent release version. Exclude third-party binaries from signing. The certificate key must stay in the signing service.
3. A human approver must check the source, workflow run, artifact identity and requested files and manually approve **each** signing request. Verify the signed application inside both installers and the finished installers, including publisher, trust chain and timestamp. Generate updater signatures and release hashes from the final bytes.
4. Test installation, project opening, update and removal on Windows. The Product Owner approves publication of the exact reviewed candidate separately from signing, merge and deployment. Failed checks block publication. Never substitute unsigned files or replace an immutable release.

If misuse is suspected, suspend signing and publication, preserve the affected versions, hashes and run IDs, and investigate with the signing provider. Revoke compromised access, request certificate revocation where appropriate and advise users which versions to avoid before resuming.

## Privacy

Studio edits projects locally without an account. Signing takes place during release preparation. It never requires users to submit projects to a signing service. In desktop builds with the [updater](docs/development/desktop-updates.md), checking is manual unless you enable checks at startup in **Settings → Updates**. Installing an update requires a separate action. Package managers can check their own repositories independently.

Requests for downloads, updates and links you open expose connection information such as your IP address to the receiving service. See the [Koxora website and web editor privacy policy](https://koxora.app/en/privacy-policy/) and [GitHub privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement). Windows may install or update the WebView2 runtime through Microsoft services. See the [Microsoft privacy statement](https://privacy.microsoft.com/privacystatement).
