# Koxora

A local-first visualization studio. The shared browser/desktop shell supports thirteen [interface languages](docs/product/internationalization.md#studio-language-selection), persistent preferences, and light/dark themes. Versioned projects, local saves, `.koxora` import/export and previous-save recovery support an interactive canvas with direct shape insertion, selection, movement, resizing and undo/redo.

[Download Studio](https://koxora.app/en/download/) · [Release notes](https://github.com/Koxora-Development/koxora/releases) · [Code signing policy](CODE_SIGNING.md)

[The latest Studio release](https://github.com/Koxora-Development/koxora/releases/latest) is available as an installable [web app](https://studio.koxora.app/) and for Linux via AppImage, DEB, APT and Koxora's signed Flatpak repository. The Windows EXE and MSI and the macOS DMG are unsigned previews for manual installation.

The v0.4.0 development build supports [editable diagrams from text](docs/development/diagram-text.md), including Mermaid classes, Gantt plans, DOT graphs and Markdown headings. The element picker includes UML tools and 27 isometric devices.

## Quick start

Use Node.js 26.14.0 LTS (see `.node-version`) and pnpm 10.34.9 (see `packageManager`). The supported Node.js 22 and 24 LTS lines also satisfy the engine range. Python 3.9+ runs the documentation validator.

```sh
npm install --global pnpm@10.34.9
pnpm install --frozen-lockfile
pnpm dev
```

Open the address Vite prints. No account, backend, environment variables, or API credentials are needed. For offline reload, use the production build: `pnpm build && pnpm preview`; load it online once and let its service worker finish installation. Development mode does not cache the application.

```sh
pnpm check
pnpm exec playwright install --with-deps chromium firefox webkit
pnpm test:e2e
```

Studio builds and tests use this public repository. The marketing website, its contact service and its deployment tools are maintained together in a private repository. [Public website](https://koxora.app) · [Website repository](https://github.com/Koxora-Development/koxora-website)

Run `pnpm capture:studio` to generate Studio screenshots and their dimension manifest for the website. The files are written to `out/studio-screenshots/`. Set `KOXORA_STUDIO_SCREENSHOT_DIR` to use another directory.

Project behavior, the supported file profile, manual acceptance, and current limitations are in the [project storage guide](docs/development/project-storage.md). The [storage ADR](docs/adr/0013-project-storage.md) records the versioned ZIP `.koxora` container and local persistence boundaries.

Desktop commands and native prerequisites, module boundaries, license checks, verification evidence, and limitations are in the [development guide](docs/development/foundation.md). The [stack ADR](docs/adr/0011-foundation-stack.md) and [localization ADR](docs/adr/0012-localization-and-offline-shell.md) record the choices and their tradeoffs. See the [release process](docs/development/release-process.md) for signing and publication.

## License

Koxora Studio's first-party source code, including the browser editor, desktop app and shared packages, is licensed under the [Mozilla Public License 2.0 (MPL-2.0)](LICENSE).

> This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

Koxora branding and logos are outside this source license. Third-party components and assets retain their own licenses, including the [Tabler icons](apps/studio-web/public/licenses/tabler-icons.txt). Creating a diagram in Studio does not place your own work under the MPL.

Studio also includes [external symbol libraries](docs/development/external-symbols.md), [additional font families and local font import](docs/development/custom-fonts.md), and [image and SVG import](docs/development/custom-artwork.md). See the [symbol notices](apps/studio-web/public/licenses/external-icons.txt) and the individual licenses in the same folder.

## Product and planning

The [PRD](docs/product/prd.md), [178-entry catalog](docs/product/feature-catalog.md), [CSV](docs/product/feature-catalog.csv), [vision](docs/product/vision.md), [decision register](docs/decisions.md), [architecture](docs/architecture.md), [roadmap](docs/roadmap.md), and [Phase 0 acceptance](docs/phase-0.md) remain the authoritative planning baseline. Historical technology proposals describe long-term possibilities; the implemented foundation and project-storage choices are documented in their ADRs and remain subject to the stated review status.

Studio initially follows system language and appearance. English is the fallback language. You can choose English, German, Spanish, French, Italian, Brazilian Portuguese, Dutch, Polish, Turkish, Swedish, Czech, Romanian or Ukrainian independently of the system. All technical work remains English. See [internationalization](docs/product/internationalization.md), [agent instructions](AGENTS.md), [contributing](CONTRIBUTING.md), and [security reporting](SECURITY.md).

Use the [live editor](docs/development/diagram-text.md) to preview a diagram while typing. The [workspace guide](docs/development/studio-workspace.md) covers movable panels, recovery and the optional desktop chat in the v0.4.0 preview. No account or model is required for ordinary editing.

The [licensing and business model](docs/product/pricing-and-licensing.md) describes the scope of the Studio license. Branding, Windows and macOS signing, cloud, hosted AI, collaboration, and community moderation policies remain open.

Phase 2.2 adds the [interactive canvas foundation](docs/development/interactive-canvas.md): pan/zoom, per-page portable views, grid settings and read-only geometry previews. Phase 2.3 extends this foundation with basic element editing. The renderer choice is documented in [ADR 0014](docs/adr/0014-interactive-canvas.md), pending Product Owner review.

Phase 2.3 adds [shapes, editable text and connections](docs/development/shapes-text-connections.md): insert shapes, edit labels/styles, connect endpoints, and save/reopen portable diagrams offline. [ADR 0015](docs/adr/0015-shapes-text-connections.md) documents the registry, geometry, extension fields and command boundary.

Phase 2.4 adds [interactive editing](docs/development/interactive-editing.md): visual palette, direct insertion, multiselection, drag/resize, unified free/attached Line and Arrow tools with visible cardinal ports, whole-label typography, a searchable EN/DE shortcut reference, duplicate/delete, alignment, bounded undo/redo and inline project renaming. [ADR 0016](docs/adr/0016-interactive-editing-history.md) records history and preservation rules. Phase 2.4 was accepted and merged in #23.

Phase 2.5 adds [workbook navigation and rich text](docs/development/workbook-rich-text.md): page/document navigation, identity-safe page operations, per-page views, mixed word formatting, a searchable 20-family local font catalog, atomic batch properties, a freehand pen, stacking and contextual alignment/non-overlap arrangement. [ADR 0018](docs/adr/0018-workbook-rich-text.md) records its additive storage and history contracts. Studio Phase 2.5 was manually accepted and merged in #39 on 2026-10-28.

Phase 2.6 adds [explicit diagram links](docs/development/interactive-links.md): author URL or same-project page destinations in element properties, then follow with Open link or Alt+Enter. Native project round trips, undo/redo and stable page identities preserve links. The first links milestone was accepted and merged in #51.

Configurable desktop project storage is documented in [the storage-location guide](docs/development/desktop-storage.md), including migration, retained backups, explicit recovery and CachyOS acceptance. It was accepted and merged in #58.
[Native project opening](docs/development/native-opening.md) documents `.koxora` cold/warm opening, file associations, the optional per-user AppImage integration helper and the packaged OS acceptance matrix. Review builds are not public releases.

The [Office-style workbench](docs/development/office-studio.md), merged with the storage/opening/navigation work in #58, replaces large property dialogs with a compact dock and conventional application menus. [Element rotation and mirroring](docs/development/element-transforms.md), system preferences, optional enhanced accessibility and library layout refinements were accepted and merged in #59. More interface design presets and customization are [planned future work](docs/planning/studio-design-customization.md); the initial built-in template overview was accepted with Phase 2.7 below. A separate [network and IT diagram plan](docs/planning/network-it-diagrams.md) covers Phase 4 device symbols, ports, technical details and later software architecture families.
The remaining editor project/element navigation from Issue #24 was accepted and merged in #58. [The navigation guide](docs/development/project-element-navigation.md) describes explicit local project identities, element camera/highlight targets, missing-target import/relink guidance and portable optional version-2 links. [Standalone HTML export](docs/development/html-export.md) supports a subset of diagram links.

[Phase 2.7 simple built-in templates](docs/development/templates.md) was accepted and merged in PR #61 on 2026-11-15 (`7efb135`), including the categorized library, structured text regions, live editing and connection feedback. That release offered search, categories, previews, several mind-map layouts and other small starters made from existing elements. Applying a template creates a fresh ordinary project that uses the normal editor controls. The same accepted assignment expanded the built-in element palette with category and search navigation. Long-term element/template coverage is tracked incrementally; more detailed templates await the additional functions and element families they need. The phase table in [the roadmap](docs/roadmap.md) remains the sequencing baseline before Phase 3 data/export and Phase 4 network expansion.

[PR #62](https://github.com/Koxora-Development/koxora/pull/62) was accepted and merged on 2026-11-23 (`27527a7`). It adds [movable editing windows, expanded element libraries and table operations](docs/development/window-library-tables.md), [table dimensions and local formulas](docs/development/table-calculations.md), [direct canvas table editing](docs/development/direct-table-editing.md), and [adaptive connection ports and branching junctions](docs/development/connection-ports-junctions.md) in a compact Shapes/Connections ribbon. Public release and deployment remain separate decisions.

[PR #64](https://github.com/Koxora-Development/koxora/pull/64) was accepted and merged on 2026-11-23 (`ba11a90`). Studio can save the active project as a reusable snapshot and create independent projects from My templates. The v0.4.0 development build also exports these snapshots, imports ordinary project files as templates and provides a separate Marketplace tab for installing project templates, language packs and appearances from koxora.app. The Marketplace replaces the separate Templates tab and includes local favorites and My templates. Studio requires no account. See [user-saved local templates](docs/development/local-templates.md).

Submit project templates, language packs and themes by pull request to [Koxora-Development/koxora-marketplace](https://github.com/Koxora-Development/koxora-marketplace). Browsing and downloading remain open to everyone.

[PR #65](https://github.com/Koxora-Development/koxora/pull/65) was accepted and merged on 2026-11-24 (`10baa38`). Studio can preview and arrange hierarchies and flowcharts in one step, and the Insert menu offers a visual shape chooser and direct access to common tools. See the [automatic layout guide](docs/development/hierarchy-layout.md) and [workbench guide](docs/development/office-studio.md#compact-insert-menu).

[PR #66](https://github.com/Koxora-Development/koxora/pull/66) was accepted and merged on 2026-11-25 (`1b123b8`). Named lane shapes organize process steps by role, and the service-request starter demonstrates a flow across three lanes. See [swimlane authoring](docs/development/swimlanes.md).

[PR #67](https://github.com/Koxora-Development/koxora/pull/67) was accepted and merged on 2026-11-26 (`4e6f0fd`). Review a bounded preview, confirm the header and column types, and inspect the imported dataset after reopening the project. See [local CSV and TSV import](docs/development/delimited-data-import.md).

[PR #69](https://github.com/Koxora-Development/koxora/pull/69) was accepted and merged on 2026-11-27 (`adb3689`). Choose **Insert → Chart…** to insert a suggested column or line chart from a saved dataset. See [charts from project data](docs/development/data-charts.md).

[PR #70](https://github.com/Koxora-Development/koxora/pull/70) merged on 2026-11-29 (`b762179`). It adds area and pie charts and [typed cell editing for saved datasets](docs/development/delimited-data-import.md#edit-a-saved-value). Bound charts update when a saved value changes.

[Local XLSX worksheet import](docs/development/xlsx-import.md) lets you choose a sheet, review its column types and save its values as a project dataset.

[PR #72](https://github.com/Koxora-Development/koxora/pull/72) merged on 2026-11-30 (`1e41d5d`). [ODS import and dataset refresh](docs/development/ods-and-dataset-refresh.md) add LibreOffice worksheets and let you replace rows in a saved dataset from a compatible local file while keeping its chart bindings.

[PR #73](https://github.com/Koxora-Development/koxora/pull/73) merged on 2026-12-01 (`5cee90b`). [Scatter plots and histograms](docs/development/data-charts.md#scatter-plots-and-histograms) compare two numeric columns or count values from one. Both update from their saved dataset.

[Bubble and radar charts](docs/development/data-charts.md#bubble-and-radar-charts) compare positions and sizes or profiles across multiple numeric columns. They use the same local dataset bindings and page image export.

[Page image export](docs/development/page-image-export.md) saves the visible contents of the active page as SVG, PNG or JPEG without editor controls. PNG and JPEG offer 1×, 2× or 3× resolution.
