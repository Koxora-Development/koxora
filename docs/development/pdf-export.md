# Print pages and export PDFs

Open a page and choose **File → Print…** (Ctrl+P or Cmd+P) or **File → Export PDF…**. Both commands open the same settings. The Print command opens with a preview. The PDF command opens with the preview collapsed. Use **Show preview** to switch, and use the page arrows to inspect each sheet when exporting a document.

Choose the active page or all pages of its document in workbook order. Paper choices include ISO A0–A6, ISO B4 and B5, US Letter, US Legal and US Tabloid. Choose portrait or landscape and margins from 0 to 40 mm. **Fit to page** centers the drawing inside the margins. **Actual size (100%)** uses one CSS pixel per drawing unit at 96 dpi and clips artwork beyond the printable area. The preview indicates when this happens. **Show coordinate grid** adds labeled drawing coordinates with positive Y pointing down, as in Studio.

The same layout drives the preview, PDF and print. **Print…** opens the browser or desktop system print dialog with the selected paper size. Paper, scaling and header/footer selections in the system dialog can affect the final print. Use **Export PDF** from the Studio dialog to save with the selected page dimensions directly.

Document output keeps blank sheets in their original positions. An export can include up to 32 pages and produce a PDF up to 64 MiB.

The browser downloads the PDF. Desktop Studio opens a native save dialog in the [last-used folder](native-opening.md#desktop-file-dialog-folders). It asks before replacing an existing PDF. Canceling keeps the selected options ready for another attempt.

## What the PDF contains

Studio uses the same visible diagram and chart artwork as [page image export](page-image-export.md). It keeps compatible artwork as vectors and uses standard PDF fonts for compatible text. Pages with characters or decorations that need browser text rendering, such as underlines, use a page image to preserve the labels. Raster pages use up to 216 dpi within the browser canvas limits.

Links on visible nodes can open HTTP and HTTPS URLs or jump to another included sheet. Use **File → Save as…** to share an editable project with source data, media and interactive behavior.

## Acceptance scenarios

- Export a diagram that extends beyond the viewport. Include a rotated figure, connection labels, a structured table and a chart. Inspect the PDF at high zoom for vector lines, readable labels and the expected page dimensions.
- Export a document with several sheets, including an empty middle sheet and a label with characters beyond the standard PDF fonts. Check the original page order, the label and the page count. Try A4 portrait and US Letter landscape.
- Compare A2 landscape and A6 portrait in the preview, PDF and system print. Try 100% scale with 10 mm margins and the coordinate grid enabled. Check the grid and clipping, then select Fit to page to include the full diagram.
- Open Print with Ctrl+P or Cmd+P and move through document previews. Cancel the system dialog and export a PDF using the same options. Check preview controls, error messages and the action buttons in a narrow window at 200% interface scale.
- Follow a supported web link and a link to another included sheet. Export just the source page and verify its web link still works.
- Cancel the native picker and retry with the previous options. Decline an overwrite and verify the existing PDF stays intact. Repeat browser export with the application offline.
