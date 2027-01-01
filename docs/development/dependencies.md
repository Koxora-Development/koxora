# Dependency and license review

## Policy

Koxora Studio source is licensed under the [Mozilla Public License 2.0](../../LICENSE). The workspace packages use `private: true` and the desktop crate uses `publish = false` to prevent registry publication. Third-party code and assets follow their own licenses. Review each dependency independently of the Studio license.

Use `pnpm install --frozen-lockfile`, `pnpm audit --audit-level high`, and `pnpm check:licenses`. The latter inventories installed JavaScript dependencies including development tools and installed optional packages, fails on unknown/unreviewed license identifiers, and writes `node_modules/.cache/koxora/dependency-licenses.json`. Each native runner checks its installed dependency set. A Linux report is not an inventory of uninstalled macOS/Windows optional binaries. The permissive allowlist includes MIT, MIT-0, Apache-2.0, ISC, BSD-2-Clause, BSD-3-Clause, 0BSD, CC0-1.0, BlueOak-1.0.0, Python-2.0 and explicitly reviewed dual-license expressions.

## Version selection and Dependabot

Use the newest upstream LTS line that supports the project and its target platforms. Pin its current stable release in the repository and keep build, CI and container versions aligned. For tools without an LTS program, use a maintained stable release that passes the relevant checks. Prioritize security fixes and give migrations across major versions their own review and validation.

Node.js 26 is the default from the [upstream release schedule](https://nodejs.org/en/about/previous-releases). Keep `.node-version` and the website builder pin in sync. The supported Node.js 22 and 24 lines remain available to contributors. Node.js type declarations follow the oldest supported major. Use APIs available throughout the engine ranges in `package.json`. The website builder installs the exact pnpm version from `packageManager`.

The compiler upgrade from the [original TypeScript 5.9 baseline](../adr/0011-foundation-stack.md) uses TypeScript 6.0.3 (Apache-2.0). The installed `typescript-eslint` 8.74.0 supports TypeScript versions from 4.8.4 up to, but excluding, 6.1. Keep the explicit Node and Vite types and the strict, no-emit configuration when reviewing future compiler upgrades.

Dependabot checks npm, Cargo, Composer and GitHub Actions weekly. Compare each proposal with current `main`, the upstream release and support policy, the advisory status and the lockfile. Rebuild stale updates on the current baseline before approval. Review coupled packages together when they share a runtime or build contract, such as the desktop Tauri crates and CLI. Keep security and license checks enabled when evaluating upgrades. Preserve the existing approval requirement before merge.

The workspace sets patched minimums for the existing transitive ranges of cross-spawn 7, Terser 5 and the Rollup Terser plugin's serialize-javascript 7 dependency. Reassess these overrides when updating their parent packages. [Cross-spawn advisory](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) · [Terser advisory](https://github.com/advisories/GHSA-6jpm-p5cq-9q44) · [serialize-javascript advisory](https://github.com/advisories/GHSA-m5mm-p8h7-m29v)

The build graph uses both major lines of `semver`. The workspace requires at least 6.3.2 and 7.8.6 for [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6). Both patches retain the ISC license. The targeted lockfile refresh changes only these versions and their references in the development toolchain.

### Workbox precache dependencies

`vite-plugin-pwa` 2.0.0 uses `workbox-build` 7.4.1, whose `glob` 11 range has no release fixing both [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) and [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g). The workspace pins `glob` 15.0.21 only for this Workbox version to cover [GHSA-w4g8-mp59-hhc3](https://github.com/advisories/GHSA-w4g8-mp59-hhc3).

Both ESLint and Workbox use `minimatch` 11. The workspace requires 11.0.33 or later in this major line. It resolves `@isaacs/nonrecursive-glob-match` 1.1.15. This removes the audit findings for [pattern compilation](https://github.com/advisories/GHSA-p9q2-3w37-w9wr), [cache eviction](https://github.com/advisories/GHSA-69rp-mmxg-f33g), [cache weight](https://github.com/advisories/GHSA-x3pc-7mcg-p4r2) and cache keys in [options](https://github.com/advisories/GHSA-49wm-jrhm-7jr8) and [defaults](https://github.com/advisories/GHSA-2mvf-44v5-7m6v). The separate 5.x line stays unchanged. All three patched tools use BlueOak-1.0.0. Their updated dependencies `path-scurry` 4.1.8 and `brace-expansion` 5.1.6 use BlueOak-1.0.0 and MIT respectively.

Workbox uses the CommonJS `globSync` export with `cwd`, `follow` and `ignore`. For the same Studio build, Workbox produced the same 127 URL and revision pairs with `glob` 15.0.9 and 15.0.21 on Node.js 22, 24 and 26. Vite adds the web app manifest separately. When updating Workbox, remove the override once its dependency range allows patched versions. Run the full `pnpm audit`, compare the precache entries and verify offline reload.

## Specific reviewed exceptions

- `lightningcss` and its platform binaries use MPL-2.0. These are CSS build tooling supplied through Tailwind/Vite, not JavaScript application runtime libraries. MPL is file-level copyleft: preserve notices and make modifications to covered files available when distributing them. No covered upstream source is modified here. A package-specific exception avoids admitting unrelated MPL dependencies silently.
- `caniuse-lite` is CC-BY-4.0 browser compatibility data used by build tooling. Retain attribution and license information with any redistributed data. It is not application content. Only this named package is excepted.
- Tauri CLI is MIT OR Apache-2.0; the explicit SPDX expression is allowed. Native Tauri/runtime transitive licenses are a separate Cargo inventory.
- `MIT-0` was added to the general allowlist rather than as a package exception. It is the MIT license without its attribution clause, so it imposes strictly fewer obligations than MIT, which is already allowed; admitting it cannot introduce a condition the existing list does not already accept.

## Studio PDF export

Studio pins the MIT-licensed `jspdf` 4.2.1 and `svg2pdf.js` 2.9.0. It loads the renderer when exporting a PDF and passes the same allowlisted markup used for local image output. These versions add no advisory findings to the existing lockfile audit. [jsPDF](https://github.com/parallax/jsPDF) · [svg2pdf.js](https://github.com/yWorks/svg2pdf.js)

The published DOMPurify 3.5.1 archive offers Apache-2.0 as an alternative to MPL-2.0. The pako 2.2.0 archive contains its port under MIT and upstream compression source under Zlib. The checker accepts these two manifest expressions for those named packages. Keep their published notices with redistributed dependencies.

## Rust and automation

Desktop transfers use the already locked RustCrypto `sha2` 0.11.3 (MIT OR Apache-2.0) directly to compare the SHA-256 fingerprints of complete saved envelopes with Web Crypto. The two prior archives stay out of the combined IPC payload. This adds no new transitive packages or network access.

The desktop uses a committed Cargo lockfile and a pinned Rust toolchain. CI runs `cargo deny --locked check licenses advisories sources` using cargo-deny 0.20.2. Its license allowlist includes permissive licenses, Unicode data licenses and MPL-2.0 for native ecosystem dependencies; private application metadata is excluded. Review failures, source notices and advisories before changing exceptions. Cargo advisories need access to the RustSec GitHub advisory database. Dependency advisories can change independently of a commit.

The exact `Apache-2.0 WITH LLVM-exception` expression is allowed only for `target-lexicon`, a native target-description dependency. Its bundled license was checked; upstream metadata is unchanged.

The current locked Tauri 2.12.4 Linux GTK stack reaches `proc-macro-error 1.0.4` through `glib-macros`/`gtk3-macros`. RustSec RUSTSEC-2024-0370 is an informational **unmaintained** advisory, with no patched version. It reports no runtime vulnerability, but build-time code executes in the build environment and still has maintenance/supply-chain risk. `deny.toml` records one exact advisory-ID exception with rationale; unmaintained checks and all vulnerability checks remain enabled for other findings. Independent review verified this classification and the dependency trace. Reassess this exception on GTK/Tauri updates and before public distribution; do not describe the native graph as free of advisories. The passing gate is explicitly **with one documented maintenance advisory exception**.

GitHub Actions use immutable commit references with version comments. Only necessary package install scripts are enabled. Dependency updates go through review with the audit, license and source checks in place.

Before public distribution, gather licenses and notices for each target artifact and verify the source link in the built app. Desktop signing and notarization require a separate release assignment.

## Phase 2.1 native Save As additions

The Product Owner explicitly requested the supported Tauri 2 dialog API. This revision adds `tauri-plugin-dialog` 2.8.3 (MIT OR Apache-2.0) and `tempfile` 3.27.0 (MIT OR Apache-2.0), and makes the already locked `serde` a direct dependency for command deserialization. The lockfile adds 18 packages, including `rfd` 0.16.0 (MIT), `tauri-plugin-fs` 2.7.1 (MIT OR Apache-2.0), and native platform support. Existing package versions are unchanged. The filesystem plugin is a transitive implementation dependency of the official dialog API; the main-window capability grants no general filesystem or frontend dialog permissions. Native Rust code owns destination selection and atomic publication.

## Desktop dependency review after 0.4.1

The locked dialog plugin moves to 2.8.4 (MIT OR Apache-2.0) with `rfd` 0.17.2 (MIT) and keeps the existing GTK backend and filesystem plugin. The [dialog 2.9.0 manifest](https://docs.rs/crate/tauri-plugin-dialog/2.9.0/source/Cargo.toml) requires Rust 1.94 and Tauri 2.13. Review that upgrade together with the Rust toolchain and native runtime. The current build uses Rust 1.93.1 and Tauri 2.12.7.

The prebuilt Tauri CLI 2.13.1 is a build tool. Its [installer template checks](native-opening.md) cover the NSIS hooks and WiX directory lookup. No new application permissions, Cargo license exceptions or advisory exceptions are needed.

## Phase 2.2 targeted Tokio security patch

The Phase 2.2 CI run detected [RUSTSEC-2026-0384](https://rustsec.org/advisories/RUSTSEC-2026-0384), published 2026-10-21, in the already locked transitive `tokio 1.54.0`. The advisory describes a race/use-after-free in `tokio::time::Interval` on the multi-threaded runtime, and identifies `>=1.54.1` as patched (`<1.54.0` unaffected). The affected 1.54.0 release was yanked. Tauri and its networking/runtime dependencies reach Tokio; absence of direct Interval calls in application code is not treated as a safety guarantee.

A separate security commit updates only the Tokio lockfile entry to 1.54.1, retaining its Cargo-generated registry checksum and all other package versions/dependency edges. This is a targeted fix for the required security gate, not a maintenance batch or major-version upgrade. No manifest ranges, advisory exceptions, security gates or Dependabot PRs are changed. The pre-existing maintenance-only exception documented above remains unchanged. Native builds/tests and `cargo deny --locked check licenses advisories sources` must pass on the final PR commit before acceptance.

## Phase 2.5 text editor

The Studio UI adds ProseMirror model 1.25.12, state 1.4.4, view 1.42.8, history 1.5.1, commands 1.7.2 and keymap 1.2.3, with their small transitive modules. These packages are MIT licensed; installed package license files and the repository license inventory are checked. They implement caret/selection/IME, deterministic transactions and text undo without remote services. No upstream files are modified. Retain their license notices in distributed application artifacts. The portable project format stores Koxora's narrow run model, not library-specific editor JSON. No font file is bundled, so no proprietary-font redistribution permission is assumed. All font choices use local fallbacks documented in the [Phase 2.5 guide](workbook-rich-text.md).

## Phase 2.6 external URL opening

The desktop adds `open` 5.4.5 (MIT), pinned exactly for review, and makes the already locked `url` 2.5.8 a direct dependency. The lockfile adds only `open`, `is-wsl` 0.4.0 and `is-docker` 0.2.0, all MIT licensed, and removes/updates no existing package. No JavaScript dependency or allowlist exception is added.

Source inspection verified that Tauri's `tauri-plugin-opener` 2.7.2 delegates URL opening to `open::that_detached` with `shellexecute-on-windows` enabled. Studio uses that backend directly outside Linux AppImages; inside an AppImage it uses the same crate's launcher commands with a child environment stripped of AppDir-owned library/module paths. The `insecure` feature stays disabled. The plugin's unrelated Linux file-reveal implementation would also pull in zbus 5 and its standalone `zbus_names`, `zvariant` and `zvariant_derive` crates, which RustSec marks unmaintained (RUSTSEC-2026-0371, RUSTSEC-2026-0370 and RUSTSEC-2026-0372). Those dependencies are absent from the final lockfile, so no new advisory exception is needed.

Studio grants only the custom main-window `open_external_url` command, which validates the allowlist in Rust before handing the URL to the system default application. No arbitrary program is supplied, no plugin intercepts JavaScript links, and general opener/path/shell commands remain ungranted. Native advisory/license CI remains required; metadata review is not a vulnerability scan. Full local Tauri compilation is blocked in this environment by missing GTK/GLib development packages.

## Native file opening (#35)

The latest official `tauri-plugin-single-instance` 2.5.5 (MIT/Apache-2.0) implements required warm-launch delivery on Linux/Windows/macOS. Its Linux-only zbus 5.19.0 graph adds three exact informational maintenance notices: [RUSTSEC-2026-0370](https://rustsec.org/advisories/RUSTSEC-2026-0370), [RUSTSEC-2026-0371](https://rustsec.org/advisories/RUSTSEC-2026-0371), and [RUSTSEC-2026-0372](https://rustsec.org/advisories/RUSTSEC-2026-0372), for zvariant, zbus_names and zvariant_derive respectively. Independent review read the official RustSec entries and registry dependency metadata on 2026-11-09: these standalone crates were consolidated into zbus 6, there is no reported vulnerability or patched compatible standalone release, and the official plugin requires zbus ^5.9. A forced zbus 6 substitution would violate its dependency/API contract.

Unlike the optional file-reveal implementation rejected in Phase 2.6, this dependency supplies the explicitly assigned single-instance requirement. Retaining the official OS IPC implementation is preferable to introducing a bespoke IPC/authentication protocol solely to avoid maintenance notices. `deny.toml` documents only these three exact-ID maintenance exceptions, independently reviewed. Reassess on the next official plugin upgrade and before distribution. Vulnerability, license and source checks remain enabled; this is not an advisory-free claim or a blanket zbus exception. No existing dependencies are deliberately upgraded. The full locked Cargo gate and packaged OS tests are still required.

### Linux desktop dependency follow-up for v0.5.0

[RUSTSEC-2026-0724](https://rustsec.org/advisories/RUSTSEC-2026-0724) affects the previously locked `zbus 5.19.0`. Unknown D-Bus header fields or flags could stop the connection from reading further messages. Linux uses this dependency for single-instance file delivery and Secret Service keyring access. The lockfile updates [zbus](https://docs.rs/crate/zbus/5.19.1) and its matching macros to the corrected 5.19.1 release (MIT). Both use the existing 5.x line. The informational notices above concern separate packages.

The same check flagged the yanked GTK dependency `field-offset 0.3.6`. The lockfile selects [field-offset 0.3.8](https://docs.rs/crate/field-offset/0.3.8) (MIT OR Apache-2.0) within GTK's 0.3 range. It drops a build dependency on `rustc_version`. All three updated packages support Rust 1.87 and Studio uses 1.93.1. The existing `zvariant 5.15.1` satisfies the updated zbus minimum. Studio's manifest ranges, permissions and advisory exceptions remain unchanged.

The follow-up RustSec scan reported [RUSTSEC-2026-0740](https://rustsec.org/advisories/RUSTSEC-2026-0740) in `zbus 5.19.1` and [RUSTSEC-2026-0741](https://rustsec.org/advisories/RUSTSEC-2026-0741) in `zvariant 5.15.1`. Malformed or resource-intensive messages could disconnect the D-Bus client, cause a panic or exhaust memory. The desktop lockfile selects `zbus` and `zbus_macros` 5.19.2, `zvariant` 5.15.2 and `zvariant_utils` 4.2.1. All four use the MIT license and support Rust 1.87. Cargo resolved the Linux graph with the project's pinned toolchain. Archive checksums were verified against the lockfile. Package counts, dependency edges, permissions and advisory exceptions are unchanged.

[RUSTSEC-2026-0752](https://rustsec.org/advisories/RUSTSEC-2026-0752) describes a D-Bus service deadlock when a handler accesses the object tree while another call waits for the interface. The Linux build uses `zbus` through the single-instance plugin and the keyring. The locked `zbus` and `zbus_macros` versions are now 5.19.3 (MIT, Rust 1.87). Only the two versions and their checksums changed. The Linux dependency graph resolves with Rust 1.93.1 and the existing advisory policy.

## PR #62 targeted URL security patch

The follow-up desktop CI detected [RUSTSEC-2026-0592](https://rustsec.org/advisories/RUSTSEC-2026-0592) in the existing `url 2.5.8`: deeply nested `blob:` URLs can overflow the stack in `Url::origin()`. The patched release is `url 2.5.9`; its runtime requirement also raises the existing `form_urlencoded` minimum to 1.2.3. The manifest now requires `url >=2.5.9` within the existing 2.x range, and only those two package versions/checksums change in the lockfile. Their dependency edges and all other locked packages remain unchanged; the existing `percent-encoding 2.3.2` already satisfies the encoder's updated minimum.

Official crates.io metadata and published archive SHA-256 checksums were verified on 2026-11-23. Both packages retain MIT OR Apache-2.0 licensing, with byte-identical license files compared with the prior releases. No new dependency, native permission, advisory exception or gate bypass is introduced. Local Cargo is unavailable, so registry/archive verification is distinct from the required remote locked builds, tests and Cargo license/advisory/source gate. The earlier Phase 2.6 version note remains historical evidence.

The subsequent advisory scan detected [RUSTSEC-2026-0594](https://rustsec.org/advisories/RUSTSEC-2026-0594) in the existing transitive `cookie 0.18.2`. The advisory concerns private-cookie nonce reuse after a fork under specific Unix process/thread conditions and identifies 0.18.3 as patched. A separate targeted commit updates only that lockfile version/checksum. Official registry/archive verification confirms unchanged dependency declarations, features, minimum Rust version and byte-identical MIT/Apache license files. No exception is added for the advisory's deployment conditions; the full locked native gate remains required.

## PR #84 targeted serde_json security patch

The desktop advisory gate detected three RustSec advisories in `serde_json` 1.0.154. The manifest now requires 1.0.157 or a compatible later release. The lockfile resolves 1.0.157 with the same dependency graph. The official registry and published archive confirm the lockfile checksum, Rust 1.71 minimum, and identical MIT and Apache-2.0 license files. [RUSTSEC-2026-0649](https://rustsec.org/advisories/RUSTSEC-2026-0649) · [RUSTSEC-2026-0650](https://rustsec.org/advisories/RUSTSEC-2026-0650) · [RUSTSEC-2026-0659](https://rustsec.org/advisories/RUSTSEC-2026-0659)

## Desktop updater

The official Tauri updater is pinned to 2.14.1 under MIT or Apache-2.0. The native TLS feature uses the platform trust stack and the existing Linux OpenSSL prerequisite. Cargo's license, advisory and source gates cover the locked updater graph under the current policy. The [desktop update guide](desktop-updates.md) documents artifact verification and release configuration. [Tauri updater source](https://github.com/tauri-apps/plugins-workspace/tree/updater-v2.14.1/plugins/updater)

## Optional desktop provider access

The desktop model picker uses the already locked regex 1.13.1 (MIT OR Apache-2.0) directly for bounded local matching against retrieved model IDs. The native client also uses the already locked base64 0.23.1 (MIT OR Apache-2.0) directly to bound and validate explicit binary attachments. Neither change adds packages to the lockfile.

Studio v0.4.0 uses keyring 4.2.0 for system credentials on supported desktop targets. The provider client reuses reqwest 0.13.5 with native TLS and zeroize 1.x from the existing dependency graph. These direct dependencies use MIT or Apache-2.0 terms. Cargo.lock pins transitive versions. Check the existing cargo-deny policy for all targets before release. On Linux, test Secret Service in a disposable session. Missing access must fail without a plaintext fallback. Neither Web Studio nor Flatpak can activate this feature.
