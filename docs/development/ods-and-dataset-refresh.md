# ODS import and dataset refresh

This Phase 3 slice adds ODS worksheet import (DATA-003) and advances live data binding and offline snapshots (DATA-009 and DATA-016). Both workflows run locally in browser and desktop Studio.

## Import a worksheet

1. Open **File → Project data… → Import data…** and choose an `.ods` workbook.
2. Choose a visible worksheet. Review its first-row header setting, column types and preview.
3. Choose **Import dataset**. Use **Insert → Chart…** to chart compatible columns.

Studio imports cell values as text, numbers, booleans and calendar dates. Date-times and durations use text. Formula cells import their saved results or stay empty when a result is missing. Source formatting, merged ranges, external links and embedded objects stay in the workbook. See [XLSX import](xlsx-import.md) and [CSV and TSV import](delimited-data-import.md) for the other supported formats.

The XLSX and ODS limits are 2 MiB per file, 16 MiB of expanded ZIP data, 5,000 rows, 128 columns, 100,000 cells and 16,384 16-bit code units per cell. Studio preserves blank cells inside the used area and skips empty formatting beyond it. The full dataset and project archive limits apply before an import is committed.

## Replace rows in a saved dataset

1. Open **File → Project data… → Saved datasets** and select a dataset imported from CSV, TSV, XLSX or ODS.
2. Choose **Refresh dataset from file…** and pick an updated file in any of those formats. Choose a worksheet if the file is a workbook.
3. Review the preview. With headers, the file must have the same unique column names in the same order. For a file without headers, check the column order in the preview because Studio matches by position. Values must fit the saved types and each column's allowance for missing values.
4. Choose **Replace dataset rows** to confirm. The action replaces every row, including manual cell edits. Undo or Redo reverts or restores the whole update.

The updated dataset retains its identity, title and fields. Charts and other bindings continue using the existing IDs. The project stores current values and import settings, including the selected worksheet when applicable. Save or export the project to reopen these values without either source file.

## Acceptance scenarios

- Open a LibreOffice ODS workbook with multiple sheets, including an empty sheet. Check typed columns, stored results, leading-zero text and missing values.
- Replace the imported rows with a compatible CSV file. Verify live chart updates, the original field IDs, Undo/Redo and a native archive round trip.
- Try reordered or duplicate headers, a different column count, an incompatible value, and a missing value in a required column. Check that Studio keeps the saved rows when the refresh fails or is cancelled.
- Repeat the import and refresh paths with keyboard navigation in English and German.
