# Import JSON and pasted tables

Open **Data → Import dataset…** to bring local data into the project. Preview the rows and columns, name the dataset and select **Import dataset** to save it. Each import is one Undo/Redo step. The stored data remains available offline for inspection and charts. [Charts from project data](data-charts.md)

## Import a JSON file

Choose a UTF-8 `.json` file containing an array of records. The array can be at the root or inside an object. If a file has multiple arrays of records, choose one under **Record array**. The selector displays paths using JSON Pointer, such as `/results/orders`. Choose which columns to include before importing.

Nested object fields become separate columns. JSON strings, including dates and identifiers with leading zeroes, stay text. Numbers and booleans retain their types, and missing values become null. Arrays in a record and columns with mixed JSON types are kept as JSON values. Those cells can be inspected in the saved dataset. The chosen records and columns are saved with the project as an offline snapshot. [Project format](../architecture/project-format.md)

## Import JSON Lines

Choose a local UTF-8 `.jsonl` or `.ndjson` file. Put one JSON object on each line. LF and CRLF work, blank lines are ignored, and the final line may end without a newline. A malformed record, array or unsafe number rejects the file before any rows are imported. The whole input shares one resource budget. The project keeps the selected fields as an ordinary JSON snapshot. There is no live file link.

```jsonl
{"month":"January","orders":24}
{"month":"February","orders":36}
```

## Paste a table

Copy a range in a spreadsheet, choose **Paste table…**, and paste the contents into **Table text**. Select **Preview pasted table**. Adjust the delimiter, header setting and column types in the existing preview, then import. Rebuild the preview if you edit the pasted text before importing. Pasting uses the browser or desktop text field. [CSV and TSV import](delimited-data-import.md)

## Limits and checks

All inputs are limited to 2 MiB and the existing 5,000-row, 128-column and 100,000-cell import bounds. JSON uses the bounded project parser to reject duplicate keys, unsafe object keys and oversized or deeply nested inputs. Numbers must retain their decimal value when stored as Studio numbers. Use a JSON string for values with more precision. The preview and commit check the selected values before changing the project. Formula-like inputs are treated as cell text.

This continues Phase 3 and advances DATA-004, DATA-005, DATA-007 and DATA-016. [Feature catalog](../product/feature-catalog.md)

## Acceptance scenarios

- Paste a table with tabs, quoted text and multiple lines. Preview it, change the text and preview again. Import the revised table and check the saved rows and types.
- Import a JSON file with two record arrays. Select a nested array and exclude a column. Check a textual identifier with leading zeroes, a numeric value, a boolean and a missing field.
- Cancel a preview and confirm the project has the original datasets. Undo and redo a successful import and reopen an exported `.koxora` copy without either source.
