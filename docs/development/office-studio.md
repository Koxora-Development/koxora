# Office-style Studio workbench

The Product Owner rejected the compact-dialog refinement in PR #56 and requested a substantially denser, conventional Office application structure. This follow-up is based on that combined review branch; it includes the unmerged storage, file-opening and project/element navigation work. Merge and publication still require explicit approval. Relevant requirements are CORE-001–006/010/015–017, EDIT-011 and OPS-001/003/007–009.

## Structure and behavior

A fixed application menu exposes File, Edit, View, Insert, Format, Data and Help. A narrow quick-access toolbar holds file actions, history, navigation and panel controls. The project tree stays on the left, the drawing occupies the remaining center, and properties dock on the right. Project naming has one location in the toolbar. The Issue #57 follow-up removes the bottom status bar. Language is in Settings → General and the color scheme is in Settings → Appearance. Both offer a System default option. See [element transforms and interface follow-up](element-transforms.md).

**File → Import** groups Koxora projects, draw.io files, diagrams from text and SQL schemas. **File → Export** groups page images, HTML and diagram structures. **Save as…**, **Save as template…** and **Print…** remain directly in **File**. Studio saves changes on the device automatically. **Save as…** (Ctrl+S or Cmd+S) creates a portable `.koxora` copy through the desktop save dialog or a browser download. **Data** brings together project data, dataset import and CSV export, chart creation and editing a selected data chart. Use **Insert → Chart…** when adding a chart from the canvas. See [dataset import and export](delimited-data-import.md) and [page image export](page-image-export.md).

**File → Print…** (Ctrl+P or Cmd+P) opens with the preview visible. Choose paper, margins, scale and coordinates, then print or save as PDF. [Print pages and export PDFs](pdf-export.md)

**File → Export → HTML…** saves the active page, document, or project as an offline browser file with supported diagram links. [Standalone HTML export](html-export.md)

Element properties use Format, Text and Links tabs. Applying a single-element form commits one existing edit transaction; Discard resets the form. Switching tabs retains the draft. Selection, project/page navigation, tools, history, file saves/exports and native opening cannot silently discard an unapplied form. Queued native requests resume after Apply or Discard. The draft indicator is distinct from the committed project's saved status. Invalid fields reveal their tab and receive focus. Clean forms refresh after model/history changes. Multi-selection formatting retains its existing immediate-application semantics.

Open Settings from the File menu or the toolbar gear. General preferences work in the browser and on desktop. Project storage is available on desktop. File opening appears when the desktop runtime supports AppImage registration. AppImage setup is under File opening → Application menu and Open With (Dateien öffnen → Anwendungsmenü und Öffnen mit). See [native opening](native-opening.md) for desktop registration limitations and wrapper usage.

Context menus expose short action groups and nested stacking/alignment commands. The menubar has roving keyboard focus, arrow/Home/End navigation and Escape/Tab dismissal. Nested menus retain keyboard focus during pointer movement. Panels can be hidden; narrow windows overlay them rather than squeezing the document. Light/dark and EN/DE share the same structure; no online service is introduced.

## Compact Insert menu

The Product Owner follow-up in [PR #65](https://github.com/Koxora-Development/koxora/pull/65) gives **Insert** a short list of commands. **Shapes and symbols…** opens a visual chooser with search and a library filter across the shape catalog, including libraries hidden from the ribbon. **Text**, **Table** and **Freehand pen** arm their tools directly. **Connections…** switches to the ribbon's Connections tab and focuses its search field. These entry points cover EDIT-003/005/015 and CORE-012/014/015 in the [feature catalog](../product/feature-catalog.md).

Escape from the chooser returns focus to Insert. Choosing a shape arms its tool and moves focus to the canvas for placement. Insert is available in the editing workspace. Its commands require an editable layer and a property editor state that permits switching tools.

Verify the menu in English and German with the keyboard. Open the chooser with Enter, search and filter for a shape from a library hidden in the ribbon, cancel with Escape, then reopen it and place the chosen shape from the canvas. At 390 × 650 and 200% interface scale, scroll the results and check that the filters and Close remain accessible. Exercise Text, Table and Freehand pen, and check that Connections opens with the search focused. Check command availability from the project library, on a page with all layers locked and while a property draft blocks tool changes. Use Format to preview and apply an automatic layout. See [Automatic layout for hierarchies and flowcharts](hierarchy-layout.md).

## Transformation follow-up

[Issue #57](https://github.com/Koxora-Development/koxora/issues/57) adds rotation and horizontal/vertical mirror authoring as a separate editing block after the Office layout. The [transform contract](element-transforms.md) documents single/multiple selection, pivot and text behavior, history, compatibility, anchors and required acceptance. Interactive exports remain deferred. Additional design presets, local templates and interface customization are [future planning](../planning/studio-design-customization.md).

## Manual acceptance

1. Use the combined Office review AppImage on CachyOS, and the matching browser package in Firefox. Import the supplied synthetic projects; work offline after initial browser provisioning.
2. At 1440×900, inspect the menu, toolbar, project tree and dock. Select an object, change Format/Text/Links tabs and compare light/dark, English/German. Hide both panels to recover drawing space.
3. Edit a property without applying. Try another object, another page, Local projects, Undo, Save and an incoming file request. The draft must remain intact. Apply, then undo/redo; repeat using Discard. Enter an invalid field and confirm validation reveals it without losing other fields.
4. Use menus with mouse, keyboard arrows, Home/End, Enter, Escape and Tab. Repeatedly click the same top-level menu to toggle it. Open nested commands and move the pointer away while keyboard focus stays inside.
5. Open Settings, change language/theme and inspect native storage/file-opening categories. Exercise migration/restore only with disposable data as in [combined acceptance](studio-integration-review.md). Register the stable AppImage path, then check Dolphin's Open With list.
6. Reduce the window and test 200% browser zoom, keyboard-only use, multi-selection formatting, text editing, link following, expanded canvas, export/import and offline restart.

Automated verification results and exact-head package identifiers belong in the PR and review handover. Screenshots establish presentation, not host-specific Dolphin/AppImage acceptance.

## Workbook, library and trash follow-up

The next Product Owner review requests Excel-like page switching, a coherent start/library view, a cleaner navigator, persistent workbench icons in expanded mode and permanent deletion from Trash. The bottom sheet bar now lists the active document's pages, scrolls long names, reveals the active sheet, supports arrow/Home/End navigation and adds pages through existing history commands. A compact document selector handles multi-document projects without changing page identities. The same four navigator/properties/objects/expand icons remain in an expanded workbench toolbar; leaving expanded mode restores focus to its trigger.

The start screen is a local project library with distinct blank-project and file-opening actions. The Issue #57 visual follow-up removes the reserved templates column so the library can use the available width consistently with Help and shortcuts open or closed. Templates are [planned as a dedicated overview](../planning/studio-design-customization.md), including future [network and IT starters](../planning/network-it-diagrams.md); no template browsing or authoring is implemented here. The navigator uses consistent project/document/page icons and the same hierarchy in its dock and expanded dialog.

Trash retains ordinary restoration and adds a per-project irreversible action with a named confirmation whose default is Cancel. Preparing the confirmation captures the exact trashed snapshot token and title; submitting cannot silently delete a later restored/edited/retrashed revision. Browser deletion uses one IndexedDB compare-and-delete transaction. Native deletion uses the same stable writer lock as writes/restores, rejects active/nontrashed/stale records and unexpected/symlinked leaves, removes only known project generations/pending files, and removes the matching current head last. An interrupted cleanup before the head commit point remains retryable. The empty UUID directory and writer-lock inode intentionally remain to prevent concurrent processes from splitting onto different locks; no project payload remains there after success.

Permanent deletion affects the current repository's project snapshots and recovery data. External `.koxora` exports and deliberately retained storage-migration backups are not removed. This is logical deletion, not a claim of physical secure erasure. No batch empty-trash operation or template authoring is introduced.

Additional manual acceptance: switch many sheets and documents offline; retain a pending property draft when attempting another sheet; toggle all four icons in expanded mode; compare the library/navigator in EN/DE and both themes. With disposable projects, move one to Trash, cancel permanent deletion, restore it, then trash and confirm deletion. Restart and verify it is absent while an unrelated project and external export remain. Concurrent restore/write or a changed confirmation snapshot must report a conflict and retain the changed data.

## Interface size, information rows and direct sheet naming

The next visual review requests an actual Trash icon, sheet renaming at the sheet bar, path-local storage actions, cleaner information disclosure and a user-defined GUI scale. The sheet bar now offers Rename through double-click, F2, its visible menu button and pointer/keyboard context menus. A short modal retains the existing workbook/history validation, immutable page identity, native-open pause and focus return. Cancel/Escape leaves the name unchanged.

Settings → General offers 100%, 125%, 150%, 175% and 200% interface scale. The existing compact size is the minimum/default. It is stored in the existing local preferences record; missing or unsupported values safely read as 100%. UI metrics scale independently from portable diagram geometry and the camera, without a CSS zoom/transform on the drawing surface. Logical viewport breakpoints keep large-scale settings and library rows reachable. Existing property drafts and settings category/focus remain mounted; language/theme and offline persistence continue to work.

The storage change/restore action sits with the effective path, with unchanged migration/restore guards and onboarding Keep behavior. Shared information rows use an information icon and a subtle plus/minus affordance instead of native triangle markers and heavy boxes; help text remains available. Trash has an explicit bin icon, document icons for entries and the same bin artwork for permanent deletion. File-manager MIME icon integration is documented in [native opening](native-opening.md).

Additional acceptance: rename a selected and inactive sheet via all entry points, cancel and undo, and verify stable IDs/links. Adjust scale with a property draft open: controls grow, the diagram stays at its previous zoom/pixel size, and the draft remains. Reload offline to retain the scale. At 200% in a narrow window, reach Close/Escape, library project names/actions and the scale control, then restore 100%. Verify path/change proximity and information rows in EN/DE and both themes. Refresh an existing AppImage integration and inspect `.koxora` icons in Dolphin; MIME/GIO unit evidence is not manual desktop-shell acceptance.

On narrow screens the quick toolbar scrolls horizontally and the save status stays reachable. Studio uses the window width to set the initial visibility of the **Navigation** sidebar. Set the intended width before loading a desktop test. On mobile, use the **Navigation** button to reveal the sidebar and its **Project navigator** tree.

On devices with a coarse primary pointer, zoom and grid controls have a minimum target of 44 by 44 CSS pixels even with Enhanced accessibility off. They wrap below the canvas. Check zoom, reset and grid spacing in both portrait and landscape, including a 320-pixel-wide window. The canvas retains its minimum height and the workspace can scroll vertically.

## Interface palettes

Settings → Appearance offers Classic, Lagoon, Amber, Forest, Rose, Slate and High contrast alongside one personal palette in both color schemes. **Appearance** still chooses System default, Light or Dark. Language, scale and Enhanced accessibility remain independent. Tab into the group and use the arrow keys to preview. **Apply palette** commits the selection. **Cancel preview**, closing Settings, Escape or leaving Appearance reverts it. **Reset to Classic** previews the default so a reset can also be cancelled.

The optional `palette` field in `koxora.preferences.v1` accepts the built-in names and a custom selection. Missing or invalid values resolve to Classic. Opening Studio or previewing a choice does not rewrite existing records. Other preference updates use the last applied palette. Failed writes leave the choice available for this session and show a localized warning. No colors, styles or resources are loaded from project files or remote services.

Choose **Custom** to name a palette, pick an accent and surface tint, and adjust brightness and contrast. Apply stores a local version 1 record with a palette name limited to 40 JavaScript string code units, two six-digit hexadecimal colors and integer sliders from 0 to 100. Switching to a preset retains the last applied personal palette. An invalid personal record falls back to Classic if selected. Generated colors account for the active light or dark scheme. Text and action colors must meet 4.5:1 contrast, including when both input colors are equal. Enhanced accessibility remains independent.

### Fine-tune an interface palette

Under **Settings → Appearance**, select a built-in palette, **Custom** or any installed design. Expand **Fine-tune colors**. Choose **Light** or **Dark** to edit that mode. The miniature shows the selected mode. Studio itself follows your existing appearance preference.

- Select a color swatch or enter six hexadecimal digits for the background, panels, text, secondary text, borders, highlights, buttons, workspace or grid. Studio shows the adjusted value when a requested color needs more contrast. Incomplete values cannot be applied.
- Choose **Editor** for the code background, text, keywords, symbols, comments and caret. These settings apply to JSON, Mermaid, DOT and Markdown. They leave the workspace and your diagram alone.
- Use the undo arrow beside a field to return to its original color. **Reset colors for this mode** resets the selected group and mode. Adjust **Corner radius** from 0 to 12 unscaled pixels for both modes.
- Choose **Apply palette** to save changes on this device. Editing an installed design leaves your personal palette intact. Changing your local settings never changes the publisher’s file. Reapplying the same file keeps local edits. To revert an installed or built-in palette, choose **Restore original palette** and apply. Studio uses the saved design as the original for downloads from older versions.
- A version 1 palette can also include optional `light`, `dark` and `radius` fields. Existing six-field palettes retain their original colors. See [theme submissions](https://github.com/Koxora-Development/koxora-marketplace/tree/main/items/themes) for the format and the GitHub review process.

Single-choice dropdowns keep the HTML select for labels, forms and values. Studio opens a shared, palette-aware listbox for mouse, touch and keyboard input, including in dialogs. Forced colors and multi-select lists retain the system controls. Engines without popovers place the list inside the current dialog or workspace. Test the closed field and opened list with the keyboard on each packaged desktop.

The palette sets semantic interface tokens on the body, including for dialogs. Drawing colors resolve at the document root before palette overrides. This preserves the renderer and export defaults for a given light or dark scheme. Selecting a palette makes no project edits. Browser coverage compares canvas colors and SVG bytes from the same project before and after the change.

For desktop review, try both system schemes, all five scale options, keyboard selection and a narrow window in English and German. Check selected, disabled and focused controls in high contrast and with OS forced colors. Restart offline after Apply and after cancelling a reset. Confirm that file opening, project storage and update settings remain reachable. See the [design sequence](../planning/studio-design-customization.md) for the next acceptance boundary.

## Optional accessibility and library reflow

Settings → General → Enhanced accessibility is an opt-in preference, disabled by default. It adds at least 44 CSS pixel button/select/disclosure targets, clearer keyboard focus, stronger muted-text/border contrast and reduced interface animation. It persists locally and remains independent of interface scale, language and theme. Missing or invalid stored values read as disabled. Diagram content, geometry and camera are unchanged. This is a set of accommodations, not a claim of complete accessibility or certification; screen-reader, physical input and native desktop acceptance remain necessary.

The project library fills the workspace at a stable width whether Help and shortcuts is open or closed. Its navigator occupies a column; at small logical widths it occupies a separately scrollable row above the library. Hiding it gives that space back to the library. The library scrolls vertically, and any residual overflow remains scrollable. Project rows reflow according to available workspace width, including increased interface scale.

Acceptance: at 1905×1000 and 200% scale, keep the navigator visible and rename/open each project without occlusion. Repeat after offline restart, at 800×600 and 390×600, with the navigator shown/hidden, in EN/DE and both themes. Expanding help must preserve the library's left edge and width. Enable accessibility, use keyboard focus and check controls in the library, settings, properties, palette and sheet bar; repeat at 200%, then disable/reload. Export before and after to verify unchanged diagram content. In AppImage settings verify that registration text covers application menu/search and Open With without promising a changed default app.
