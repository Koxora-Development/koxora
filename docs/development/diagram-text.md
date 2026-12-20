# Editable diagrams from text

Studio v0.4.0 adds local interchange for parts of DIAG-001, DIAG-005, DIAG-008, DIAG-010 and DIAG-011. The [catalog](../product/feature-catalog.md) describes the longer-term scope.

## Try it

1. Choose **File → Import diagram from text**. Paste source text or select a UTF-8 file. Try the [energy campus](../examples/energy-campus.mmd) with 57 classes and 56 relationships or the [release schedule](../examples/release-plan.mmd).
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
| Mermaid flowchart or graph | TD, TB or LR layouts, simple labeled nodes and connections.                                                                                                                                                    |
| Mermaid stateDiagram-v2    | Plain transitions with optional text and initial or final markers.                                                                                                                                             |
| Mermaid gantt              | Calendar days in YYYY-MM-DD. A start can refer to an earlier task with `after id`. Supply a duration in days or an exclusive end date. Sections, done, active, crit and zero-day milestones are supported.     |
| Graphviz DOT               | Directed digraphs with simple identifiers, quoted labels and a limited set of layout and edge attributes.                                                                                                      |
| Markdown                   | A hierarchy of headings, levels one to six.                                                                                                                                                                    |

The file picker accepts `.mmd`, `.mermaid`, `.dot`, `.gv`, `.md` and `.markdown`. A Gantt import resolves dates once. The result consists of editable labels, bars and milestones. Moving a bar does not reschedule its successors. UML class and object tools use native tables. The other UML shapes include actors, use cases, components, states, packages, artifacts and deployment nodes. Generalization and realization are connection presets. A hollow triangle on a connector requires `triangle-markers-v1`.

## Export

Choose **File → Export diagram structure** and review the plain text before saving. Studio exports the visible graph of the current page. DOT and JSON include labels and relationship ends. JSON is export-only. Mermaid output requires named class tables with three rows, one column and supported relations. Markdown needs a compatible hierarchy. Free endpoints, formulas and unsupported structures can prevent export. Hidden layers, file attachments, project identifiers, link actions and datasets are excluded. Check every visible label for private data.

## Limits and safety

The parsers accept up to 256 KiB, 250 nodes and 500 connections. A Gantt schedule can cover at most 3,660 days and 100 tasks, subject to the same overall node budget. Labels, sections, ticks and bars consume separate nodes. Parsers enforce additional line, member and connection bounds. Unsupported features such as active links, callbacks and embedded markup are rejected. Parsing, layout and preview use local code. No diagram source goes to an external renderer or AI service.

Use the same review path for text from another tool or a future AI assistant. Future work includes broader grammar coverage, semantic scheduling and explicit review of proposed changes to an existing page. Automatic synchronization with source files and AI execution are outside this milestone.

## Regression checks

Import both examples offline. Check the relationship count, task positions, text and markers after reopening. Change a valid preview to an invalid directive and verify that the previous diagram cannot be accepted. Cancel an import while editing an existing project. Check excluded layers in each export. Verify exported class and DOT examples with independent renderers.
