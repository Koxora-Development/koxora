import { useEffect, useState } from 'react';

const storageKey = 'koxora.project-order.v1';

// Keep the repository's order for new projects and unreadable recovery rows.
// The preference never creates, filters or modifies a project.
export function orderedProjects<T extends { id: string }>(
  items: readonly T[],
  ids: readonly string[],
): T[] {
  if (!ids.length) return [...items];
  const rank = new Map<string, number>();
  for (const id of ids) if (!rank.has(id)) rank.set(id, rank.size);
  return [...items].sort(
    (a, b) => (rank.get(a.id) ?? -1) - (rank.get(b.id) ?? -1),
  );
}

export function readProjectOrder(): readonly string[] {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const ids: unknown = JSON.parse(raw);
    if (Array.isArray(ids) && ids.every((id) => typeof id === 'string' && id))
      return [...new Set(ids)];
  } catch {
    // A blocked profile or corrupt preference must not hide the library.
  }
  return [];
}

export function observeProjectOrder(update: (ids: readonly string[]) => void) {
  function refresh(event: StorageEvent) {
    // Read the latest value even if several changes are already queued.
    if (event.key === storageKey || event.key === null)
      update(readProjectOrder());
  }
  window.addEventListener('storage', refresh);
  return () => window.removeEventListener('storage', refresh);
}

// The insertion index addresses the list after removing the selection.
// Preserve display order even when rows were selected in reverse order.
export function moveProjects(
  all: readonly string[],
  moving: readonly string[],
  index: number,
) {
  const selected = new Set(moving);
  if (!selected.size || !Number.isInteger(index) || index < 0) return;
  const block = all.filter((id) => selected.has(id));
  const rest = all.filter((id) => !selected.has(id));
  if (block.length !== selected.size || index > rest.length) return;
  const next = [...rest.slice(0, index), ...block, ...rest.slice(index)];
  if (next.every((id, i) => id === all[i])) return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // The order still applies in this window until Studio closes.
  }
  return next;
}

export function useProjectOrder() {
  const [ids, setIds] = useState(readProjectOrder);
  useEffect(() => observeProjectOrder(setIds), []);
  function reorder(
    all: readonly string[],
    moving: readonly string[],
    index: number,
  ) {
    const next = moveProjects(all, moving, index);
    if (next) setIds(next);
  }
  return { ids, reorder };
}
