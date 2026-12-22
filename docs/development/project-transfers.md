# Move a page or document between local projects

This follow-up to [workbook navigation](workbook-rich-text.md) covers CORE-001, CORE-005, CORE-010, CORE-015 and CORE-016. It works offline in the shared browser and desktop editor.

## How to move content

1. Expand several projects using their disclosure arrows or the Right Arrow key. Expanding a project leaves the current editor in place. Select a page or document in the project navigator. Open its actions menu with the row button, right-click or Shift+F10. Choose **Move to another project…**. Drag to a project, document or sibling row to preselect a destination. The insertion line above or below a sibling shows the proposed gap. Dropping opens the same confirmation. A page can also be opened directly from an expanded project.
2. Select another readable project in the same local library. For a page, choose the destination document. Choose **Position** to insert before a named item or at the end. When no document is specified, the initial choice follows the active page of the destination. A document moves with all its pages. You can cancel with Escape.
3. Check the warnings and choose **Move**. Studio saves pending edits, inserts the content at the confirmed position and opens it in the destination. If necessary, a blank page or document replaces the last one in the original project. Moving back is a new transfer. The ordinary Undo history ends when switching projects.

To reorder pages in the current document or documents in the current project, drop on the centre of a sibling to take its place. Drop near its upper or lower edge to select a specific gap. The line shows where the item will land. Alt+Up and Alt+Down move by one position.

## Data and recovery

- The operation keeps content IDs, styles and their parents, views, node actions and animations. It copies referenced binary assets and entire linked datasets, including source snapshots for recognized transformations. Other project data stays in place. Check the underlying dataset before sharing the destination. No network request or file export is involved.
- Known page and element links across the split become explicit local project links. The operation also updates explicit references to the moved pages in the destination. Links from other stored projects and previously exported files can still point to the old location. Opaque extension data stays opaque.
- Both resulting archives must validate. Conflicting identities, unsafe dependencies or unsupported splits fail before committing either side. A project duplicate can share the original's internal IDs and cannot receive the same content twice.
- The browser checks both saved revisions and writes both snapshots in a single IndexedDB transaction. Desktop project files have separate atomic writes. Studio saves the destination first, reads it back and then updates the source using its expected revision. An interruption can leave two copies. A late filesystem error may also occur after the replacement. If Studio cannot confirm completion, check both projects and their recovery snapshots before retrying. Each successful write retains the preceding snapshot for recovery.

See the [model tests](../../packages/editor-core/src/transfer.test.ts), [storage tests](../../packages/persistence/src/index.test.ts) and [offline browser flows](../../tests/browser/project-transfer.spec.ts). Desktop acceptance should include a second open window, an unwritable destination and interruption between file writes.

## Copy and batch actions in Studio v0.4.1

Use the row checkboxes, Ctrl/Cmd-click or Shift-click to select projects in the library or items in the navigator. With a tree row focused, Space toggles selection, Shift+Up/Down extends a range, and Ctrl/Cmd+A selects compatible visible rows. Escape clears the selection. Checking a row leaves the active project and editor draft in place. Select one hierarchy level at a time. Documents or pages in a batch must come from one project. This prevents a parent and its contents from being processed twice.

- **Rename** previews a common prefix and suffix against every original name. **Duplicate** creates new siblings or independent local projects. A document copy includes all its pages in their original order.
- **Copy** and **Paste** (Ctrl/Cmd+C and Ctrl/Cmd+V in the tree) use a Studio-only clipboard. Choose the destination project, document for pages, and insertion gap. Paste from a sibling’s menu to preselect the gap before that sibling. Projects are pasted into the local library. A project copy has a new project ID and keeps the original child identities in its own namespace. Copies of individual pages and documents receive fresh child identities. Internal links between the copies stay internal. Links to pages outside the selection still point to the source project. Linked datasets are copied in full, including data outside the displayed chart. Inspect them before sharing.
- **Move** uses the same destination controls. Within a project the available gaps exclude the selected items. Cross-project moves use the storage and recovery rules above. Selections with unsafe references, incompatible dependencies or locked layers can be refused. Review the error before retrying.
- **Delete** shows the items for confirmation. Project deletion is reversible in **Trash**. Keep one document per project and one page per document. Incoming links or dependencies may prevent deletion. Changes to documents and pages in the active workbook are grouped into a single Undo step. Changes to other saved projects use their previous save for recovery. Project batches save one local project at a time. If some operations fail, inspect the skipped entries before retrying.

**Empty Trash** lists the exact local deletions for confirmation. This permanently deletes the confirmed projects and their recovery data. Restored, changed, re-deleted or newly arrived projects are excluded. Review any skipped entries and retry only after checking the refreshed list. Exported files remain untouched.

Regression coverage includes [batch copies and history](../../packages/editor-core/src/workbook-batch.test.ts), [revision checks](../../packages/persistence/src/index.test.ts) and [offline editing and concurrent restore](../../tests/browser/library-batch.spec.ts).
