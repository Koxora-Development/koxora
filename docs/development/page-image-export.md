# Export a page image

Use **File → Export → Export page image…** from an open Studio page. Choose **SVG** for a vector image, **PNG** for a lossless bitmap, or **JPEG** for a compressed bitmap. SVG and PNG offer a transparent or page background. JPEG uses a white or page background and fills any remaining transparency with white. PNG and JPEG offer 1×, 2× or 3× resolution. The dialog shows the output dimensions before saving.

The image is fitted to the visible elements on the active page with a 24-unit margin. It includes locked layers and elements beyond the viewport. Hidden layers and connections to their elements stay out of the image. The editor grid, selection handles and other controls stay on the canvas.

In the browser the image downloads locally. Desktop Studio opens Save As in the [last-used folder](native-opening.md#desktop-file-dialog-folders) and checks the normalized filename before replacing an existing file. Routine save and export success banners are omitted. Studio still shows the project save status and reports export errors and cancellations. Use the ordinary `.koxora` export to share an editable project with its source data and interactions.

## Fidelity and limits

Page images cover SVG (IO-003), PNG and JPEG (IO-002), local export (IO-014) and fidelity feedback (IO-016). The app draws supported geometry from the same scene as the canvas. The export carries standalone SVG shapes, connectors, charts and text instead of browser-only text containers. Text uses available system fonts, and wrapping or spacing can vary in another viewer. Studio reports when rich text is adapted, unfamiliar elements use the canvas fallback preview, or source content may be absent from the image.

SVG contains local paint values, vector geometry and text. Local clip paths bound text and chart regions. The file includes only the static image. Diagram links, media and presentation effects remain in the editable project. PNG and JPEG rasterize the same static scene locally. JPEG saves a `.jpg` file with lossy compression, which can soften fine detail and introduce slight color differences. The white background uses light-theme defaults for automatic colors and preserves authored colors.

Standalone SVG stores clipping paths in the document's definitions and positions each text line with explicit coordinates. This keeps the image readable in viewers such as Qt 5 that draw inline clipping geometry and ignore positions on text spans.

SVG dimensions are limited to 65,536 units each. PNG and JPEG allow up to 8,192 pixels on either axis and 16,777,216 pixels in total. Geometry, text and file size also have processing limits. If a raster image exceeds the limit, choose a lower resolution or export SVG.

## Acceptance scenarios

- Create a page with rotated shapes, a labeled connector, mixed-format text and a chart. Move part of the diagram beyond the viewport. Export SVG, open it as an image, and check paint order, text, graph geometry and the lack of editor overlays.
- Add a hidden layer with a distinctive label and lock a visible layer. Verify that the image includes the locked content and excludes the hidden content.
- Export PNG with transparent and page backgrounds. Check the corner pixels, repeat at 2×, and compare the dimensions with the dialog.
- Export JPEG with white and page backgrounds at 1× and 3×. Open both `.jpg` files, check the opaque corners and compare the dimensions with the dialog. Switch back to PNG and verify that the previous transparency choice is restored.
- Check empty and oversized pages, then cancel and retry. On desktop, cancel Save As and decline a replacement. Check that existing files stay intact and normal `.koxora` export still opens.
