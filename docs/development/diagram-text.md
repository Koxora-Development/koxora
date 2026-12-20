# Editable diagrams from text

Studio v0.4.0 adds local interchange for parts of DIAG-001, DIAG-005, DIAG-008, DIAG-010, DIAG-011, DIAG-013 and IO-010. The [catalog](../product/feature-catalog.md) describes the longer-term scope.

## Edit live

If the inspector is hidden, choose **View → Inspector**. Select **Editor** next to Properties. Type or open a local file. The temporary preview uses the workspace zoom bar. Switching to chat keeps a pending draft visible. **Reset zoom** restores 100% and **Fit content** follows the available space. Commands in **View** zoom the preview without changing the saved page, even when the bar is hidden. An invalid edit highlights the line and leaves the last good preview visible. Studio will not apply a stale preview. You can return to the previous draft after a failed file import or a chat suggestion.

Use **Apply changes** to update a blank page or a matching generated diagram. The change is undoable. If a page has independent edits, protected references or unsupported structure, the editor uses a separate page. Original element IDs are retained where the same source identifiers are available.

The source option stores the complete text, including comments, in the page extension `org.koxora.diagram-source`. Clear it before applying if you want to omit the text. Treat that source as part of the file when sharing projects and templates. Studio regenerates and compares the diagram before permitting replacement. The source is never executed.

## Try it

1. Choose **File → Import diagram from text**. Paste source text or select a UTF-8 file. Try the [energy campus](../examples/energy-campus.mmd) with 57 classes and 56 relationships, the [library database](../examples/library.mmd) or the [release schedule](../examples/release-plan.mmd).
2. Review the diagram preview. An unsupported line disables creation and reports its line number. Correct the source or cancel.
3. Choose **New project**. Studio saves pending work first. If that fails, your current project stays open. Move the shapes, edit table cells or change connector ends. Save the workbook as `.koxora` to preserve the layout and formatting.

For example, paste these four lines as Mermaid to create a small class diagram.

```text
classDiagram
Order : +Number total
Order : +submit()
Order *-- LineItem
```

## Input profiles

| Format                     | Accepted subset                                                                                                                                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mermaid classDiagram       | Class names, fields and methods, association, dependency, composition, aggregation, generalization and realization. Use one declaration or relationship per line. A class becomes an editable three-row table. |
| Mermaid erDiagram          | Named entities with typed fields, PK, FK and UK annotations and simple binary relationships. Optional layout direction LR or TB.                                                                               |
| Mermaid flowchart or graph | TD, TB or LR layouts, simple labeled nodes and connections.                                                                                                                                                    |
| Mermaid stateDiagram-v2    | Plain transitions with optional text and initial or final markers.                                                                                                                                             |
| Mermaid gantt              | Calendar days in YYYY-MM-DD. A start can refer to an earlier task with `after id`. Supply a duration in days or an exclusive end date. Sections, done, active, crit and zero-day milestones are supported.     |
| Graphviz DOT               | Directed digraphs with simple identifiers, quoted labels and a limited set of layout and edge attributes.                                                                                                      |
| Markdown                   | A hierarchy of headings, levels one to six.                                                                                                                                                                    |

The file picker accepts `.mmd`, `.mermaid`, `.dot`, `.gv`, `.md` and `.markdown`. A Gantt import resolves dates once. The result consists of editable labels, bars and milestones. Moving a bar does not reschedule its successors. UML class and object tools use native tables. The other UML shapes include actors, use cases, components, states, packages, artifacts and deployment nodes. Generalization and realization are connection presets. A hollow triangle on a connector requires `triangle-markers-v1`.

## Database diagrams

Use one field per line, for example `int reader_id PK, FK`. An entity becomes a two-column table with a merged title. Edit the key flags and field name in the first column and the data type in the second. Use simple identifiers beginning with an ASCII letter and containing only letters, digits or underscores. Each table holds up to 19 fields. The keys describe the schema. Studio does not connect to a database or enforce constraints.

In `READER ||--o{ LOAN : borrows` the two ends mean exactly one reader and zero or more loans. The editable connection label reads `1 : 0..n · borrows`. The first number always belongs to the stored source, even after moving a table. Use `1`, `0..1`, `1..n` or `0..n` at each end. The Marketplace examples use `n` as shorthand for `0..n`. Solid and dashed relationships preserve the distinction between `--` and `..`. The description after the middle dot is optional.

## Export

Choose **File → Export diagram structure** and review the plain text before saving. Studio exports the visible graph of the current page. DOT and JSON include labels and relationship ends. JSON is export-only. Mermaid output accepts either named class tables with three rows and one column or compatible two-column entity tables. The latter can use a merged title or an explicit Type or Datentyp heading. Keep supported relationships and cardinalities. Structural export omits styling, layout and orientation. Markdown needs a compatible hierarchy. Free endpoints, formulas and unsupported structures can prevent export. Hidden layers, file attachments, project identifiers, link actions and datasets are excluded. Check every visible label for private data.

## Limits and safety

The parsers accept up to 256 KiB, 250 nodes and 500 connections. A pair of shapes can have at most eight relationships in total across both directions for Mermaid and DOT exchange. A Gantt schedule can cover at most 3,660 days and 100 tasks, subject to the same overall node budget. Labels, sections, ticks and bars consume separate nodes. Parsers enforce additional line, member and connection bounds. Unsupported features such as active links, callbacks and embedded markup are rejected. Parsing, layout and preview use local code. Preview and import never send source to an external renderer or an AI service. [Optional desktop chat](studio-workspace.md) can include diagram text when you select it for an individual message.

Use the same review path for text from another tool or a future AI assistant. Future work includes broader grammar coverage, semantic scheduling and explicit review of proposed changes to an existing page. Automatic synchronization with source files and AI execution are outside this milestone.

## Regression checks

Import all three examples offline. Check the relationship count, task positions, text and markers after reopening. Change a valid preview to an invalid directive and verify that the previous diagram cannot be accepted. Cancel an import while editing an existing project. Check excluded layers in each export. Verify exported class, entity and DOT examples with independent renderers.
