import type { LibraryRow, MoveTarget } from './library-batch';

export type TreeDrop = MoveTarget & {
  key: string;
  edge: 'before' | 'after' | 'inside';
};

export const treeKey = (row: LibraryRow) =>
  row.kind === 'project' ? row.id : row.projectId + ':' + row.id;

/** Use the same gap for the insertion marker and the write. Indices in the
 * workbook refer to the list after removing the dragged items. */
export function treeDrop(
  rows: LibraryRow[],
  moving: LibraryRow[],
  row: LibraryRow,
  position: number,
): TreeDrop | null {
  const source = moving[0];
  if (
    !source ||
    moving.some(
      (item) =>
        item.kind !== source.kind ||
        (item.kind !== 'project' && item.projectId !== source.projectId),
    )
  )
    return null;
  const projects = source.kind === 'project';
  const id = row.projectId;
  const target = {
    id,
    revision: row.revision,
    updatedAt: row.revision ? undefined : row.updatedAt,
  };
  if (!projects && row.kind === 'project')
    return { ...target, key: treeKey(row), edge: 'inside' };
  if (source.kind === 'page' && row.kind === 'document')
    return { ...target, key: treeKey(row), edge: 'inside', documentId: row.id };
  if (source.kind !== row.kind) return null;
  const siblings = rows.filter(
    (item) =>
      item.kind === row.kind &&
      (projects || (item.projectId === id && item.parent === row.parent)),
  );
  const at = siblings.indexOf(row);
  const selected = new Set(moving.map(treeKey));
  if (at < 0 || selected.has(treeKey(row))) return null;
  const start = siblings.findIndex((item) => selected.has(treeKey(item)));
  const after =
    start >= 0 && position >= 0.4 && position <= 0.6
      ? start < at
      : position > 0.5;
  const gap = at + Number(after);
  const index = siblings
    .slice(0, gap)
    .filter((item) => !selected.has(treeKey(item))).length;
  if (
    start === index &&
    siblings
      .slice(start, start + moving.length)
      .filter((item) => selected.has(treeKey(item))).length === moving.length
  )
    return null;
  // The next sibling follows the entire expanded branch.
  let marker = rows.indexOf(row);
  if (after && row.kind !== 'page')
    while (
      marker + 1 < rows.length &&
      rows[marker + 1].kind !== row.kind &&
      rows[marker + 1].projectId === id
    )
      marker++;
  return {
    ...target,
    key: treeKey(rows[marker]),
    index,
    documentId: row.kind === 'page' ? row.parent : undefined,
    edge: after ? 'after' : 'before',
  };
}
