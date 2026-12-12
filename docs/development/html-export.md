# Standalone HTML export

Open **File → Export HTML…** and choose the active page, its document, or the whole project. **Save as HTML** creates one file that can open offline in a regular browser. Desktop uses the native save dialog and the browser downloads the file. The export can include up to 32 pages and use up to 24 MiB.

The file includes rendered drawings and charts. Multi-page exports contain a table of contents and retain blank pages in document order. The drawings fit the browser width. Follow a link on the drawing with the pointer or keyboard. An internal link works when its destination page and any target element are included and visible. Whole-project export can include links between documents. External HTTP, HTTPS and email links use the same URL validation as Studio and open after user activation.

The HTML contains rendered artwork and link destinations. Editable project data, hidden elements, cross-project links and other interactions such as animations and filters stay in Studio. Rich-text placement and unsupported elements or artwork have the same limits as page image export. Continue using `.koxora` for editable projects. [Page image export](page-image-export.md)

This continues [Issue #24](https://github.com/Koxora-Development/koxora/issues/24) and advances IO-005, IO-014, IO-016 and IO-017.

## Security boundaries

- Studio builds markup from fixed elements and inserts project labels as text. Drawings use the existing allowlisted SVG exporter and are embedded as images.
- The exported page includes a restrictive content security policy that disables script execution and network resource loading. Links can navigate on user activation. External links request no referrer and have no access to the page that opened them.
- Studio omits unsupported actions and local project links. The native writer checks the file format and size before using the existing user-selected, atomic save flow.

## Acceptance scenarios

- Export a diagram with a chart, Unicode text and literal markup characters. Open the saved file offline and check the visible drawings and links.
- Export a document with multiple pages and an empty page. Navigate from the contents and follow an internal diagram link with the mouse and keyboard.
- Export a project with a link to a specific element in another document. Follow the link in the exported file, then export only the source page and check that the unavailable target does not produce a link.
- Cancel the native picker and verify that the dialog still offers the chosen page scope. Retry and confirm the `.html` file opens in a browser.
