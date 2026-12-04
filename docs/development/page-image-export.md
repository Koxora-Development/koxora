# Export a page image

Use **File → Export page image…** from an open Studio page. Choose **SVG** for a vector image or **PNG** for a bitmap. Select a transparent background or the current page background. PNG uses the chosen 1×, 2× or 3× resolution. The dialog shows the output dimensions before saving.

The image is fitted to the visible elements on the active page with a 24-unit margin. It includes locked layers and elements beyond the viewport. Hidden layers and connections to their elements stay out of the image. The editor grid, selection handles and other controls stay on the canvas.

In the browser the image downloads locally. Desktop Studio opens Save As in the [last-used folder](native-opening.md#desktop-file-dialog-folders) and checks the normalized filename before replacing an existing file. Routine save and export success banners are omitted. Studio still shows the project save status and reports export errors and cancellations. Use the ordinary `.koxora` export to share an editable project with its source data and interactions.

## Fidelity and limits

The first slice covers SVG (IO-003), the PNG portion of IO-002, local export (IO-014) and fidelity feedback (IO-016). The app draws supported geometry from the same scene as the canvas. The export carries standalone SVG shapes, connectors, charts and text instead of browser-only text containers. Text uses available system fonts, and wrapping or spacing can vary in another viewer. Studio reports when rich text is adapted, unfamiliar elements use the canvas fallback preview, or source content may be absent from the image.

SVG contains local paint values, vector geometry and text. Local clip paths bound text and chart regions. The file includes only the static image. Diagram links, media and presentation effects remain in the editable project. PNG rasterizes the same static scene locally.

Standalone SVG stores clipping paths in the document's definitions and positions each text line with explicit coordinates. This keeps the image readable in viewers such as Qt 5 that draw inline clipping geometry and ignore positions on text spans.

SVG dimensions are limited to 65,536 units each. PNG allows up to 8,192 pixels on either axis and 16,777,216 pixels in total. Geometry, text and file size also have processing limits. If a PNG exceeds the limit, choose a lower resolution or export SVG.

## Acceptance scenarios

- Create a page with rotated shapes, a labeled connector, mixed-format text and a chart. Move part of the diagram beyond the viewport. Export SVG, open it as an image, and check paint order, text, graph geometry and the lack of editor overlays.
- Add a hidden layer with a distinctive label and lock a visible layer. Verify that the image includes the locked content and excludes the hidden content.
- Export PNG with transparent and page backgrounds. Check the corner pixels, repeat at 2×, and compare the dimensions with the dialog.
- Check empty and oversized pages, then cancel and retry. On desktop, cancel Save As and decline a replacement. Check that existing files stay intact and normal `.koxora` export still opens.
