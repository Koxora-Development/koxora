# Charts from project data

The first column and line charts merged in [PR #69](https://github.com/Koxora-Development/koxora/pull/69) on 2026-11-27 (`adb3689`). [PR #70](https://github.com/Koxora-Development/koxora/pull/70) added area and pie charts and live updates from edited dataset cells and merged on 2026-11-29 (`b762179`). These changes cover DIAG-017 and advance the local DATA-006 and DATA-009 workflows. [Feature catalog](../product/feature-catalog.md)

## Inspect the plotted values

Expand **Chart values** under the preview. Changing columns or chart type refreshes the table. Column, line and area charts show categories and values, with a dash for missing values. Scatter and bubble charts list plotted coordinates and bubble size where applicable. Radar charts keep the axis order and source row numbers. Pie charts show grouped shares. Histograms show counts for each interval, including the upper boundary only in the final bin. Empty or invalid plots have no table.

The same tables are optional in [standalone HTML](html-export.md). They follow the chart limits and omit unrelated columns. Use the dataset inspector for the full input.

## Create and edit a chart

1. Import a dataset through **Data → Import dataset…**. Open **Data → Create chart…** or **Insert → Chart…** and choose a saved dataset. If no suitable dataset is available, choose **Open project data**.
2. Review the suggested chart in the live preview. Studio suggests a column chart for a text or boolean category, a line chart for a date or number category, and a histogram for a single numeric column without a category.
3. Keep the suggestion or select a compatible **Chart type** and choose the columns to plot. Enter a **Chart title** or leave it blank to follow the suggested title. Choose the **Studio**, **Ocean** or **Warm** palette. The preview updates as you make changes.
4. Choose **Insert chart** to add the previewed chart to the canvas. **Cancel** discards the draft without changing the project.
5. To revise a chart, double-click it on the canvas or choose **Edit chart…** from its selection menu. Change the settings and choose **Apply**. Move and resize the chart using the ordinary canvas tools.

## Area and pie charts

Choose **Area chart** or **Pie chart** during insertion or in **Edit chart…**. Both need a category column and a separate numeric value column.

Every chart uses the first 100 input rows and reports the displayed count for longer datasets. Column, line and area charts follow source order. Empty category values have no label, and missing numeric values leave gaps. Area charts fill each continuous segment down to the zero baseline.

Pie charts skip missing and zero values and group positive values by their stored category, including a group for missing categories. Slices are ordered largest first, with equal totals in first-seen order. Studio shows up to six slices, using the five largest categories and an **Other** slice when seven or more contribute. Percentages use the sum of positive values within the displayed rows. Studio reports negative values or a lack of positive values in the chart area.

Each chart refers to its dataset fields by ID. Confirmed changes to saved dataset cells update the chart, and Undo and Redo restore the matching projection. Saving and reopening a project offline resolves the chart from the stored data. The chart archive profile preserves the type, palette and field roles. [Edit a saved value](delimited-data-import.md#edit-a-saved-value) · [Project format](../architecture/project-format.md#dataset-charts)

## Scatter plots and histograms

- Choose **Scatter plot** to compare distinct numeric X and Y columns. Each full pair from the first 100 source rows adds one point with numeric spacing on both axes. Rows missing a value in either column are omitted. A chart with no complete pairs displays a message.
- Choose **Histogram** to count values from one numeric column. Studio uses the first 100 source rows and omits missing samples. It chooses up to ten equally spaced bins based on the sample count and numeric range, using one bin if all values are equal. A value on an internal boundary counts in the higher bin. The final bin includes the maximum.

**Histogram** is available during insertion and editing for any dataset with at least one numeric column. **Scatter plot** needs two numeric columns. Cell edits and [file refreshes](ods-and-dataset-refresh.md#replace-rows-in-a-saved-dataset) update the chart while keeping its bindings.

Hover a point to see its X and Y values, or a histogram bar to see its interval and count.

## Bubble and radar charts

Both types are available in **Insert → Chart…** and **Edit chart…** for datasets with at least three numeric columns. Together with scatter plots and histograms they cover DIAG-018.

- **Bubble chart** binds three distinct numeric columns to X, Y and size. Circle area represents size relative to the largest displayed bubble. Studio draws larger bubbles first and omits rows that have missing values or a size at or below zero. Each bubble identifies its source row and values.
- **Radar chart** uses three to six distinct numeric columns as spokes, in the order selected in the dialog. Use metrics measured in comparable units. Each complete row produces one profile with its source row number, on a shared scale from zero to the largest displayed value. When all displayed values are zero, the scale runs from zero to one and the values stay at the center. Studio draws up to six complete profiles in source order. A missing or negative value excludes the row.

Both projections read the first 100 source rows. The chart reports omitted rows or a shortened preview as appropriate. The saved field IDs and axis order survive dataset edits, a compatible file refresh, Undo/Redo and the native project round trip. Page image export includes the visible chart geometry and labels. [Chart project format](../architecture/project-format.md#dataset-charts) · [Page image export](page-image-export.md)

## Acceptance scenarios

- Open the chart chooser in an empty project and use it to open Project data. Import datasets with text, dates and numeric values, then choose one in Insert → Chart…. Check the starting title and type, then double-click to change the fields, title, type and palette.
- With two text columns and one numeric column, preview a histogram and cancel. Check that the project contains no chart. Reopen the chooser, select a pie chart and switch the category column. Verify the updated labels, percentages and suggested title. Set a custom title and palette, insert the chart and compare the saved settings with the preview.
- Check category order with an unsorted dataset and a missing value. Use more than 100 rows and verify the display count and the source-order limit.
- Change a line chart to an area chart. Check the zero baseline and each gap. Change it to a pie and check grouped categories, percentages and **Other**. Try a dataset with a negative value or with only zero and missing values and check the feedback.
- Edit a saved numeric cell and confirm that its bound chart updates. Check the matching value and chart after Undo and Redo.
- Create a scatter plot with uneven X values and a missing Y value. Check numeric spacing and omitted pairs. Refresh from a compatible file and check that Undo and Redo restore the earlier and later positions without rebinding fields.
- Create a histogram from one numeric column. Check the bin counts and maximum value, and try a constant-valued series. Reopen the native project offline and inspect the histogram.
- Create a bubble chart with sizes 1 and 4 and confirm that the second circle has twice the radius. Check feedback for rows with missing values and sizes at or below zero. Change the size field and edit a bound value, then check Undo and Redo.
- Create a radar chart with three fields. Change the axis order, add and remove an axis, and compare at least two profiles. Try a dataset with missing, negative and zero values and more than six complete rows. Check the preview, reopen the saved project and export the page as SVG.
- Move and resize a chart, change its configuration and check Undo and Redo. Reopen the exported `.koxora` project offline and verify its chart and data. Try removing the bound dataset and check that Studio protects the reference.
- Repeat creation and configuration with the keyboard in English and German.

## Preview a distribution with a box plot

This development preview extends DIAG-019 and DATA-016. Save a separate copy before using it. Studio v0.4.1 cannot open a project after it has acquired the new chart feature, even if you later undo insertion or change the chart type.

1. Save the [lab response times](../examples/lab-latency.md) as a local Markdown file using the raw file on GitHub. Under **Data → Project data** import the file and inspect the two columns. Hall D has no reading.
2. Choose **Insert → Chart** and select **Box plot**. Choose **Latency (ms)** as the numeric sample. Expand **Chart values** to read the figures at full precision. Eight observations give a minimum of 4, a first quartile of 6.75, a median of 10, a third quartile of 13.5 and a maximum of 22 milliseconds.
3. Insert the chart. Change Hall I from 13 to 5 in the dataset. The median becomes 8. Undo and check that the original values return. Refresh from a local copy with the same headers and compatible types, then save and reopen offline.

Studio reads the first 100 source rows, skips missing observations and sorts a copy of the remaining numbers. It uses inclusive linear interpolation at zero-based rank `(n − 1) × p` for each quartile. The box spans Q1 to Q3, the interior mark shows the median and the whiskers reach the minimum and maximum. This convention includes all observed extremes. A single or constant sample has a zero-width box. An empty sample shows a message. The optional HTML table includes just the five figures and count. Source data remains in the project.

### Import a Markdown table

Use one standalone pipe table in a UTF-8 `.md` or `.markdown` file. An optional level-one heading and one blank line can precede the table. Only the table is imported. Include outer pipes on every table line, unique nonempty column names, an alignment row with at least three hyphens per column and at least one data row. Put a backslash before a literal pipe or another backslash. Remove prose, code fences and blank lines inside the table. Every row must have the same number of cells.

The reader trims ordinary spaces around cells, treats empty cells as missing and applies the usual tabular type detection. Keep identifiers as text. It never follows links or renders inline markup. The imported table becomes a TSV snapshot without its filename or a live link. Refresh checks column names in order. Other Markdown workflows for diagram outlines are separate. The limits are 2 MiB, 5,000 rows including the heading, 128 columns, 100,000 cells and 16,384 code units per cell. The alignment row is excluded from row and cell counts.
