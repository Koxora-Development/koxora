# Charts from project data

The first column and line charts merged in [PR #69](https://github.com/Koxora-Development/koxora/pull/69) on 2026-11-27 (`adb3689`). [PR #70](https://github.com/Koxora-Development/koxora/pull/70) added area and pie charts and live updates from edited dataset cells and merged on 2026-11-29 (`b762179`). These changes cover DIAG-017 and advance the local DATA-006 and DATA-009 workflows. [Feature catalog](../product/feature-catalog.md)

## Create and edit a chart

1. Import a dataset through **Data → Import dataset…**. Open **Data → Create chart…** or **Insert → Chart…**, choose a saved dataset and select **Insert chart**. If you need a dataset, choose **Open project data** from the chooser.
2. The chooser shows the suggested type and title. Studio selects the starting fields and uses the Studio palette. A text or boolean category suggests a column chart. A date or number category suggests a line chart. A dataset with just one numeric column and no category suggests a histogram.
3. Double-click the chart on the canvas or choose **Edit chart…** from its selection menu. Change the dataset, category column, separate numeric value column, type, title or **Studio**, **Ocean** or **Warm** palette and choose **Apply**. Move and resize the chart using the ordinary canvas tools.

## Area and pie charts

To switch to **Area chart** or **Pie chart**, use **Edit chart…** on the canvas.

Every chart uses the first 100 input rows and reports the displayed count for longer datasets. Column, line and area charts follow source order. Empty category values have no label, and missing numeric values leave gaps. Area charts fill each continuous segment down to the zero baseline.

Pie charts skip missing and zero values and group positive values by their stored category, including a group for missing categories. Slices are ordered largest first, with equal totals in first-seen order. Studio shows up to six slices, using the five largest categories and an **Other** slice when seven or more contribute. Percentages use the sum of positive values within the displayed rows. Studio reports negative values or a lack of positive values in the chart area.

Each chart refers to its dataset fields by ID. Confirmed changes to saved dataset cells update the chart, and Undo and Redo restore the matching projection. Saving and reopening a project offline resolves the chart from the stored data. The chart archive profile preserves the type, palette and field roles. [Edit a saved value](delimited-data-import.md#edit-a-saved-value) · [Project format](../architecture/project-format.md#dataset-charts)

## Scatter plots and histograms

- Choose **Scatter plot** to compare distinct numeric X and Y columns. Each full pair from the first 100 source rows adds one point with numeric spacing on both axes. Rows missing a value in either column are omitted. A chart with no complete pairs displays a message.
- Choose **Histogram** to count values from one numeric column. Studio uses the first 100 source rows and omits missing samples. It chooses up to ten equally spaced bins based on the sample count and numeric range, using one bin if all values are equal. A value on an internal boundary counts in the higher bin. The final bin includes the maximum.

When a dataset has two or more numeric columns, **Insert → Chart…** offers a choice of chart type and lets you pick numeric columns for the scatter plot or histogram. To change an existing chart or create a histogram from a dataset with categories and one numeric column, open **Edit chart…**. Cell edits and [file refreshes](ods-and-dataset-refresh.md#replace-rows-in-a-saved-dataset) update the chart while keeping its bindings.

Hover a point to see its X and Y values, or a histogram bar to see its interval and count.

## Bubble and radar charts

Both types are available in **Insert → Chart…** and **Edit chart…** for datasets with at least three numeric columns. Together with scatter plots and histograms they cover DIAG-018.

- **Bubble chart** binds three distinct numeric columns to X, Y and size. Circle area represents size relative to the largest displayed bubble. Studio draws larger bubbles first and omits rows that have missing values or a size at or below zero. Each bubble identifies its source row and values.
- **Radar chart** uses three to six distinct numeric columns as spokes, in the order selected in the dialog. Use metrics measured in comparable units. Each complete row produces one profile with its source row number, on a shared scale from zero to the largest displayed value. When all displayed values are zero, the scale runs from zero to one and the values stay at the center. Studio draws up to six complete profiles in source order. A missing or negative value excludes the row.

Both projections read the first 100 source rows. The chart reports omitted rows or a shortened preview as appropriate. The saved field IDs and axis order survive dataset edits, a compatible file refresh, Undo/Redo and the native project round trip. Page image export includes the visible chart geometry and labels. [Chart project format](../architecture/project-format.md#dataset-charts) · [Page image export](page-image-export.md)

## Acceptance scenarios

- Open the chart chooser in an empty project and use it to open Project data. Import datasets with text, dates and numeric values, then choose one in Insert → Chart…. Check the starting title and type, then double-click to change the fields, title, type and palette.
- Check category order with an unsorted dataset and a missing value. Use more than 100 rows and verify the display count and the source-order limit.
- Change a line chart to an area chart. Check the zero baseline and each gap. Change it to a pie and check grouped categories, percentages and **Other**. Try a dataset with a negative value or with only zero and missing values and check the feedback.
- Edit a saved numeric cell and confirm that its bound chart updates. Check the matching value and chart after Undo and Redo.
- Create a scatter plot with uneven X values and a missing Y value. Check numeric spacing and omitted pairs. Refresh from a compatible file and check that Undo and Redo restore the earlier and later positions without rebinding fields.
- Create a histogram from one numeric column. Check the bin counts and maximum value, and try a constant-valued series. Reopen the native project offline and inspect the histogram.
- Create a bubble chart with sizes 1 and 4 and confirm that the second circle has twice the radius. Check feedback for rows with missing values and sizes at or below zero. Change the size field and edit a bound value, then check Undo and Redo.
- Create a radar chart with three fields. Change the axis order, add and remove an axis, and compare at least two profiles. Try a dataset with missing, negative and zero values and more than six complete rows. Check the preview, reopen the saved project and export the page as SVG.
- Move and resize a chart, change its configuration and check Undo and Redo. Reopen the exported `.koxora` project offline and verify its chart and data. Try removing the bound dataset and check that Studio protects the reference.
- Repeat creation and configuration with the keyboard in English and German.
