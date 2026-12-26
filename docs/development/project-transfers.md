# Move a page or document between local projects

This follow-up to [workbook navigation](workbook-rich-text.md) covers CORE-001, CORE-005, CORE-010, CORE-015 and CORE-016. It works offline in the shared browser and desktop editor.

## How to move content

1. In **Navigation**, expand projects with their disclosure arrows or Right Arrow. This keeps the current editor open. Right-click a project to create a document or a document to add a page, including in an inactive project.
2. Drag a page, document or selection directly to its destination. Drop above or below a sibling at the insertion line. Drop a page on a document to append it. On a project, pages go to the document containing its active page and documents go to the end. Documents travel with all their pages. Releasing the pointer commits the move. Press Escape before releasing to cancel.
3. Studio preserves pending edits and opens the destination after a transfer between projects. A blank page or document replaces the last one if needed. Reordering inside an inactive project leaves the current editor in place. Undo works for edits to the active workbook. To reverse a cross-project transfer, move the items back.

Drag a project to reorder it locally. This stores only the display order on the device. It leaves project files and their modification times unchanged. New projects appear before the saved order.

Drop on the centre of a sibling to take its place, or use its upper or lower edge to choose an exact gap. Alt+Up and Alt+Down move by one position. For a keyboard transfer, press Shift+F10, choose **Move to another project…**, choose a destination and position, then choose **Move**. Escape cancels the choice.

## Data and recovery

- The operation keeps content IDs, styles and their parents, views, node actions and animations. It copies referenced binary assets and entire linked datasets, including source snapshots for recognized transformations. Other project data stays in place. Check the underlying dataset before sharing the destination. No network request or file export is involved.
- Known page and element links across the split become explicit local project links. The operation also updates explicit references to the moved pages in the destination. Links from other stored projects and previously exported files can still point to the old location. Opaque extension data stays opaque.
- Both resulting archives must validate. Conflicting identities, unsafe dependencies or unsupported splits fail before committing either side. A project duplicate can share the original's internal IDs and cannot receive the same content twice.
- The browser checks both saved revisions and writes both snapshots in a single IndexedDB transaction. On desktop a single native command pins the storage location and takes both project writer locks before checking either saved revision. If another writer holds a lock or either revision has changed, reopen the projects and review the new contents before moving anything.
- Desktop files still have separate atomic writes. Studio saves the destination first and checks the saved bytes before removing anything from the source. If the destination cannot be written, the source stays intact. A crash or a late sync failure can leave two copies or a completed move. Studio never retries an uncertain write automatically. Reopen both projects, compare the affected pages and inspect their previous saves. Keep a backup of any newer work before restoring a previous save. If both copies exist, resolve the duplicate before retrying.

See the [model tests](../../packages/editor-core/src/transfer.test.ts), [storage tests](../../packages/persistence/src/index.test.ts) and [offline browser flows](../../tests/browser/project-transfer.spec.ts). The [native storage tests](../../apps/studio-desktop/src-tauri/src/storage.rs) exercise simultaneous writers, a blocked destination, interrupted source publication, stale retries and both recovery generations. Repeat those checks on installed builds with separate profiles sharing a test repository.

## Copy and batch actions in Studio v0.4.1

Use the row checkboxes, Ctrl/Cmd-click or Shift-click to select projects in the library or items in the navigator. With a tree row focused, Space toggles selection, Shift+Up/Down extends a range, and Ctrl/Cmd+A selects compatible visible rows. Escape clears the selection. Checking a row leaves the active project and editor draft in place. Select one hierarchy level at a time. Documents or pages in a batch must come from one project. This prevents a parent and its contents from being processed twice.

- **Rename** previews a common prefix and suffix against every original name. **Duplicate** creates new siblings or independent local projects. A document copy includes all its pages in their original order.
- **Copy** and **Paste** (Ctrl/Cmd+C and Ctrl/Cmd+V in the tree) use a Studio-only clipboard. Choose the destination project, document for pages, and insertion gap. Paste from a sibling’s menu to preselect the gap before that sibling. Projects are pasted into the local library. A project copy has a new project ID and keeps the original child identities in its own namespace. Copies of individual pages and documents receive fresh child identities. Internal links between the copies stay internal. Links to pages outside the selection still point to the source project. Linked datasets are copied in full, including data outside the displayed chart. Inspect them before sharing.
- **Move** uses the same destination controls. Within a project the available gaps exclude the selected items. Cross-project moves use the storage and recovery rules above. Selections with unsafe references, incompatible dependencies or locked layers can be refused. Review the error before retrying.
- **Delete** shows the items for confirmation. Project deletion is reversible in **Trash**. Keep one document per project and one page per document. Incoming links or dependencies may prevent deletion. Changes to documents and pages in the active workbook are grouped into a single Undo step. Changes to other saved projects use their previous save for recovery. Project batches save one local project at a time. If some operations fail, inspect the skipped entries before retrying.

**Empty Trash** lists the exact local deletions for confirmation. This permanently deletes the confirmed projects and their recovery data. Restored, changed, re-deleted or newly arrived projects are excluded. Review any skipped entries and retry only after checking the refreshed list. Exported files remain untouched.

Regression coverage includes [batch copies and history](../../packages/editor-core/src/workbook-batch.test.ts), [revision checks](../../packages/persistence/src/index.test.ts) and [offline editing and concurrent restore](../../tests/browser/library-batch.spec.ts).
