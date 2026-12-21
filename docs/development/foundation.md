# Phase 1 development foundation

This records the Phase 1 baseline. For the current project model, persistence, native permissions, and recovery behavior added by Phase 2.1, see [project storage](project-storage.md). Statements about absent project features below describe Phase 1 only.

## Scope and architecture

This milestone implements a guest studio shell, shared UI and design tokens, English/German, light/dark preferences, offline shell caching, Tauri configuration, and development checks. It implements foundations for CORE-001, CORE-002, CORE-003, CORE-013, CORE-014, CORE-015, CORE-016, CORE-018, OPS-001, OPS-003, OPS-007 and OPS-011. These are partial foundations, not completion of every catalog acceptance case. The direct Phase 1 assignment narrows the earlier roadmap: no canvas, document schema or project files yet.

| Location              | Responsibility                                                             |
| --------------------- | -------------------------------------------------------------------------- |
| `apps/studio-web`     | Vite entry, React mounting, utility CSS, browser asset cache               |
| `apps/studio-desktop` | Tauri shell, restricted native configuration and bundles                   |
| `packages/studio`     | Shared studio composition and validated preference persistence             |
| `packages/ui`         | Reusable presentational components and semantic theme tokens               |
| `packages/i18n`       | Resources, locale registry, English fallback and Intl helpers              |
| `tests/browser`       | Guest, offline, storage failure, language/theme and responsive smoke tests |

Dependencies point from apps toward shared packages. The UI package has no application-state dependency. The translation package has no React dependency. Diagram engines, project persistence, import/export, collaboration and AI will be separate packages when their first real consumers are implemented. Keep domain logic independent of OS/React; inject storage/network adapters. See the [stack decision](../adr/0011-foundation-stack.md) and [localization decision](../adr/0012-localization-and-offline-shell.md).

## Setup and web startup

Use the existing isolated checkout. Create a Git worktree only when explicitly requested. Install Node.js 26.14.0 LTS and pnpm 10.34.9. Node.js 22 and 24 LTS also satisfy the supported engine range. Python 3.9+ is required for documentation validation (`python3` on Unix, `python` on Windows). `pnpm check:docs` selects the appropriate executable. Git attributes keep source line endings LF on every platform. Run the following from the repository root.

```sh
npm install --global pnpm@10.34.9
pnpm install --frozen-lockfile
pnpm dev
```

No secrets or `.env` file are required. Vite binds to loopback on port 5173. For local production validation:

```sh
pnpm build
pnpm preview
```

Preview uses port 4173. Open it online once, wait for the service worker to activate, then reload offline. The browser cache stores the shell, not user documents. Development mode is uncached. To reset a preview, unregister its service worker and clear site data. New application code is activated on a subsequent clean navigation lifecycle; there is no in-place update prompt yet. Do not rely on browser cache as a backup.

## Desktop prerequisites and commands

Use Rust 1.93.1 (pinned by `rust-toolchain.toml` in `src-tauri`). Install Rust via rustup and allow rustup to install the specified components. Tauri CLI is a workspace dependency; no global Tauri installation is needed. Official [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) are authoritative.

- Ubuntu/Debian builds require `build-essential curl wget file libwebkit2gtk-4.1-dev libxdo-dev libssl-dev librsvg2-dev libayatana-appindicator3-dev patchelf`. Install `libgstreamer1.0-0 gstreamer1.0-plugins-base` for the amd64 AppImage. Interactive startup requires a desktop display.
- Windows: Visual Studio Build Tools with C++ desktop tools and a supported Windows SDK, Rust MSVC toolchain, and WebView2 Runtime. Use a native Windows terminal.
- macOS requires Xcode command-line tools, Rust, and platform SDKs. Install both Rust targets for the universal DMG with `rustup target add --toolchain 1.93.1 aarch64-apple-darwin x86_64-apple-darwin`.

From the repository root:

```sh
pnpm desktop:dev
pnpm desktop:build
pnpm --filter @koxora/studio-desktop build:debug
```

The debug build disables installer bundling. For an explicit release target:

```sh
pnpm --filter @koxora/studio-desktop exec tauri build --target x86_64-unknown-linux-gnu --bundles deb,appimage --ci -- --locked
pnpm --filter @koxora/studio-desktop exec tauri build --target x86_64-pc-windows-msvc --bundles nsis --ci -- --locked
pnpm --filter @koxora/studio-desktop exec tauri build --target universal-apple-darwin --bundles dmg --ci -- --locked
```

Run each on its supported native host, not as Linux cross-compilation instructions. Bundles are written under `apps/studio-desktop/src-tauri/target/<target>/release/bundle/` (without `<target>` when the flag is omitted). They are development artifacts: unsigned/not notarized, with no updater, store publishing, or release upload. Windows ARM64 is not configured. Desktop grants no native command/plugin permissions. Future native adapters must add narrowly scoped capabilities with tests and review.

### Linux AppImage startup

The x86_64 AppImage bundles the [GStreamer app plugin](https://gstreamer.freedesktop.org/documentation/app/index.html) for WebKit's `appsink` element and the matching plugin scanner. Tauri's `bundleMediaFramework` option would copy every plugin installed on the build host. The explicit file list in `tauri.conf.json` keeps the bundle independent of that codec selection. Both files are LGPL-2.0-or-later. Preserve their package notices and make the matching sources available when redistributing them.

On Ubuntu or Debian with `xvfb xauth dbus-x11`, check a freshly built AppImage from the repository root. The test extracts the package, launches Studio with a clean profile and verifies that WebKit loads the bundled plugin without scanner or missing-element warnings.

```sh
xvfb-run -a dbus-run-session -- bash scripts/release/test-appimage.sh apps/studio-desktop/src-tauri/target/x86_64-unknown-linux-gnu/release/bundle/appimage/*.AppImage
```

## Local checks

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm check:docs
pnpm check:licenses
pnpm audit --audit-level high
pnpm build
pnpm exec playwright install --with-deps chromium firefox webkit
pnpm test:e2e
```

`pnpm check` combines type checking, linting, formatting, unit tests, documentation and JavaScript license checks. `pnpm format` updates formatting. Browser tests build and start production preview themselves. Use `pnpm test:e2e --project=chromium --project=mobile` for the representative Chromium run. A constrained environment can set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium` for those two projects; do not use that override with Firefox/WebKit. Browser reports/traces and license inventory are generated under `node_modules/.cache/koxora/`.

From `apps/studio-desktop/src-tauri`:

```sh
cargo fmt --check
cargo clippy --locked -- -D warnings
cargo test --locked
cargo install cargo-deny --version 0.20.2 --locked
cargo deny --locked check licenses advisories sources
```

There are no native domain unit tests yet: the native entry point only starts the shell. Do not treat a zero-test Cargo run as desktop UI verification. Shared behavior is tested through the browser; native UI acceptance still requires running each target on a real desktop.

## CI

Quality CI runs the combined checks and npm audit on Linux, Windows and macOS. Chromium, Firefox, WebKit and mobile smoke tests run on Ubuntu. Desktop CI runs Rust format, Clippy and tests on Linux x86_64, Windows x86_64, macOS Apple Silicon and macOS Intel. It uploads unsigned Linux DEB/AppImage and Windows NSIS bundles and packages one universal DMG for both macOS architectures. The `unsigned-desktop-universal-apple-darwin` artifact contains only the DMG. Rust license, advisory and source checks run separately. Workflow configuration alone is not proof of a successful Actions run. No branch protection or repository settings are changed.

## Verification and known limitations

Local evidence is recorded in the implementation PR and the committed [validation record](foundation-validation.md). Native GTK/WebKit development packages and an interactive display are absent in this cloud machine; native application startup, packaging and cross-OS behavior are not claimed. Browser downloads from Playwright's CDN and GitHub API access can be restricted by the environment; these are separate from working authenticated Git transport.

The original Phase 1 shell predated the project model, file round trip, canvas, project recovery and installable manifest. Its scope excluded authentication, backend, cloud, collaboration, AI, marketplace, plugin runtime, telemetry and production deployment. Preference persistence is not project persistence. No full WCAG certification, full RTL product translation, signing, notarization or public distribution license is claimed.

## Recommended next milestones

1. Define a minimal versioned document schema with golden fixtures, unknown-extension preservation and migration tests; evaluate the portable archive boundary.
2. Implement a local persistence adapter and explicit save/export/restore with quota/corruption/recovery tests.
3. Compare canvas engines on the same small scenes, licensing and accessibility cases before introducing one. Add command-based editing and undo/redo after that decision.
4. Run native bundles on each OS, close CI findings, test webview differences and storage, and add desktop UI automation before promising platform parity.

## Browser installation

The production web build serves an app manifest with a stable root identity, standalone display, 192 and 512 px icons, a maskable launcher icon and a separate 180 px touch icon. The artwork comes from the [desktop source](../../apps/studio-desktop/src-tauri/icons/source.svg). The maskable and touch icons use the mark at 80% on an opaque background. The service worker precaches these files with the application shell. Desktop builds skip PWA registration.

Load Studio over HTTPS or local loopback in a regular browser profile, wait for the worker to take control, then use the browser’s installation command or Add to Home Screen where available. Close and reopen all Studio windows to pick up a waiting service worker. Validate an offline reload and create a local project. Installation availability depends on the platform and browser. Private profiles may disable it. Export project backups before clearing site data.
