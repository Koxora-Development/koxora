# Export a PDF

Open a page and choose **File → Export PDF…**. Export the active page or all pages of its document in workbook order. Choose A4 or US Letter and portrait or landscape. Studio fits and centers each visible diagram on white paper with 12 mm margins. Document exports keep blank sheets in their original positions. An export can include up to 32 pages and produce a file up to 64 MiB.

The browser downloads the PDF. Desktop Studio opens a native save dialog in the [last-used folder](native-opening.md#desktop-file-dialog-folders). It asks before replacing an existing PDF. Canceling keeps the selected options ready for another attempt.

## What the PDF contains

Studio uses the same visible diagram and chart artwork as [page image export](page-image-export.md). It keeps compatible artwork as vectors and uses standard PDF fonts for compatible text. Pages with characters or decorations that need browser text rendering, such as underlines, use a 216 dpi image to preserve the appearance of the labels.

Links on visible nodes can open HTTP and HTTPS URLs or jump to another included sheet. Use **File → Save as…** to share an editable project with source data, media and interactive behavior.

## Acceptance scenarios

- Export a diagram that extends beyond the viewport. Include a rotated figure, connection labels, a structured table and a chart. Inspect the PDF at high zoom for vector lines, readable labels and the expected page dimensions.
- Export a document with several sheets, including an empty middle sheet and a label with characters beyond the standard PDF fonts. Check the original page order, the label and the page count. Try A4 portrait and US Letter landscape.
- Follow a supported web link and a link to another included sheet. Export just the source page and verify its web link still works.
- Cancel the native picker and retry with the previous options. Decline an overwrite and verify the existing PDF stays intact. Repeat browser export with the application offline.
