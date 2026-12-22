# Mobile feasibility and device tests

[Issue #18](https://github.com/Koxora-Development/koxora/issues/18) asks whether an installed app would improve on the offline web app. Start with Android. Evaluate iOS and iPadOS separately if the Android results justify further work. The Product Owner has authorized investigation only. A prototype, supported OS versions and distribution each remain open decisions.

The roadmap prioritizes stable web and desktop editing. Use Phase 2 editing and Phase 3 file exchange as the workload, and Phase 8 accessibility, recovery and distribution as the assessment criteria. This investigation has no scheduled release. Apply CORE-001 through CORE-010, CORE-012, CORE-014 through CORE-018 and IO-001.

## Establish the web baseline

Record the commit, browser engine, viewport, input method and skipped cases. In `playwright.config.ts`, the mobile project uses Chromium with the iPhone 13 device profile. The WebKit project uses desktop Safari settings. Neither exercises a physical device or a native file picker.

| Existing checks in `tests/browser/` | What needs a real device |
| --- | --- |
| `canvas.spec.ts` checks high pixel density and synthetic touch and pen events. Its gesture case replaces pointer capture. | Test real capture and cancellation, OS edge gestures, rotation, palm rejection and simultaneous touches. |
| `drawing.spec.ts` checks stroke widths, partial erasing and controls at 390 px and 200% interface scale. | Check sensor readings, missing pressure or tilt, finger-only operation and the on-screen keyboard. |
| `web-app.spec.ts` and `web-updates.spec.ts` cover offline startup, picker cancellation and deferred updates. | Install the PWA where available. Test file providers, background eviction, app restart and device storage pressure. |
| `project-transfer.spec.ts` and `library-batch.spec.ts` exercise offline transfers, concurrent changes and confirmation. | Verify touch-only selection, a move without dragging, and recovery after interruption between writes. |

Repeat the device tasks below in the browser and installed PWA first. List reproducible gaps that require a native capability. Fix shared interaction problems in Studio once. If no material native benefit emerges, recommend retaining the web route.

## Plan a minimal Android prototype

After separate approval, compare a Tauri 2 shell with the web baseline on an Android phone with limited memory and a tablet with a keyboard and pen. Record the device, RAM, OS, System WebView version, available disk space and display scale. Include the oldest proposed supported environment and a current one. Use the same fixtures and offline conditions throughout.

- Reuse `packages/editor-core`, `packages/project`, the Studio renderer, localized controls and the `ProjectRepository` contract in `packages/persistence`. Keep one portable archive schema.
- Review `apps/studio-desktop/src-tauri/src/main.rs` and `Cargo.toml` command by command. The desktop dialogs convert selections to paths. Use Android's Storage Access Framework to open and create documents through content URIs. Treat a provider as a stream with revocable access. Copy validated input to private storage. Export a separate copy and grant temporary read access only to a chosen share recipient.
- Keep revision checks, previous snapshots and explicit recovery in app-private storage. Specify migration, backup and uninstall behavior. Avoid broad filesystem access. Audit each plugin for mobile support, permissions, licenses and maintenance. Exclude desktop updater, single-instance routing, printing and credential access unless separately justified and tested.
- Compare compact phone editing and full tablet editing on identical tasks. Record which actions need a pointer, hover or a second hand. Offer visible alternatives to gestures. A reduced phone mode must preserve every unedited field when saving.

## Device acceptance tasks

Use a small two-page project with a locked layer, attached connectors, multilingual rich text, freehand strokes, an embedded image and an unknown optional extension. Add a larger multi-document fixture with a dataset and chart. Record archive size and element counts. Use disposable copies.

1. With networking disabled after provisioning, launch without an account. Import from a local provider, edit a label, move and resize a node, reconnect an endpoint, draw, erase and undo. Switch pages, save, terminate and reopen. Export to a new file, edit on desktop, reopen on web and return to the device. Compare page order, IDs, anchors, assets by hash, extension values and intended edits after each step. Account explicitly for changes to view, timestamps and any confirmed ID remapping.
2. Pan and pinch during selection, rotate mid-drag, interrupt a stroke, open the keyboard over a field and resume after backgrounding. Confirm no phantom stroke, accidental deletion or hidden confirmation. Repeat in portrait and landscape, English and German, at 200% scale. Check accessible names, reading order, focus return and completion with TalkBack, hardware keyboard and touch alone.
3. Cancel each picker, revoke access, disconnect a provider, exhaust storage, open malformed and unsupported archives and trigger a stale save. Verify the input and existing projects stay intact. The UI must report incomplete writes and keep edits exportable. Kill the app before, during and after a save. Verify the last acknowledged save, explicit recovery, and a recoverable outcome for interrupted moves. Repeat across an in-place schema or app upgrade.
4. For each fixture, record five cold opens, five save and export cycles, and frame times over a repeatable 30-second pan and zoom. Compare median durations, peak memory, 95th-percentile frame time, crashes, task completion and required assistance against the PWA on the same hardware. Set acceptable budgets with the Product Owner before rating performance. Record unsupported measurements as unmeasured.

## Decide whether to proceed

Block a recommendation for any silent content loss, false save success, unauthorized file access, required network access for local work, or an inaccessible essential task. Report results per device and task, remaining defects, platform-specific code, plugin gaps, ongoing device and CI costs and the smallest useful phone and tablet scope. Recommend web only, a narrower trial or a separately scoped Android implementation.

For Android distribution, assess Play AAB signing, update and migration requirements and the support cost of a separately signed APK. For an Apple investigation, budget macOS, Xcode, provisioning and real iPhone and iPad hardware. Repeat the matrix with WKWebView, Files and document pickers, scoped file access, VoiceOver and Pencil. Verify app suspension, safe areas, TestFlight and App Store prerequisites. The shared iOS file-open conditional in the desktop shell provides no device acceptance evidence.

Use store-managed updates for store installs. Follow [issue #16](https://github.com/Koxora-Development/koxora/issues/16) for separate merge and public release approval. Signing, store submission and website listings require their own authorized steps. Add a store link only after verifying a published listing.

Platform references for the investigation include Tauri's [prerequisites](https://v2.tauri.app/start/prerequisites/), [mobile plugins](https://v2.tauri.app/develop/plugins/develop-mobile/), [Google Play](https://v2.tauri.app/distribute/google-play/) and [App Store](https://v2.tauri.app/distribute/app-store/) guides.
