# Studio Phase 2.7: simple templates and a categorized element library

**Version note.** This document records the Phase 2.7 baseline. Starting in v0.4.0 the standalone catalog moves to [Marketplace and My templates](local-templates.md). The historical examples remain regression fixtures. Studio downloads current offers from the website.

**Status: accepted by the Product Owner and merged in [PR #61](https://github.com/Koxora-Development/koxora/pull/61) on 2026-11-15 (`7efb135`), resolving the corrected [Issue #60](https://github.com/Koxora-Development/koxora/issues/60) scope. Public release remains a separate decision.** The Product Owner requested a shared template selection with several simple mind-map layouts and other small starters. More detailed templates must follow the availability of additional editor functions and a broader element library.

Relevant requirements are the initial built-in portion of EDIT-012 (template management), EDIT-015 (element libraries), EDIT-003/004/005/007/008 (ordinary elements, editing, connections and styles), and CORE-001/002/003/005/006/008/015/016 (shared local-first editing, portability, history and localization). The examples contribute editable starter content for DIAG-001/003/005/007. See the [feature catalog](../product/feature-catalog.md) and the [phase table](../roadmap.md).

## User flow

The project library and application menu open a dedicated **Templates** overview. Users can search, filter categories and inspect a preview before creating a project. The overview is part of the local application and works offline after provisioning. A blank project remains available through the existing creation action.

Choosing a template creates a separate ordinary editable project with fresh identities. It never changes the bundled template or overwrites an existing stored project. The existing protection for unsaved work remains in effect. Returning to the project library retains the library's normal navigation and project controls.

The generated shapes, text and connections use the same tools as a blank project: selection, movement, resizing, text/style changes, copy/duplicate/delete and undo/redo. Users can extend a starter with any existing palette element. No special mind-map authoring panel, hierarchy commands or additional copying/deletion restrictions are introduced by these templates.

## Built-in catalog

| Category     | Starters                                                |
| ------------ | ------------------------------------------------------- |
| Mind maps    | Radial brainstorming, a branching tree, and a study map |
| Flowcharts   | Simple process, Decision flow, and Approval and rework  |
| Organization | Small team                                              |
| Planning     | A weekly plan and a goals board                         |

The initial eight starters use supported shapes, text and ordinary connections. The automatic layout package adds **Approval and rework** as the ninth starter. It models a change request, alternative review paths that rejoin at an approval decision, and a return connection for resubmitting a revised request. Use it to try the flowchart layout in both directions. See [Automatic layout](hierarchy-layout.md).

Previews come from the same trusted declarative content as generated projects. They should accurately represent each starter's geometry, labels, colors and connections. Content is bundled with the application; no account, remote template service, downloaded artwork or runtime icon/font request is needed. UI labels and example starter text use English/German resources. Changing the interface language after creation does not translate or mutate a user's document.

## Categorized element library

The follow-up assignment adds ten generic built-in shapes: document, database, cloud, folded-corner note, predefined process, trapezoid, pentagon, octagon, chevron and cross. They extend the existing shape registry and use the normal label, style, transformation and connection behavior. They do not implement a database engine, cloud integration or domain-specific process semantics.

The follow-up category selection enables Basic, Flowchart, Symbols and Drawing together through a checkbox dialog, plus text search. Category and Remember selection changes take effect immediately; Close or Escape retains them. Search matches the selected language's labels, English labels and kind aliases. Select and Pan remain available regardless of filtering. If a filter hides an armed insertion tool, insertion returns to Select so a hidden tool cannot keep creating unexpected content. Keyboard navigation, accessible names and the normal editing tools remain available. The quick toolbar is bounded to 24 element entries; the labelled element browser adds matches in 48-item batches. See [text regions and library discovery](element-text-regions.md) for the current category and preference behavior.

The registry additions use ordinary nodes without a new schema or dependency. Older readers retain unknown kinds using their existing read-only fallback; their fallback geometry is not a promise of the new shape's exact appearance. Unknown imported data must remain intact. Current-reader rendering, picking, anchors and transforms require actual tests for the new contours.

The Product Owner's long-term goal is broad coverage of elements and templates offered by competing tools, plus additional useful original content. Track this as a maintained categorized inventory of implemented, planned and unsupported capabilities with provenance and validation evidence. A current subset must not be described as complete competitor parity. Reusable artwork requires established licensing and attribution; adding a generic shape is not evidence that a specialized diagram engine or its semantics is implemented.

Keep the first templates simple while this element library and the required editor functions expand. More elaborate templates should follow their actual supported editing capabilities rather than showing content users cannot meaningfully modify.

## Data and preservation

Each application of a template creates fresh project, document, page, layer, element and connection identities, with every connection pointing to its newly created endpoints. The catalog is immutable reusable source data. Editing one generated project must not alter another instance or a later preview.

Generated template content uses the portable project format and ordinary editor extensions. Applying a starter adds no special semantic domain model. Element-registry additions require their own verified compatibility behavior rather than silently rewriting imported content. Native export/import, save/reopen and offline editing must preserve the generated content as they do an ordinary project. Existing imported semantic models retain their established compatibility behavior; the template catalog does not reinterpret or rewrite them.

[User-saved local templates](local-templates.md) extend the catalog's EDIT-012 foundation. Studio v0.4.0 adds local template exchange and downloads from the curated Marketplace. Propose community templates by pull request to [Koxora-Development/koxora-marketplace](https://github.com/Koxora-Development/koxora-marketplace) for review before publication. More elaborate examples await the functions and element families needed to make their contents fully editable and useful.

## Acceptance scenarios

1. Open Templates from the library and application menu. Check search, category filtering, preview selection, an empty search result and returning to the library. Confirm a blank project can still be created.
2. Inspect all nine built-in starters, including all three mind-map layouts. Check that each preview represents the project that is created and that all labels are readable. Verify that **Approval and rework** includes the joined review paths and the rework connection.
3. Create two projects from the same starter. Rename and edit one, then open the other and create a third. Confirm the catalog and other projects are unchanged and generated identities/references are independent.
4. Edit text, move and resize elements, change colors, find and insert a shape through palette categories/search, copy/duplicate/delete and undo/redo. Ordinary editor commands remain available for every starter, including mind-map examples.
5. Save and reopen offline, export `.koxora`, import it as another project and continue editing. Check positions, text, styles and attached connections. Cancel a template creation while protecting unsaved work and verify the original project remains intact.
6. Use search, categories, preview and creation with the keyboard in English/German, light/dark themes, enhanced accessibility and 100–200% scale. Repeat in small windows; all controls and results remain reachable through appropriate reflow/scrolling.
7. Test the shared browser implementation and a target-native review build. Record actual browser, compilation and native manual evidence separately.

## Validation status

Baseline local evidence for the template and element implementation before the text-region and discovery follow-up:

- `pnpm check` passed TypeScript, lint, formatting, all **582 unit/integration tests**, documentation and dependency-license checks. Tests include fresh template identities, archive round trips, unrestricted ordinary editing/history, localized immutable catalog data and new shape geometry/anchors.
- The production web build passed through Playwright's server setup. The existing bundle-size warning remains.
- All **24 new browser cases** passed in Chromium desktop/mobile, covering template previews/filtering, independent project creation, ordinary duplication/deletion/history, unsaved-work protection, offline reopening, category/search behavior and EN/DE controls at 390/800 pixels and 200% scale. The final preview test also verifies explicit paragraph spacing.
- All **47 existing Chromium regression cases** passed across targeted runs for editing, projects, links, workbook/rich text, library layout and transforms. The library test now checks the working dedicated Templates entry while retaining the absence of a reserved empty template sidebar. Targeted mobile checks also passed.
- The native helper suite passed eight tests with one platform-specific skip. Rust/native packaging prerequisites are unavailable locally; GitHub build results and target-native manual acceptance are separate evidence.
- Independent review of the actual diff found and resolved preview paragraph fidelity and a narrow-angle document-contour anchor case. The final contour agreed with SVG fill sampling, and fine radial scans found no re-entry. No remaining actionable findings were reported.

The restored execution environment required the pinned pnpm version and restoration of its temporary package-store metadata before the dependency-license check. These setup changes do not alter repository dependencies. This evidence preceded the accepted PR #61 merge; public release remains separate. Earlier standalone mind-map test artifacts are not evidence for this implementation.

## Assigned text-region and discovery follow-up

The Product Owner's subsequent feedback adds distinct Container title/body regions, an insertable table with independently editable cells, title search in Local projects, and a multi-category selection/browser designed to scale within Koxora's own workbench. The initial rendered audit found Rounded rectangle and Container to be the only exact duplicate pair among the 21 then-registered kinds at three normalized sizes. Container now has a visible header divider; minimally different representations remain available. Container is not an automatic grouping parent.

The table is additional to the initial ten new generic shapes. Its bounded cell payload and container title use the required `element-text-regions-v1` compatibility feature. The [follow-up guide](element-text-regions.md) records the precise format, safe editing behavior, local preferences and search contract.

For that follow-up at `827debb`, `pnpm check` passed **602 unit/integration tests** and the type, lint, format, documentation and dependency-license checks; the production web build passed. The final rendered audit passed for all **22 registered kinds** at all three normalized sizes in Chromium. The native helper suite passed eight tests with one NSIS-specific skip. Independent review completed and its findings were fixed. See the follow-up guide for the precise review and scaling-evidence limits; the earlier 582-test template baseline remains separate. PR #61 subsequently received Product Owner acceptance and was merged on 2026-11-15. These automated results do not substitute for packaged target-native manual acceptance or approve a public release.

For the same `827debb` baseline, all **136 selected Chromium desktop/mobile browser cases** passed across the combined run and targeted follow-up. These cover structured elements, rendered duplicates, project search, category transactions, templates, editing/history, workbook/rich text, native archives, transforms and library layout, including EN/DE at 390px and 200%. The final follow-up passed all 28 cases after correcting a stale test locator and anchoring the category dialog for future preview-size changes. Firefox/WebKit and packaged target-native results remain separate CI/manual evidence.

## Further live text, table and connection editing

The Product Owner’s further feedback, included in the accepted PR #61 merge, extended this editor slice: text fields should be editable when clicked on the canvas, Header row must remain visually clear even in an empty table, tables need rectangular merge/split operations, and rich-text formatting must also apply to container titles and individual cells. Freehand elements gain centered rich labels without changing their stroke samples. Connections support independently attached or floating ends and arrowheads at either end. Existing ordinary labels and connector labels retain their rich-text editing path.

This adds per-region rich paragraph/run values and declarative cell spans under the additive `advanced-text-regions-v1` required feature, alongside the existing base text-region feature. Earlier plain payloads remain supported; earlier readers reject the new feature safely. Merging combines cell content without dropping formatted paragraphs, and splitting retains that content in the anchor. These editor capabilities support future more detailed templates; they do not change the initial eight built-in starters or establish spreadsheet formulas, dataset import or later semantic diagram engines. See the [text-region guide](element-text-regions.md) for exact data and acceptance contracts.

Valid element-property, rich-text and category-preference changes take effect live, with no Apply/Discard step. Closing a direct text editor retains accepted edits, and continuous changes to a field/session use bounded grouped history. Populated-cell removal and explicit rename/move/create/delete actions keep their confirmation controls. Newly authored Freehand labels use `freehand-text-v1`; floating connection ends and a connection start arrowhead use `floating-connection-endpoints-v1`. These compatibility declarations keep earlier readers from silently dropping newly authored content. Koxora context menus and native text-editing menus remain available while the embedded browser's fallback navigation menu is suppressed on other Studio surfaces.

Validation for this additional scope passed `pnpm check` with **657 unit/integration tests**, the production build, all **153 Chromium browser cases** across the complete run and targeted follow-ups, and **39 selected mobile cases**. The native helper suite passed eight tests with one NSIS-specific skip. Independent core review passed 99 targeted checks; core and UI findings were corrected and covered by regressions. See the text-region guide for details. Current-head CI and packaged target-native manual acceptance remain separate evidence. The earlier 602-test/136-browser-case evidence above describes the preceding `827debb` implementation only.

## Remaining phase work

The [roadmap](../roadmap.md) tracks user-saved templates and semantic diagram workflows as separate Phase 2 slices. Phase 3 covers data/charts and standard/interactive exports. Phase 4 covers network/IT and broader specialist diagrams. See the [design/template plan](../planning/studio-design-customization.md) and the [network plan](../planning/network-it-diagrams.md) for longer-term requirements.

## Follow-up in PR #62

[PR #62](https://github.com/Koxora-Development/koxora/pull/62), accepted and merged on 2026-11-23 (`27527a7`), extends the element catalog and adds [window, library and table improvements](window-library-tables.md), [individual dimensions and formulas](table-calculations.md), and [direct canvas table editing](direct-table-editing.md).
