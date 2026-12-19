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
