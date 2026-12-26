# Review Gantt dependencies

Development for #149. Open **File → Import → Diagram from text…** and select [Campus upgrade](../examples/campus-schedule.mmd). Keep the source in the project. Open **Editor → Mermaid → Edit schedule**. Choose the survey and set its duration to `7d`. **Preview** compares the constraints, the selected task and the affected dates. The line number distinguishes tasks with the same name. The invoice keeps its original date. **Apply changes** updates the page in one undo step. Cancel leaves it intact. To switch tasks before applying, discard the pending change.

| Task          | Original start | New start  |
| ------------- | -------------- | ---------- |
| Survey        | 2027-03-26     | 2027-03-26 |
| Wiring        | 2027-03-28     | 2027-04-02 |
| Configuration | 2027-03-28     | 2027-04-02 |
| Acceptance    | 2027-03-31     | 2027-04-05 |
| Opening       | 2027-04-01     | 2027-04-06 |
| Invoice       | 2027-04-15     | 2027-04-15 |

## Scheduling rules

- Enter a Gregorian date in YYYY-MM-DD or `after cable config` to start at the later finish of those named predecessors. IDs are case sensitive. Forward references work. A task without an ID can depend on named tasks. It cannot be referenced by name. A date fixes the start and replaces any prior dependency.
- Use whole calendar days, including weekends, in UTC. The end is exclusive. A fixed end remains fixed even if the start moves. This can change the duration. A task must have positive duration and a milestone must have zero duration. Invalid days, duplicate IDs, unknown predecessors, cycles and conflicting finish dates block the change. There is no implicit current date, external calendar, lag, time of day or automatic resource scheduling.
- The [Mermaid import limits](diagram-text.md) still apply. The diagram can shift and rescale when its range changes. The schedule keeps unrelated dates and the IDs of task labels and bars. Older drawings without stored source remain ordinary editable shapes. Studio never derives constraints from their positions. Changing the generated drawing by hand disables rescheduling. Undo the manual edit or create a separate page from the source. Direct edits to the saved Gantt text are reviewed on a separate page.
- **File → Export → Diagram structure… → Mermaid Gantt** is available for a matching, editable schedule. Inspect the preview. It contains IDs, statuses, titles, sections, dates and dependency expressions. Comments, drawing styles and layout are excluded. Saving the project retains the original source with comments. Other Mermaid readers can use different date or dependency rules. Older Studio versions display the native shapes but may reject multiple or forward predecessors when editing the source.
