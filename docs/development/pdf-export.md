# Print pages and export PDFs

Open a page and choose **File → Print…** (Ctrl+P or Cmd+P). The dialog always opens with the preview visible. Use **Show preview** to toggle it or the page arrows to inspect each sheet when printing or saving a document.

Choose the active page, all pages of its document, or **Selected pages**. Check any combination of sheets in the picker. The preview, PDF and system print use the checked pages in document order, including empty sheets.

Paper choices include ISO A0–A6, ISO B4 and B5, US Letter, US Legal and US Tabloid. Choose portrait or landscape and margins from 0 to 40 mm. **Fit to page** centers the drawing inside the margins. **Actual size (100%)** uses one CSS pixel per drawing unit at 96 dpi and clips artwork beyond the printable area. The preview indicates when this happens. **Show coordinate grid** adds labeled drawing coordinates with positive Y pointing down, as in Studio.

**Layout preset** applies paper, orientation, margins, scale and grid together. **Standard** uses A4 portrait and **Large diagram** uses A3 landscape, both fitted to the sheet. **Coordinate grid** uses A4 landscape at 100% with the grid enabled. Save custom settings with **Save as my preset**, then choose **My preset** in a later dialog. The preset is stored on the current device in the same Studio app or browser profile. Applying it leaves the page selection and preview setting as they are.

The same layout drives the preview, PDF and print. **Print…** opens the browser or desktop system print dialog with the selected paper size. Paper, scaling and header/footer selections in the system dialog can affect the final print. Select **Save as PDF** in the Studio dialog to save directly with the selected page dimensions.

One job can include up to 32 pages and produce a PDF up to 64 MiB.

The browser downloads the PDF. Desktop Studio opens a native save dialog in the [last-used folder](native-opening.md#desktop-file-dialog-folders). It asks before replacing an existing PDF. Canceling keeps the selected options ready for another attempt.

## What the PDF contains

Studio uses the same visible diagram and chart artwork as [page image export](page-image-export.md). It keeps compatible artwork as vectors and uses standard PDF fonts for compatible text. Pages with characters or decorations that need browser text rendering, such as underlines, use a page image to preserve the labels. Raster pages use up to 216 dpi within the browser canvas limits.

Links on visible nodes can open HTTP and HTTPS URLs or jump to another included sheet. Use **File → Save as…** to share an editable project with source data, media and interactive behavior.

## Acceptance scenarios

- Export a diagram that extends beyond the viewport. Include a rotated figure, connection labels, a structured table and a chart. Inspect the PDF at high zoom for vector lines, readable labels and the expected page dimensions.
- Export a document with several sheets, including an empty middle sheet and a label with characters beyond the standard PDF fonts. Check the original page order, the label and the page count. Try A4 portrait and US Letter landscape.
- Compare A2 landscape and A6 portrait in the preview, PDF and system print. Try 100% scale with 10 mm margins and the coordinate grid enabled. Check the grid and clipping, then select Fit to page to include the full diagram.
- Open Print with Ctrl+P or Cmd+P and move through document previews. Cancel the system dialog and export a PDF using the same options. Check preview controls, error messages and the action buttons in a narrow window at 200% interface scale.
- Choose nonconsecutive pages, including an empty sheet. Select them in a different order and compare the preview, PDF and print order. Deselect every page and check that both output actions require a page.
- Apply **Large diagram**, adjust the margins and save the settings as your preset. Reopen Print, select **My preset** and check the paper, orientation and margins. Change the page selection, then switch presets and check that the selection is preserved.
- Follow a supported web link and a link to another included sheet. Export just the source page and verify its web link still works.
- Cancel the native picker and retry with the previous options. Decline an overwrite and verify the existing PDF stays intact. Repeat browser export with the application offline.
