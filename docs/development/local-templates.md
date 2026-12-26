# User-saved local templates

The Product Owner accepted this Phase 2 slice and it was merged in [PR #64](https://github.com/Koxora-Development/koxora/pull/64) on 2026-11-23 (`ba11a90`). It implements local save and apply for [EDIT-012](../product/feature-catalog.md) and extends the [built-in starter catalog](templates.md).

## Workflow

1. Open a project and choose **File → Save as template**. Studio proposes the current project title as the template name. Saving captures the current project, including edits already applied in the editor.
2. Open **Marketplace**, select **Installed → Project templates**, and search by name. Use a template to create a separate editable project. The usual protection for unsaved changes still applies when switching projects.
3. To remove a local template, choose Delete and confirm. The original project and projects already created from the template remain available.

The web and desktop editors share the same workflow in all thirteen bundled languages. The template library works offline after Studio is available offline.

## Storage and project identity

Each template is a complete snapshot of the workbook, including documents, pages, elements, assets, and preserved extension data. Later changes to the source project do not update saved snapshots.

Applying a template creates a new project ID and timestamps. Document, page, layer, and element IDs are scoped to the project and are preserved along with their references. Recognized version 2 self-project links on nodes and connections follow the new project ID, including those in embedded template documents. Links to other projects retain their destinations. Opaque data and ambiguous combinations of legacy actions and link extensions are preserved unchanged.

Templates live in IndexedDB for the current browser or desktop app profile independently of the configured desktop project folder. Moving a project folder or exporting a `.koxora` project does not move the template library. Browser and desktop profiles each have their own library. Template files let you transfer individual snapshots manually. There is no automatic synchronization.

## Transfer a template in v0.4.1

1. Choose **Marketplace → Installed → Project templates** and **Export template** on the saved copy. Review the disclosure before continuing. A template includes the entire workbook, including hidden pages or layers, embedded files, datasets and link targets. Remove sensitive content in a separate project before sharing it.
2. Transfer the resulting `.template.koxora` file to another device. It is an ordinary portable project. You can also use an existing `.koxora` file as a starter.
3. Choose **Marketplace → Import from file**, review the name and document and page counts, and select **Save template**. Studio validates the archive with the same limits and resource checks as a project. It writes a new record under a fresh identity, including when a name already exists. The open project and file are untouched. Cancel to leave the library unchanged.

Opening a template file through the normal project opener opens a project. Use the Marketplace file picker to add the file to the template library. The export contains one snapshot. It does not contain your library, account data or undo history.

## Marketplace

Open **Marketplace** in the sidebar or choose **File → Marketplace**. To return to the project library, choose **Local projects** in the sidebar. If the sidebar is hidden, open **Navigation** on the quick access toolbar. On narrow screens you can scroll the toolbar horizontally.

Choose **Discover** to browse downloads or **Installed** to manage local content. Both views support search and the All, Favorites, Project templates, Languages and Appearances filters. Switching views keeps the category and clears the search. Installed versions no longer appear in Discover. Use **Refresh catalog** for the latest offers. Existing local templates appear under **Installed → Project templates**. Use the trash icon in the footer of any installed card and confirm removal. Removing the active language switches Studio to the system language. Removing a template leaves projects created from it intact. A connection failure names the site and offers **Retry**. Local snapshots and file import stay available.

Use the star to mark a project, language or palette. **Favorites** filters the current view. Each star stores an identifier and display name locally. For offline matching, Studio also saves the language file's checksum or the palette's original colors and name. Other Studio tabs in this profile see changes. Installed favorites remain usable offline. For unavailable favorites without a local copy, Discover shows the saved title and lets you remove the star. Studio needs a matching live catalog entry to show a publisher badge. A star does not install a file.

- Select a project template and confirm the workbook name and size of the document tree. Choose **Installed → Project templates** to start a new project from your copy. Adding a template leaves an unsaved project open.
- Choose **Install** on a regional language pack. After confirmation Studio adds the pack to your profile and selects it. Studio checks the installed dictionary against the published file before offering to activate it. A different local pack with the same language tag stays in place. Open **Marketplace → Installed → Languages** to import, activate or remove local packs. Removing the active pack restores the system default. You can still switch languages in **Settings → General → Language**. Protected text, including Marketplace confirmations, uses the trusted English fallback for custom languages.
- Choose **Apply palette** to use an appearance. Confirm to save it alongside other installed themes in **Settings → Appearance**. Use **Marketplace → Installed → Appearances** to activate or remove individual themes offline. Removing the active one switches to Classic. Personal palettes remain separate. Document colors and diagram exports stay the same. You can explicitly choose the palette for the HTML viewer when exporting.
- For a file obtained from the website, choose **Import from file** on the Marketplace tab. This works offline and in the Flatpak, which has no network permission. Select a workbook, a language pack or an appearance file, then review and confirm the change. Installed content continues to work after restarting offline.

Studio identifies a downloaded template by publisher, item, language and verified file hash. **Get update** saves a changed version alongside the previous one. Removing the saved version lets you download it again. Concurrent confirmations in two tabs share one insert-only key. Opening a template still creates an independent project. Local saves and file imports stay separate, even when titles match.

Older libraries lack download information. On a confirmed download, Studio checks possible matches by recreating the original copy with its local ID and timestamp. Only an exact match of the entire project archive counts as saved. Studio retains all existing copies and keeps this association in the local library, outside the exported project.

Each card names its publisher. Expand the byline to see what the badge means, the filename and exact byte count. **Official** is reserved for Koxora content. **Verified** describes an independent publisher whose identity Koxora has checked. Community listings have no badge. Studio resolves the publisher through the website catalog. A local file cannot award itself a badge. These labels describe provenance and do not guarantee the security of a file.

### Review a content update in the 0.5 preview

Open **Installed** and choose **Refresh catalog**. A newer revision with changed content appears on the matching card. Check the author, release note, minimum Studio version, license and credit. The GitHub button opens the repository at the advertised commit on request. Expand a current offer’s byline for the same information. Choose **Get update** to download and validate it, then confirm or cancel. Changes to release notes alone do not trigger downloads. The source link also provides access to earlier changes in Git history.

- **Project templates** retain the earlier copy. Use the version you want, or remove individual copies. Existing workbooks stay independent.
- **Appearances** save the new version alongside the original. Each keeps its own edits. Your active palette stays selected until you choose **Activate** on another card.
- **Languages** retain one previous dictionary locally. **Restore previous version** works offline and exchanges the two versions after confirmation. A subsequent update replaces the older backup. The active language stays selected. Removing the pack clears its recovery copy. The 0.4-compatible dictionary collection keeps its limit of eight packs and 1 MiB. The backup needs additional local space. If another tab changed the collection, reopen Studio after saving your work.

Studio matches an update using the category, publisher, stable identifier, locale where relevant and the stored verified download. Earlier template versions with a known source and no revision display a dash until a numbered version is saved. The previous Studio release did not retain the publisher of installed designs or language packs. A matching name or language tag cannot establish that origin. Keep a local import or an older pack in place until you have a separate copy. Explicitly remove a conflicting language to install a reviewed replacement. File imports and manual saves stay separate.

Opening or refreshing Marketplace requests `https://koxora.app/marketplace/studio-0.5.json` and nearby project previews. A selected item is fetched on demand. Requests omit credentials and referrers, reject redirects and send no project data or inventory. Only plain filenames on that host are accepted. The schema 2 limit is 512 KiB, 384 localized offers and 80 publishers. The accepted compatibility values are 0.4.0, 0.4.1 and 0.5.0. Only an explicit HTTP 404 or 410 triggers the legacy `studio-0.4.json` request, limited to 192 offers and 96 KiB. Both requests have a six-second deadline each. The server must expose missing-feed responses to the browser with CORS. Other failures leave installed content available. File requests have a 15 second deadline and decoded byte limits of 256 KiB for PNGs, 4 MiB for project templates, 192 KiB for language packs and 2 KiB for palettes.

Studio checks the size and SHA-256 from the HTTPS feed to detect inconsistent delivery. These values are supplied by the same server and do not authenticate a publisher independently. The normal project importer and language parser validate content. Studio does not load executable extensions. If the catalog is unavailable, retry or import files locally. No catalog is packaged with Studio.

Each theme keeps a six-field preview and matching file for Studio 0.4.0. Studio 0.4.1 prefers the optional `enhanced` file. Its version, name, accent, surface, brightness and contrast must match the original preview. It can also specify colors for light and dark mode and a corner radius from 0 to 12 pixels. Studio checks the selected file against its preview before asking for confirmation. You can import either file directly. Color overrides accept only `#RRGGBB` values for surface, panel, ink, muted text, line, accent, primary button, canvas, grid and six independent editor roles (`editorBackground`, `editorText`, `editorKeyword`, `editorSymbol`, `editorComment` and `editorCaret`). Studio adjusts low-contrast colors for display while preserving the original values.

Browsing and downloading need no account. Studio has no upload or sign-in flow. Submit a project template, language pack or theme only by pull request to [Koxora-Development/koxora-marketplace](https://github.com/Koxora-Development/koxora-marketplace). The repository explains the file and review requirements.

## Acceptance scenarios

- Save a template from a project with multiple pages, formatting and links. Include an edit applied after the last project save. Reopen the template overview after restarting and find the snapshot by name.
- Create two projects from the same snapshot. Check project identities, page and element references, assets, and explicit self-project and cross-project navigation. Edit one generated project and verify the original and next generated instance still match their respective saved versions.
- Cancel switching projects with unsaved work, then apply the template when ready. Cancel template deletion once, confirm it on the next attempt, and verify generated projects still open.
- Repeat the primary workflow offline in each supported interface language. Check keyboard access in the template overview and the save and deletion dialogs.
- Export a saved snapshot, cancel an import and then import it twice. Confirm both copies have independent identities and still work offline. Test corrupt and oversized files, an unavailable Marketplace download and a modified response. Check that project autosave remains available.
- Cancel a language installation and an appearance change. Confirm both, restart offline and check the new language and palette. Confirm a personal palette is still available. Repeat file import with the network disabled in Flatpak.
