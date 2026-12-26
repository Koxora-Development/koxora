# Standalone HTML export

Open **File → Export → HTML…** and choose the active page, its document, or the whole project. **Save as HTML** creates one file that can open offline in a regular browser. Desktop uses the native save dialog and the browser downloads the file. The export can include up to 32 pages and use up to 24 MiB.

## Choose the content

Expand **Review content and choose layers**. Check the document, page number and title, the shape, connection and chart counts, and the external addresses. Clear a layer to exclude its objects, child layers, attached connections and links to those objects. Hidden layers and fully transparent elements are always omitted. A document or project keeps its page titles and blank sheets. Disable **Include external links** to remove external destinations. Inspect visible text, artwork and addresses yourself before sharing. A visible label can contain private information.

**Let readers switch layers and see their names** adds controls for up to 128 included layers per page. This setting starts off. A layer switch also controls dependent connections, their index rows, chart tables, child layers and links to hidden targets. Use **Reset view** to restore the initial switches and diagram zoom. Filtering a saved file is a display choice. A recipient can read all embedded content in the file.

## Present and inspect

Select **Presentation mode** to show one page at a time. Use Tab and Enter on **Next page**, **Previous page**, diagram links or the contents. Space toggles a focused checkbox. Choose **Exit presentation** to show all pages again. **Reset view** also exits the presentation. The viewer stays inside the browser window. It does not enter system fullscreen.

Choose **HTML page style** and select **Light** or **Dark**. The two samples preview the chosen palette. Classic and Light are the defaults for every new export. A saved custom palette and an installed Marketplace palette also appear in the list. The chosen colours apply to the page, links, contents and tables. Drawings retain the white canvas and their own colours. Exporting leaves Studio preferences and the project unchanged. Recipients need no palette files. The HTML stores only colour values and the light or dark setting.

The file includes rendered drawings and charts as inline SVG. Use **Fit**, **100%** or **200%** on each drawing, and scroll the drawing area when zoomed. Text can be selected in the browser. Multi-page exports contain a table of contents and retain blank pages in document order. Follow a link on a shape or connection with the pointer or keyboard. An internal link works when its destination page and any target element are included and visible. Whole-project export can include links between documents. External HTTP, HTTPS and email links use the same URL validation as Studio and open after user activation.

To share plotted values, enable **Include tables of plotted values for visible charts**. The option starts off for each export. Recipients can expand a chart’s table below the page using the keyboard or pointer, with scripts disabled. Choose individual rows under **Show rows in the table**. Clearing every row displays an empty result. Filtering a table preserves the original plotted chart and its scale. Review values and field names before sharing. Only the plotted projection of visible charts is included, within the same file size limit.

To help readers follow a network or database diagram, select **Include a linked list of connections between visible shapes**. Open the list below a drawing and follow a link to the source, connection or target. Each connection gets a separate row, including parallel connections and return paths on the same ports. If the drawing mixes labelled and unlabelled connections, **Only labelled connections** narrows the list. The list and filter work offline without scripts.

This option starts off independently of chart tables. A connection needs two visible attached ends. Hidden layers, free ends and standalone line drawings are omitted. Tables use calculated values in place of formulas in accessible titles and link labels. Review all visible text before sharing.

The HTML contains rendered artwork and link destinations. Editable project data, hidden elements, cross-project links and other interactions such as animations and source dataset filters stay in Studio. Rich-text placement and unsupported elements or artwork have the same limits as page image export. Continue using `.koxora` for editable projects. [Page image export](page-image-export.md)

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
- Connect two visible shapes in both directions. Export with the list enabled, check all three links per row with the keyboard and filter the list. Verify that hidden content and table formulas are absent from the source. Export again with the default settings and confirm the list is absent.
- Export the same page in light and dark palettes, including a named personal design. Compare SVG content and confirm the personal palette name and settings are absent. Check the focus outline on links against the white drawing.
- Cancel the native picker and verify that the dialog still offers the chosen page scope, palette and mode. Retry and confirm the `.html` file opens in a browser.

## Development checks for #150

Use the multi-page fixture in `tests/browser/html-export.spec.ts` with scripting disabled. Check page links, element links, zero opacity, omitted destinations, nested layers, literal markup and the connection index. In the values fixture in `tests/browser/data-charts.spec.ts`, check the grouped pie rows, empty selection and reset. The tests use the downloaded file. Managed browsers that block file navigation can serve its bytes through a Playwright route that rejects any other request. The viewer needs a modern browser with CSS `:has()` support. It contains no executable script or remote dependencies.
