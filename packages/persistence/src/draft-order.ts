export interface DraftCursor {
  id: string;
  direction: 'newer' | 'older' | 'current';
  unreadable?: readonly string[];
}

// Draft keys sort newest first here. A concurrent insert or removal can
// change the displayed position, so navigate relative to the selected ID.
export function draftIndex(ids: readonly string[], from?: DraftCursor) {
  if (!from) return 0;
  if (from.direction === 'older') {
    const next = ids.findIndex((id) => id < from.id);
    if (next !== -1) return next;
  } else if (from.direction === 'newer') {
    for (let i = ids.length - 1; i >= 0; i--) if (ids[i] > from.id) return i;
  }
  // Keep the selection when a neighbour disappears. Only fall back to
  // the newest copy when the selected record itself has also gone.
  return Math.max(0, ids.indexOf(from.id));
}
