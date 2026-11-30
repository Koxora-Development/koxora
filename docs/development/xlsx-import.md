# Local XLSX worksheet import

This Phase 3 slice implements the XLSX portion of DATA-002 and extends DATA-007 and DATA-016. It supports the spreadsheet-to-visualization journey in the [PRD](../product/prd.md#5-user-journeys). See [ODS import and dataset refresh](ods-and-dataset-refresh.md) for the other workbook format and local updates. Legacy XLS remains in the [roadmap](../roadmap.md).

## Import a worksheet

1. In an open project, choose **File → Project data… → Import data…**, then choose an `.xlsx` file.
2. Choose a visible worksheet. Review its column names, types and values. Adjust the first-row header setting, dataset name and column types as needed.
3. Choose **Import dataset**. The worksheet appears under **Saved datasets**. Undo and Redo restore the import as one operation.
4. Use **Insert → Chart…** to visualize compatible columns. Save or export the `.koxora` project to reopen the dataset and chart offline. [Charts from project data](data-charts.md)

Choose a worksheet for each dataset you want to import. Studio uses the first visible worksheet initially. It reads text, numbers, booleans and supported calendar dates. Dates with a time component are stored as text. Missing cells remain empty and explicit text stays text by default, including numeric-looking identifiers. Columns with mixed types default to text. A formula contributes its last saved cached value when available. Studio never recalculates a formula or follows a workbook link. Excel formatting, charts and merged ranges stay in the source workbook.

## Storage and bounds

Studio reads the workbook on the device using its existing bounded ZIP reader and platform XML parser. It stores a typed snapshot with the worksheet name and header setting in the existing dataset schema. The original workbook and its local path stay outside the project. No new dependency or project-format version is required.

The import applies the same 2 MiB file, 5,000 row, 128 column, 100,000 cell and 16,384 code unit per-cell bounds as the CSV/TSV workflow. The first row counts toward the limit. The reader also caps worksheet text at about 4 million code units and expanded ZIP contents at 16 MiB. The existing dataset and project archive size checks still run before import is recorded. If a worksheet exceeds the bounds, import a smaller worksheet or export a smaller range from the source application.

## Acceptance scenarios

- Import an XLSX workbook with more than one worksheet. Choose a second sheet, check header and type inference, then override a type. Check that a numeric-looking text ID remains text by default, booleans and dates keep their types, and omitted cells stay empty.
- Check a formula with a saved cached value and one without a cached value. Verify that the first displays the saved result and the second stays empty. Cancel an import and verify the project remains unchanged.
- Import a sheet, undo and redo, and create a chart from the imported data. Reopen the native archive without the workbook and verify the saved data and chart.
- Try an unreadable or empty workbook. Verify that Studio reports the problem and lets you choose another file. Repeat worksheet selection and import in English and German.
