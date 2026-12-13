# Transform a dataset

Open **Data → Project data…**, select a saved dataset and choose **Transform data…**. Configure the operations and review the result. Enter a name, then choose **Save as dataset**. The result appears under **Saved datasets** and can be used in charts or exported as CSV. [Charts from project data](data-charts.md) · [CSV export](delimited-data-import.md#export-a-dataset)

## Operation order

**Calculated column** can add a numeric value to each row before the operations below. The calculated column can be used in the filter, grouping or sort. See [Calculated column](#calculated-column).

1. **Filter** keeps rows matching one condition. Choose a text, number, date or boolean column. Text matching with **Contains** ignores case. **Is missing** matches null values. To match an empty string, choose **Equals** with an empty filter value.
2. **Grouping** produces one row per distinct value in a scalar column. Choose **Count rows**, **Sum** or **Mean**. Sum and Mean use the selected numeric column and skip missing values. If a group has no numeric values, its result is missing. Missing group values form a group of their own.
3. **Sorting** orders the output by a scalar column. After grouping, choose the group column or the aggregation result. Missing values appear last, and ties keep their original order. Text sorts by a locale-independent ordinal comparison.

The preview displays the result before saving. One save adds one independently editable dataset and can be undone or redone in one step. The snapshot records the source identity and the recipe with the stored rows and column names. Applying the same recipe to the same source rows reproduces the values and their order. [Project format](../architecture/project-format.md)

The input is bounded to 5,000 rows, 128 columns and 100,000 cells. Ungrouped results retain stored JSON cells. Calculations report unsupported numeric results before saving. Studio checks the existing archive and undo limits when adding the snapshot.

## Calculated column

Each transformation can add one calculated column. Choose a numeric first column, give the result column a name and select **Add**, **Subtract**, **Multiply** or **Divide**. The second operand can be another numeric source column or a decimal constant. For example, multiply quantity by unit price to compute a line total, or divide an amount by a constant to change units.

If an operand is missing, the calculated value is blank. Division by zero also yields a blank, and the preview reports how many rows had a zero divisor. Values outside Studio’s number range produce an error before saving. The calculated column counts toward the transformation’s column and cell limits.

The saved result records the operation and operands in its transformation recipe. It remains usable offline with its calculated values. [Project format](../architecture/project-format.md)

This continues Phase 3 and advances DATA-010, DATA-011 and DATA-016. [Feature catalog](../product/feature-catalog.md)

## Acceptance scenarios

- Start with a sales dataset containing a region, amount and quarter. Filter by one quarter, group by region, calculate the sum of amount and sort the result in descending order. Confirm that the preview and saved result match.
- Try a missing-value filter and compare it with a match on empty text. Sum a group that contains only blank numeric cells.
- Multiply quantity by unit price, then filter or group by the calculated total. Divide by a column containing a zero and check the preview message and the blank result on that row.
- Cancel a preview with zero matches. Save another result and verify the source rows and existing charts. Undo and redo the save. Reopen an exported `.koxora` project offline and inspect both datasets.
