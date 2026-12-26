# Phased development roadmap

**Status: proposed sequence, without guaranteed dates, budgets, or automatic implementation authorization.** All [178 catalog requirements](product/feature-catalog.md) remain long-term scope.

| Phase | Scope | Acceptance evidence |
| --- | --- | --- |
| 0: Master planning | PRD, 178 requirements, architecture, agent/GitHub rules, email concept | Validated documentation PR, independent review, explicit Product Owner approval |
| 1: Foundation | Proposed monorepo/web shell, desktop spike, local storage, schema, English/German localization, CI | Reproducible web/desktop startup, local round trip, actual tests |
| 2: Editor alpha | Canvas/commands, undo/redo, mind map, flowchart, organization chart, template base | Guest/offline editing and shared files across targets |
| 3: Data and export | CSV/XLSX/ODS, charts, wizards, SVG/PDF/PNG, interactive HTML, GIF/video spikes | Data import and export fidelity/offline interaction |
| 4: Visualization breadth | UML, ER, BPMN, C4, network, Gantt, Kanban, wireframe, statistics, whiteboard | Cross-family reference projects |
| 5: AI and plugins | User keys, local models, prompts, preview/validation, sandbox, templates | Independent local core and safely tested optional capabilities |
| 6: Cloud and live teams | Accounts, sync, history, roles, CRDT/presence, comments, guests | Concurrent/offline merging, authorization, backups |
| 7: Community, self-hosting, enterprise | Marketplace, publication/moderation, Docker/backup, policies/SSO | Security, legal, and operating gates |
| 8: Stabilization and growth | Accessibility, translations, performance, distribution, release hardening | Platforms, migrations, recovery, support verified |

Before Phase 1, choose the first audience/journey, release acceptance scope, and technical comparison under O-002/O-003 and T-001 through T-004. Cloud pilot work also needs O-005/O-010 and privacy/account processes. Public release requires license, security reporting, support, and rollback readiness. Email setup requires a separate O-009 operations assignment.

Versions 0.1/0.3/0.5/0.7/0.9/1.0 and 1.x/2.x are illustrative maturity markers, not fixed cloud/enterprise delivery commitments. All 178 requirements need not ship before v1.0. Map releases by feasibility and value. Catalog waves P0–P3 are distinct from these numbered roadmap phases and GitHub priority labels.

The [detailed backlog](planning/roadmap-backlog.md) preserves M0–M8 and 27 initial engineering-item IDs. No issues, labels, milestones, workflows, or infrastructure are created by these planning tables. Each implementation needs a separate assignment and test evidence.

## Release status

### Studio v0.5.0 planning

The [v0.5.0 plan](planning/studio-0.5.md) and [tracking issue #142](https://github.com/Koxora-Development/koxora/issues/142) start with recovery of interrupted edits and editable draw.io import. Network tools, desktop AI, larger diagrams and Marketplace updates have separate acceptance cases. Prioritize a v0.4.2 patch if testing confirms an urgent regression. There is no scheduled release date.

### [Studio v0.4.1](https://github.com/Koxora-Development/koxora/releases/tag/v0.4.1) released on 2026-12-25

[PR #138](https://github.com/Koxora-Development/koxora/pull/138) shipped JSON exchange for one page, live editing of supported Mermaid, DOT and Markdown diagrams, copies, multiple selection, batch renaming and Empty Trash. [Issue #135](https://github.com/Koxora-Development/koxora/issues/135) remains open for recovery of incomplete drafts and desktop transfer tests.

- [Navigation](development/project-transfers.md) supports direct reordering, exact drop positions between projects and creating a page or document from its parent. The [editor](development/diagram-text.md) keeps supported source edits and canvas changes in sync.
- [Marketplace](development/local-templates.md#marketplace) separates Discover and Installed, prevents duplicate downloads of the same template version and supports six independent editor colors per mode. Compatible theme files remain available to v0.4.0.
- [Optional desktop chat](development/studio-workspace.md) streams replies, reports model and timing information and checks complete actions against project access. New network layouts account for device labels and cable crossings. Deletions and repaired replies require review. Web Studio and the offline Flatpak remain independent of model providers.

### [Studio v0.4.0](https://github.com/Koxora-Development/koxora/releases/tag/v0.4.0) released

- [Romanian and Ukrainian](product/internationalization.md#studio-language-selection) bring the number of built-in languages to thirteen. Check system-language matching, offline selection, Cyrillic labels and Romanian diacritics on each platform.
- Editor and distribution, #129–#133. Verify explicit update checks and safe activation, independent project expansion with positioned moves, the Draw and Shapes tools, palette-aware workspaces and category navigation at high scale. Check mixed font sizes across wrapped paragraphs in the editor and export.
- [Draw](development/drawing-and-web-updates.md) (DIAG-026) adds grouped handwriting, partial erasing, a highlighter and variable widths on devices without stylus sensors. Continue testing pen hardware across platforms.
- Phase 3 adds [line-delimited JSON](development/json-and-clipboard-import.md) and [chart value tables](development/data-charts.md) with an opt-in [offline HTML view](development/html-export.md). Choose a light or dark palette for the viewer independently of Studio. A separate export option lists connections on each page and links both ends and the path. Live data connections and general HTML filtering remain open.
- Phase 4 adds 15 isometric devices for a total of 27 and expands contour-based connection choices (DIAG-015). Technical port metadata and topology validation remain open.
- [Diagram text](development/diagram-text.md) supports editable imports of Mermaid classes, entity relationships, flowcharts, states and Gantt plans, DOT graphs and Markdown hierarchies. Structural export covers Mermaid classes and database schemas, DOT, Markdown and JSON. UML shapes and connection presets extend DIAG-010–012. Curated project examples also cover timelines, Kanban, SIPOC, database schemas and system context (DIAG-008–009, DIAG-013–014). Domain validation and live scheduling remain open.
- [Local template exchange](development/local-templates.md) extends EDIT-012 with confirmed imports and exports. The Marketplace (SITE-011, PLAT-007) has a dedicated Studio tab with a versioned catalog hosted on koxora.app. It replaces the separate Templates view. Browse editable projects, regional languages and interface palettes, mark local favorites and manage templates, languages and designs in **Installed** even when the site is down. Contributions go through the [Marketplace repository](https://github.com/Koxora-Development/koxora-marketplace). The website synchronizes published snapshots independently of Studio releases. Flatpak users import files from the website. Executable plugins depend on the planned sandbox.
- [Workspace layout and optional chat](development/studio-workspace.md) bring forward part of Phase 5. The live text editor, movable panels and workspace reset work offline. The opt-in desktop preview adds local model and provider settings, project generation and reviewed proposals across selected documents and projects. Account functions remain excluded. Provider and platform acceptance is open.
- See the [changelog](../CHANGELOG.md). Production signing, publication and rollout each require approval.

### Longer-term work and acceptance

- [Mobile feasibility](planning/mobile-feasibility.md) tracks #18. Browser emulation is a baseline. Android device checks and evaluation of iOS and iPadOS remain open.
- The [draw.io import preview](development/drawio.md) supports editable conversion in the development build. Compare page fidelity, conversion warnings and parser limits against the [plan for #20](planning/drawio-import.md).
- Office integrations (#15) depend on a stable editing and interoperability baseline. The [release process](development/release-process.md) and [native file opening](development/native-opening.md) describe the checks for #16, #17 and #35. Platform installation, signature, store and update checks remain separate from source-level verification.

### Optional desktop AI

[All local projects](development/studio-workspace.md) applies validated changes across projects when the user explicitly grants access. Review remains the default. [Issue #145](https://github.com/Koxora-Development/koxora/issues/145) covers multi-step edits, recovery and follow-up accuracy with local models and compatible endpoints. A Koxora-hosted AI service and its possible account requirements remain undecided.

### Marketplace contributions

Authors submit project templates, language packs and themes exclusively by pull request to [Koxora-Development/koxora-marketplace](https://github.com/Koxora-Development/koxora-marketplace). GitHub provides author sign-in and records the proposed files, licenses and revisions for review (PLAT-008, PLAT-009). The publishing service checks the reviewed main branch about every 15 minutes and updates the catalog on koxora.app after validating each snapshot. A failed sync preserves the last working catalog. Browsing, downloading and importing remain account-free. Neither Studio nor the website offers a Marketplace upload form.

Future work includes moderation and [revision tracking across all item types](https://github.com/Koxora-Development/koxora/issues/146). Optional cloud accounts remain a separate Phase 6 goal.

### Distribution history

[Studio v0.2.0](https://github.com/Koxora-Development/koxora/releases/tag/v0.2.0) includes the installable web editor, language packs, interface palettes and connection editing from [#124](https://github.com/Koxora-Development/koxora/pull/124). Linux delivery includes AppImage, DEB, APT and Koxora's signed Flatpak repository. The separate signing workflow from [#125](https://github.com/Koxora-Development/koxora/pull/125) signs the tested Flatpak input without changing the release source.

Distribution work continues alongside Phase 3. [#16](https://github.com/Koxora-Development/koxora/issues/16) tracks publication and updates, and [#17](https://github.com/Koxora-Development/koxora/issues/17) tracks platform packaging. Windows and macOS remain unsigned manual previews. Continue Windows 11 VM tests for new versions. Manual macOS testing is outstanding. The SignPath Foundation declined the application. Wider adoption may justify reapplying and revisiting the [signing integration](development/release-process.md#windows-signing-readiness). Apple signing and notarization are separate decisions.

## Accepted baseline and active editor milestone

Phase 2.3 was accepted and merged at `e2bd42c02ccf146555a48f19650c47d800ad8388`. Subsequent accepted editor milestones are Phase 2.4 interactive editing (#23), Phase 2.5 workbook/rich text (#39), and Phase 2.6 URL/page links (#51). Configurable desktop storage, native project opening, the Office-style workbench and project/element navigation were accepted and merged in #58 (`04e508eb75b5ff326ac366ea153d31fce5ab4cb4`). Element rotation/mirroring, optional enhanced accessibility and library refinements were accepted and merged in #59 (`8c464ed782b7f3473e9cf7ba96eb75f41cfd3f15`). Phase 2.7 simple templates, categorized element discovery, structured text regions, live editing and connection feedback were accepted and merged in #61 on 2026-11-15 (`7efb13538f4bd01934bdc254b271c4109180c874`). These merges do not authorize public releases, and native packaging/distribution acceptance remains separate.

The 2026-11-13 Product Owner assignment requested continued development in the existing phase order. The corrected first slice delivered simple templates, including several mind-map layouts and other small starters, using supported editor capabilities. PR #61 accepted that work. PR #62 addressed subsequent Product Owner feedback and was accepted and merged on 2026-11-23 (`27527a7`). PR #64 added local template save and apply and was accepted and merged on 2026-11-23 (`ba11a90`). More detailed templates follow when their required functions and broader element families exist.

| Editor slice | Scope and status |
| --- | --- |
| Phase 2.7: simple built-in templates | Accepted and merged in #61 on 2026-11-15. A local overview offers search, categories, previews and small editable starters, including several mind-map layouts. Applying a template creates a fresh ordinary project. Categorized element discovery, structured text regions, live editing and connection feedback belong to this accepted baseline. See [the implementation and acceptance guide](development/templates.md). |
| PR #62: windows, libraries, tables and connections | Accepted and merged on 2026-11-23. [Window/library/table improvements](development/window-library-tables.md), [individual table dimensions and formulas](development/table-calculations.md), [direct canvas table editing](development/direct-table-editing.md), and [adaptive ports and junctions](development/connection-ports-junctions.md). Includes a compact tabbed symbol ribbon, more IT/arrow/line shapes and layout corrections. |
| PR #64: user-saved local templates | Accepted and merged on 2026-11-23. [Save projects as reusable snapshots](development/local-templates.md), find them under My templates, and use them to create independent projects. Covers the local save and apply workflow for EDIT-012. |
| PR #65: automatic layout and workbench follow-up | Accepted and merged on 2026-11-24 (`10baa38`). [Preview and arrange connected shapes](development/hierarchy-layout.md) vertically or horizontally in one undoable step. The approval-process starter demonstrates decisions, rejoining paths and a rework loop. The [compact Insert menu](development/office-studio.md#compact-insert-menu) gives direct access to common tools and a searchable visual shape chooser. |
| PR #127: project navigation | Released in v0.3.0. [Move a page or a whole document to another local project](development/project-transfers.md) from the navigator with confirmation, offline storage and link preservation. |
| PR #127: shapes and connectors | Released in v0.3.0 for EDIT-005 and EDIT-015. Search [16 offline libraries](development/external-symbols.md), insert a graphic and attach real connections at contour-based points. [Imported SVGs](development/custom-artwork.md#connecting-custom-shapes) use the drawing contour. Raster images use their placement frame. |
| PR #127: fonts and artwork | Released in v0.3.0 for CORE-020, EDIT-015, DIAG-026 and IO-015. Choose [bundled or local fonts](development/custom-fonts.md) and [insert local images or static SVGs](development/custom-artwork.md). Check portability, export fidelity and rejection of unsafe inputs. |
| PR #127: seven additional languages | Released in v0.3.0. [Select any of eleven Studio languages as of v0.3.1](product/internationalization.md#studio-language-selection) and restart offline. Native-language review and desktop acceptance remain open. |
| PR #66: swimlane authoring | Accepted and merged on 2026-11-25 (`1b123b8`). [Use named horizontal or vertical lanes](development/swimlanes.md) for process steps and cross-lane connections. The service-request starter demonstrates the workflow. |
| Remaining Phase 2 diagram workflows | Further diagram semantics require implementation and acceptance evidence before Editor alpha is complete. |
| PR #67: local CSV and TSV import | Accepted and merged on 2026-11-26 (`4e6f0fd`). [Preview, import and inspect typed project datasets](development/delimited-data-import.md) for DATA-001 and the first DATA-007 and DATA-016 workflows. |
| PR #69: column and line charts | Accepted and merged on 2026-11-27 (`adb3689`). [Insert suggested charts from saved datasets](development/data-charts.md) and edit the fields, type, title and palette. Covers DATA-008 and the first DATA-009 and DIAG-017 workflows. |
| PR #70: area and pie charts and typed cell editing | Merged on 2026-11-29 (`b762179`). [Add area and pie displays](development/data-charts.md#area-and-pie-charts) and [edit scalar dataset cells](development/delimited-data-import.md#edit-a-saved-value) with live chart updates and Undo/Redo. Covers DIAG-017 and advances DATA-006 and DATA-009. |
| PR #71: local XLSX worksheet import | Approved and merged on 2026-11-30 (`e8b99f0`). [Choose a worksheet and review its columns](development/xlsx-import.md) before saving a typed dataset for use offline and in charts. This is the XLSX part of DATA-002 and extends the local type and snapshot workflows in DATA-007 and DATA-016. |
| PR #72: ODS and local dataset refresh | Approved and merged on 2026-11-30 (`1e41d5d`). [Import an ODS worksheet and update saved rows from a local file](development/ods-and-dataset-refresh.md). Preserves chart bindings and makes a compatible file refresh one Undo/Redo step. Covers DATA-003 and advances DATA-009 and DATA-016. |
| PR #73: scatter plots and histograms | Approved and merged on 2026-12-01 (`5cee90b`). [Compare two numeric columns or show the distribution of one](development/data-charts.md#scatter-plots-and-histograms). Both chart types use saved datasets and update with local edits and refresh. Advances DIAG-018. |
| Phase 3: page image export | [Export the active page as SVG, PNG or JPEG](development/page-image-export.md) with format-specific backgrounds and selectable raster resolution. Covers IO-002 and IO-003 and advances IO-014 and IO-016. |
| Phase 3: bubble and radar charts | [Compare positions and sizes or profiles across numeric fields](development/data-charts.md#bubble-and-radar-charts). Both use saved datasets and the page image export. Completes DIAG-018 with the scatter and histogram slice. |
| PR #81: file and data menus | Accepted and merged on 2026-12-05 (`8c76719`). Studio separates project and dataset operations, exports individual datasets as CSV and binds Save as to Ctrl/Cmd+S. See [the Studio menus](development/office-studio.md) and [CSV export](development/delimited-data-import.md#export-a-dataset). |
| PR #82: PDF export | Accepted and merged (`62755c6`). [Export the active page or document to PDF](development/pdf-export.md) with page settings and compatible links. Advances IO-004, IO-014 and IO-016. |
| PR #84: print and paper layout | Accepted and merged on 2026-12-12 (`2d3de9f`). [Print or save a PDF from one dialog](development/pdf-export.md) with preview enabled, more paper sizes, margins, scale and drawing coordinates. Advances IO-004 and IO-013. |
| PR #85: print presets and page selection | Accepted and merged on 2026-12-12 (`16818d5`). [Print or save selected pages and reuse layout presets](development/pdf-export.md). Advances IO-004, IO-012 and IO-013. |
| PR #86: standalone HTML export | Accepted and merged on 2026-12-13 (`8b22fe4`). [Open one portable HTML file offline](development/html-export.md) with inline SVG drawings, zoom, page navigation and supported diagram links. First HTML export slice of Issue #24. Advances IO-005, IO-014, IO-016 and IO-017. |
| PR #87: JSON and clipboard import | Accepted and merged on 2026-12-13 (`8a28bc5`). [Choose record arrays and columns from JSON, or paste a copied table](development/json-and-clipboard-import.md). Advances DATA-004, DATA-005, DATA-007 and DATA-016. |
| PR #88: dataset transformation | Accepted and merged on 2026-12-13 (`76d2b80`). [Filter rows, group values and sort the result](development/dataset-transformation.md) before saving a separate dataset. Advances DATA-010 and DATA-016. |
| PR #89: calculated dataset columns | Accepted and merged on 2026-12-14 (`6515e56`). [Calculate numeric values from columns and constants](development/dataset-transformation.md#calculated-column) before filtering, grouping and sorting. Advances DATA-011. |
| PR #90: chained calculations and reusable recipes | Accepted and merged on 2026-12-14 (`70206c9`). [Combine calculations in order and rerun a saved transformation](development/dataset-transformation.md#rerun-a-saved-transformation) against the current source rows. Advances DATA-011 and DATA-016. |
| PR #91: transformations for another source | Accepted and merged on 2026-12-16 (`839f8a6`). [Match recipe columns to a different dataset](development/dataset-transformation.md#apply-a-recipe-to-another-dataset) and save a new result. Advances DATA-010, DATA-011 and DATA-016. |
| PR #93: dataset formula expressions | Merged on 2026-12-16 (`7609721`). [Write arithmetic formulas with parentheses and column references](development/dataset-transformation.md#write-a-formula). Advances DATA-011. |
| PR #119: chart creation preview | Merged on 2026-12-17 (`8e55083`). Review the [suggested chart and fields](development/data-charts.md) before inserting it. Cancel leaves the project unchanged. |
| Further Phase 3 data and export | Legacy XLS, other visualization types, further data-source workflows and richer HTML interactions, followed by the planned animation/video experiments. |
| Late Phase 3: Studio appearance presets | Merged in #124 and released in v0.2.0. Preview, apply, cancel or reset four local interface palettes independently of system appearance and the drawing. See the [Studio appearance plan](planning/studio-design-customization.md#schedule). |
| Phase 4: visualization breadth | Studio v0.4.0 expanded the [isometric library](planning/network-it-diagrams.md#isometric-library-expansion) from twelve to 27 devices. Continue with network/IT families, ports, metadata, templates and the other diagram families in the preserved table above. See [network and IT planning](planning/network-it-diagrams.md). |
| Early Phase 4: personal Studio designs and embedded images | A named personal interface palette, three further presets and local image placement shipped in v0.3.0 with #127. Continue expanding network symbols. See [embedded images and symbol libraries](planning/network-it-diagrams.md#embedded-images-and-symbol-libraries). |

The Product Owner's long-term goal is to cover the element and template breadth of competing tools and add further useful content. Maintain a categorized implementation inventory with provenance and actual support evidence; do not advertise complete competitor parity without verification. Element-library expansion maps to EDIT-015 and remains incremental.

The Phase 2.7 catalog is the first built-in template slice of EDIT-012. Local user templates extend it with save, apply, import and export. Community templates follow the [Marketplace contribution process](#marketplace-contributions). Studio appearance and document templates have separate delivery steps in the [customization plan](planning/studio-design-customization.md).
