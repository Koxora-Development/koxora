# Editable diagrams from text

Studio v0.4.1 supports two-way page editing and local interchange for parts of CORE-008, DIAG-001, DIAG-005, DIAG-008, DIAG-010, DIAG-011, DIAG-013, DIAG-026 and IO-010. The [catalog](../product/feature-catalog.md) describes the longer-term scope.

For the next release, try the [lab reservation sequence, activities, components and use cases](uml-sequences.md).

## Edit live

Open a project and select **Editor → JSON**. If the inspector is hidden, choose **View → Inspector** first. The JSON describes the active page, including drawings you made by hand. You can keep drawing on the canvas while the editor is open.

1. Draw two rectangles and connect them. Find the rectangles in `shapes` and the connector in `connections`. Its attached ends refer to the shapes by ID.
2. Move a rectangle on the canvas and watch its `x` and `y` values change. Edit its `width` in the code and watch the rectangle resize. Studio validates changes before applying them to the same page. The usual undo, redo and autosave controls apply.
3. Use **Draw** to add a freehand stroke. Its points appear in the page code. To remove an object, delete it on the canvas. Studio rejects edits that omit existing objects.

Incomplete JSON and unsupported edits leave the last valid drawing intact. Correct the draft or choose **Reload page code** to discard it. If the page changed while you were editing, copy any draft text you want to keep before reloading the code. Use `.koxora` to save the complete project. The project file format stays the same.

### Recover interrupted edits (development preview)

When the editor has unfinished JSON, Mermaid, DOT or Markdown text, Studio tries to keep a separate copy in local browser or desktop webview storage. The library can still save the last valid drawing. After restarting, open the same project and page, select **Editor** and inspect the local draft and time. **Resume draft** puts the text back in the editor for review. **Discard draft** removes that copy. Correcting a recovered edit keeps its recovery text until the project save succeeds.

Two windows can leave different drafts for the same page. **Draft 1 of 2** means the newer copy is on screen. Use **Older draft** and **Newer draft** to compare the text, format and time before deciding. Each arrow works with a click, a tap or Enter. Browsing leaves the saved diagram and all local copies unchanged. Resume or discard acts on the displayed copy only. If another window has replaced it, discarding the old preview cannot remove the replacement.

To try this in one window, use a disposable project. Enter incomplete JSON, wait for the local copy to be written and restart Studio. Leave the recovery preview open. Enter different incomplete JSON in the page editor below it, wait again and restart. Reopen the same page and use the arrows to check both copies.

If the saved page has changed, use **Copy draft text** in the read-only preview and reconcile the text manually. This copies only the displayed source to the system clipboard. Check for sensitive content before copying. If clipboard access is unavailable, the preview selects the text for the native Copy command. Copying leaves the saved drawing, editor and drafts untouched. Panning or zooming keeps the selected draft and keyboard focus on its navigation buttons. Studio checks each draft against the current page individually. An older copy can still be usable when the newest one conflicts.

If another window changes the preview while you are pressing **Resume draft** or **Discard draft**, releasing the button leaves the new copy alone. Check the updated preview before choosing an action again.

Studio reads the keys for this page and loads one preview at a time. Unfinished JSON or diagram text remains recoverable. A damaged storage record may prevent Studio from reading a draft. After eight unreadable records, **Continue search** checks the next batch from the same position and direction. Each continuation checks the keys again to account for other windows. If no readable copy remains, **Check again** starts a fresh search. Neither action removes damaged records.

### Review an unreadable copy

1. If a [move between projects](project-transfers.md) stops because of a draft, open the page shown in the message. In **Editor**, handle any readable drafts first. Continue a paused search until it finishes.
2. Choose **Review unreadable copy** if available. Studio checks the record again before displaying it. The read-only field contains the stored text, which can include metadata and fragments of the original source. Studio never applies it to the drawing. Use **Copy stored text** to save useful fragments in a local text editor. The system clipboard can be visible to other applications.
3. **Cancel** returns without changing storage. To remove the displayed copy, choose **Remove this copy**, then **Remove permanently**. This cannot be undone. Cancel has keyboard focus during confirmation. Escape cancels the confirmation and a second Escape closes the preview.
4. Studio checks the exact key and value before removal. A change in another window stops removal. Check the refreshed list and handle any remaining copies individually before retrying the move.

Review supports stored strings up to 2 MiB in UTF-8. Oversized records, non-text values and malformed keys stay protected and can still block a move. Keep the original and use a copy of the page if needed. Avoid clearing the profile to resolve a blocked move.

Drafts stay in this local profile, separate from exported projects and library backups. Clearing site or webview data removes them. Permanent project removal also requests local draft cleanup. Private browsing, exhausted storage and a shutdown before the local write completes can prevent recovery. Copy important text elsewhere before leaving if Studio reports a problem.

### Exchange a page as JSON

Choose **Editor → JSON → Export JSON** to save the active page. To add a copy to a document, open a page in that document, choose **Open JSON**, select the file and confirm the addition. The copy has fresh identifiers. Undo removes it in one step. The previous page stays intact.

Use UTF-8 files up to 2 MiB per page, with at most 256 layers and 1,024 shapes and connections combined. Studio checks the page before saving or adding it. Use a complete `.koxora` file for project links, embedded files, data sources and content that cannot be exchanged safely as page code. The structural JSON available under **File → Export → Diagram structure…** describes a graph and cannot be opened as page code.

### Add a shape and a connector

On a blank page, draw a rectangle labeled **Draft** and set its `x` and `y` to `0`. This example uses `s1` for the rectangle and `l1` for its layer. Replace both placeholders with the full IDs shown in your editor, including the `s:` and `l:` prefixes.

Keep existing entries in their original order and leave their IDs unchanged. Add a comma after the rectangle and append this object to `shapes`.

```json
{
  "id": "review",
  "layer": "l1",
  "kind": "rounded-rectangle",
  "x": 240,
  "y": 0,
  "width": 150,
  "height": 80,
  "text": "Review"
}
```

Insert this object inside the empty `connections` array to draw an arrow from **Draft** to **Review**.

```json
{
  "id": "submit",
  "layer": "l1",
  "from": { "shape": "s1" },
  "to": { "shape": "review" },
  "label": "Submit",
  "arrow": true
}
```

Choose new names of up to 48 characters, starting with an ASCII letter and continuing with letters, digits, underscores or hyphens. Studio accepts up to 64 changed shapes and 64 changed connections at a time. Page code larger than 2 MiB is read-only.

Move **Review** on the canvas. The arrow follows it. Short names such as `review` can change when you reopen the page. Studio stores stable object IDs in the project so the connector stays attached.

## Edit Mermaid, DOT or Markdown

Select a format in **Editor** and type in the field. For example, on a blank page choose Mermaid and enter these lines.

```text
flowchart LR
%% Keep this note
A[Draft] --> B[Review]
```

Change **Draft** to **Plan** in the source. When the input is valid the same drawing updates automatically. Move the first rectangle on the canvas, then change its label there. The source follows that edit and the rectangle stays where you put it. An incomplete line leaves the last valid drawing in place. Correct the line or choose **Discard draft**. Undo and redo cover the drawing and its source together.

For a page drawn by hand, Studio can derive a source from plain rectangles, rounded rectangles, ellipses, diamonds and text with compatible connections. Opening a format does not modify the project. Mermaid flowcharts, DOT and Markdown outlines can synchronize labels and additions while retaining existing object IDs, positions, custom styles, links and ports. Use the canvas to delete objects or **JSON** to adjust geometry. Markdown requires a compatible hierarchy in page order. Other Mermaid formats can regenerate a matching diagram while the original still matches the source.

Studio checks stored text and the current page before applying an edit. If a change would drop objects, overwrite another format's source or change incompatible content, use **New page** to keep both diagrams. The editor previews files, examples and chat suggestions for review. **Apply changes** is available for an empty page. Switching to chat keeps a pending draft visible. **Reset zoom** and **Fit content** affect the preview independently of the page.

Live edits store the source in the page extension `org.koxora.diagram-source`. Native edits can normalize source formatting and move comments to the top. The file import dialog also lets you omit source text before creating a project. Check comments and labels before sharing a project or a template. Studio never executes source text.

## Try it

1. Choose **File → Import → Diagram from text…**. Paste source text or select a UTF-8 file. Try the [energy campus](../examples/energy-campus.mmd) with 57 classes and 56 relationships, the [library database](../examples/library.mmd) or the [release schedule](../examples/release-plan.mmd).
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
| Mermaid gantt              | Calendar days in YYYY-MM-DD. A start can refer to named tasks with `after id1 id2`. Supply a duration in days or an exclusive end date. Sections, done, active, crit and zero-day milestones are supported.    |
| Graphviz DOT               | Directed digraphs with simple identifiers, quoted labels and a limited set of layout and edge attributes.                                                                                                      |
| Markdown                   | A hierarchy of headings, levels one to six.                                                                                                                                                                    |

The file picker accepts `.mmd`, `.mermaid`, `.dot`, `.gv`, `.md` and `.markdown`. A Gantt import produces editable labels, bars and milestones. Keep the source to [review date changes](gantt.md) before applying them. Moving a bar directly does not reschedule its successors. UML class and object tools use native tables. The other UML shapes include actors, use cases, components, states, packages, artifacts and deployment nodes. Generalization and realization are connection presets. A hollow triangle on a connector requires `triangle-markers-v1`.

## Database diagrams

Use one field per line, for example `int reader_id PK, FK`. An entity becomes a two-column table with a merged title. Edit the key flags and field name in the first column and the data type in the second. Use simple identifiers beginning with an ASCII letter and containing only letters, digits or underscores. Each table holds up to 19 fields. The keys describe the schema. Studio does not connect to a database or enforce constraints.

In `READER ||--o{ LOAN : borrows` the two ends mean exactly one reader and zero or more loans. The editable connection label reads `1 : 0..n · borrows`. The first number always belongs to the stored source, even after moving a table. Use `1`, `0..1`, `1..n` or `0..n` at each end. The Marketplace examples use `n` as shorthand for `0..n`. Solid and dashed relationships preserve the distinction between `--` and `..`. The description after the middle dot is optional.

## Export

Choose **File → Export → Diagram structure…** and review the plain text before saving. Studio exports the visible graph of the current page. DOT and JSON include labels and relationship ends. This JSON export uses a different structure from **Editor → JSON** and is export-only. Mermaid output accepts either named class tables with three rows and one column or compatible two-column entity tables. The latter can use a merged title or an explicit Type or Datentyp heading. Keep supported relationships and cardinalities. Structural export omits styling, layout and orientation. Markdown needs a compatible hierarchy. Free endpoints, formulas and unsupported structures can prevent export. Hidden layers, file attachments, project identifiers, link actions and datasets are excluded. Check every visible label for private data.

## Limits and safety

Mermaid, DOT and Markdown imports accept up to 256 KiB, 250 nodes and 500 connections. A pair of shapes can have at most eight relationships in total across both directions for Mermaid and DOT exchange. A Gantt schedule can cover at most 3,660 days and 100 tasks, subject to the same overall node budget. Labels, sections, ticks and bars consume separate nodes. Parsers enforce additional line, member and connection bounds. Unsupported features such as active links, callbacks and embedded markup are rejected. Parsing, layout and preview use local code.

Opening the editor grants no AI access. Review [optional desktop chat permissions](studio-workspace.md#grant-access-for-follow-up-requests) before sending a message. If you have already shared the page, the next request can include its updated contents. Studio does not keep external source files in sync.

## Regression checks

Import all three examples offline. Check the relationship count, task positions, text and markers after reopening. Change a valid preview to an invalid directive and verify that the previous diagram cannot be accepted. Cancel an import while editing an existing project. Check excluded layers in each export. Verify exported class, entity and DOT examples with independent renderers.
