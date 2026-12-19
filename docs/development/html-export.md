# Standalone HTML export

Open **File → Export HTML…** and choose the active page, its document, or the whole project. **Save as HTML** creates one file that can open offline in a regular browser. Desktop uses the native save dialog and the browser downloads the file. The export can include up to 32 pages and use up to 24 MiB.

The file includes rendered drawings and charts as inline SVG. Use **Fit**, **100%** or **200%** on each drawing, and scroll the drawing area when zoomed. Text can be selected in the browser. Multi-page exports contain a table of contents and retain blank pages in document order. Follow a link on a shape or connection with the pointer or keyboard. An internal link works when its destination page and any target element are included and visible. Whole-project export can include links between documents. External HTTP, HTTPS and email links use the same URL validation as Studio and open after user activation.

To share plotted values, enable **Include tables of plotted values for visible charts**. The option starts off for each export. Recipients can expand a chart’s table below the page using the keyboard or pointer, with scripts disabled. Review values and field names before sharing. Only the plotted projection of visible charts is included, within the same file size limit.

The HTML contains rendered artwork and link destinations. Editable project data, hidden elements, cross-project links and other interactions such as animations and filters stay in Studio. Rich-text placement and unsupported elements or artwork have the same limits as page image export. Continue using `.koxora` for editable projects. [Page image export](page-image-export.md)

This continues [Issue #24](https://github.com/Koxora-Development/koxora/issues/24) and advances IO-005, IO-014, IO-016 and IO-017.

## Security boundaries

- Studio builds markup from fixed elements and inserts project labels as text. The existing allowlisted SVG renderer supplies the inline drawings. Each drawing uses its own clip identifiers so definitions on separate sheets stay independent.
- The exported page includes a restrictive content security policy that disables script execution and network resource loading. Links can navigate on user activation. External links request no referrer and have no access to the page that opened them.
- Studio omits unsupported actions and local project links. The native writer checks the file format and size before using the existing user-selected, atomic save flow.

## Acceptance scenarios

- Export a diagram with a chart, Unicode text and literal markup characters. Open the saved file offline and check the visible drawings and links.
- With the saved file open, switch from **Fit** to **200%**, scroll within the drawing and follow a link. Switch back to **Fit** and check the whole drawing width.
- Export a document with multiple pages and an empty page. Navigate from the contents and follow an internal diagram link with the mouse and keyboard.
- Export a project with a link to a specific element in another document. Follow the link in the exported file, then export only the source page and check that the unavailable target does not produce a link.
- Cancel the native picker and verify that the dialog still offers the chosen page scope. Retry and confirm the `.html` file opens in a browser.
