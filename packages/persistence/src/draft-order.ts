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

// Bound decoding per user action. A continuation re-reads this page's keys
// and keeps the original navigation anchor, even when a neighbour vanished.
export function draftBatch(keys: IDBValidKey[], from?: DraftCursor) {
  const known = new Set(from?.unreadable);
  const ids: string[] = [];
  const unreadable: string[] = [];
  for (const key of keys) {
    if (!Array.isArray(key) || key.length !== 4 || typeof key[3] !== 'string')
      continue;
    (known.has(key[3]) ? unreadable : ids).push(key[3]);
  }
  ids.reverse();
  let failures = 0;
  return {
    next() {
      if (!ids.length) return { kind: 'unreadable' } as const;
      if (failures >= 8) {
        const cursor: DraftCursor = {
          id: from?.id ?? ids[0],
          direction: from?.direction ?? 'current',
          unreadable,
        };
        return { kind: 'paused', cursor } as const;
      }
      const index = draftIndex(ids, from);
      return {
        kind: 'preview',
        cursor: { id: ids[index], direction: 'current', unreadable },
        position: index + 1,
        count: ids.length,
        skipped: ids.length !== keys.length,
      } as const;
    },
    skip(position: number) {
      unreadable.push(...ids.splice(position - 1, 1));
      failures++;
    },
  };
}
