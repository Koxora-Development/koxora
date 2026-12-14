# Transform a dataset

Open **Data → Project data…**, select a saved dataset and choose **Transform data…**. Configure the operations and review the result. Enter a name, then choose **Save as dataset**. The result appears under **Saved datasets** and can be used in charts or exported as CSV. [Charts from project data](data-charts.md) · [CSV export](delimited-data-import.md#export-a-dataset)

## Operation order

**Add calculated column** adds numeric values to each row before the operations below. Calculated columns can be used as filter, grouping and sort fields. See [Calculated column](#calculated-column).

1. **Filter** keeps rows matching one condition. Choose a text, number, date or boolean column. Text matching with **Contains** ignores case. **Is missing** matches null values. To match an empty string, choose **Equals** with an empty filter value.
2. **Grouping** produces one row per distinct value in a scalar column. Choose **Count rows**, **Sum** or **Mean**. Sum and Mean use the selected numeric column and skip missing values. If a group has no numeric values, its result is missing. Missing group values form a group of their own.
3. **Sorting** orders the output by a scalar column. After grouping, choose the group column or the aggregation result. Missing values appear last, and ties keep their original order. Text sorts by a locale-independent ordinal comparison.

The preview displays the result before saving. One save adds one independently editable dataset and can be undone or redone in one step. The snapshot records the source identity and the recipe with the stored rows and column names. Applying the same recipe to the same source rows reproduces the values and their order. [Project format](../architecture/project-format.md)

The input is bounded to 5,000 rows, 128 columns and 100,000 cells. Ungrouped results retain stored JSON cells. Calculations report unsupported numeric results before saving. Studio checks the existing archive and undo limits when adding the snapshot.

## Calculated column

Choose **Add calculated column**, name the result and select **Add**, **Subtract**, **Multiply** or **Divide**. Either operand can be a numeric source column, a decimal constant or an earlier calculated column in the same transformation. Studio evaluates calculated columns in order as shown in the panel. For example, calculate `Gross = Quantity × Unit price` and `Payable share = 1 − Discount`, then multiply `Gross` by `Payable share` to get the line total.

If an operand is missing, the calculated value is blank. Division by zero also yields a blank. The preview counts each affected source row once, including rows that have zero divisors in several calculations. Values outside Studio’s number range produce an error before saving. Calculated columns count toward the transformation’s column and cell limits.

The saved result records the ordered calculations, operands and other operations in its recipe. It remains usable offline with its calculated values. Version 1 recipes with a single calculation or only filtering, grouping and sorting can also be reopened. [Project format](../architecture/project-format.md)

## Rerun a saved transformation

Select a result under **Saved datasets** and choose **Rerun transformation…**. Studio opens its recipe with the current rows of the original saved dataset. Update that source with a compatible file refresh to reuse the recipe with new rows. Review the preview and choose **Save as dataset** to create another snapshot with its own name. The original source and previous results keep their identities and chart bindings. [Local dataset refresh](ods-and-dataset-refresh.md)

The recipe refers to the source dataset and field IDs in the project. If the source was removed, the previous result can still be viewed and exported. A newly imported dataset has its own field IDs and needs a new transformation.

This continues Phase 3 and advances DATA-010, DATA-011 and DATA-016. [Feature catalog](../product/feature-catalog.md)

## Acceptance scenarios

- Start with a sales dataset containing a region, amount and quarter. Filter by one quarter, group by region, calculate the sum of amount and sort the result in descending order. Confirm that the preview and saved result match.
- Try a missing-value filter and compare it with a match on empty text. Sum a group that contains only blank numeric cells.
- Multiply quantity by unit price. Add a second calculation that divides the first result by a decimal constant. Filter, group or sort on the result, and check the preview when a divisor is zero or an operand is missing.
- Reopen the project and update the source dataset. Rerun a saved recipe and verify that the new snapshot uses the current source rows and the earlier snapshot retains its values.
- Cancel a preview with zero matches. Save another result and verify the source rows and existing charts. Undo and redo the save. Reopen an exported `.koxora` project offline and inspect both datasets.
