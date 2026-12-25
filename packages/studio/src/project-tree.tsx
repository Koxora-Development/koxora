import { editingShortcut } from './shortcuts';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Dialog, Icon } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import type { Project } from '@koxora/project';
import type { ProjectSummary, OpenProject } from '@koxora/persistence';
import type { WorkbookCommand } from '@koxora/editor-core';
import { ContextMenu } from './context-menu';
import { menuAnchor, type MenuAnchor } from './menu-anchor';
import { treeDrop, treeKey as keyOf, type TreeDrop } from './tree-drop';
import { orderedProjects, type useProjectOrder } from './project-order';
import { useLibrarySelection } from './library-selection';
import type { LibraryActions, LibraryRow } from './library-batch';
import { EmptyTrash, type EmptyTrashActions } from './empty-trash';
import './navigator.css';

const dragType = 'application/x-koxora-tree';
const internalDrag = (data: DataTransfer) =>
  data.types.includes(dragType) && !data.types.includes('Files');

type Row = LibraryRow & {
  level: number;
  expanded?: boolean;
  dirty?: boolean;
};
type Action =
  'rename' | 'deletePage' | 'deleteDocument' | 'deleteProject' | 'newDocument';
export type ProjectAction =
  'rename' | 'duplicate' | 'delete' | 'restore' | 'purge';
export function ProjectTree({
  libraryActions,
  emptyTrash,
  project,
  saved,
  pageId,
  items,
  trash,
  busy,
  locked,
  locale,
  error,
  onOpen,
  hasPendingInput,
  onCreate,
  onSelect,
  onCommand,
  onProjectAction,
  onPreparePurge,
  onAddChild,
  order,
  loadBranch,
  branchVersion,
  onHistory,
}: {
  libraryActions: LibraryActions;
  emptyTrash: EmptyTrashActions;
  project: Project | null;
  saved: Project | null;
  pageId: string | null;
  items: ProjectSummary[];
  trash: ProjectSummary[];
  busy: boolean;
  locked: boolean;
  locale: string;
  error: MessageKey | null;
  order: ReturnType<typeof useProjectOrder>;
  onAddChild: (
    row: LibraryRow,
    command: Extract<WorkbookCommand, { type: 'newPage' | 'newDocument' }>,
  ) => Promise<boolean>;
  loadBranch: (id: string) => Promise<OpenProject>;
  branchVersion: number;
  onOpen: (id: string, page?: string) => void;
  hasPendingInput: () => boolean;
  onCreate: () => void;
  onHistory: (direction: 'undo' | 'redo') => boolean;
  onSelect: (documentId: string, pageId: string) => void;
  onCommand: (command: WorkbookCommand) => boolean;
  onProjectAction: (
    action: ProjectAction,
    id: string,
    name?: string,
    expected?: string,
  ) => Promise<boolean>;
  onPreparePurge: (id: string) => Promise<{ token: string; title: string }>;
}) {
  const t = (key: MessageKey, values: Record<string, string | number> = {}) =>
    translate(locale, key, values);
  const root = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [focused, setFocused] = useState<string | null>(pageId);
  const [menu, setMenu] = useState<{ row: Row; anchor: MenuAnchor } | null>(
    null,
  );
  function otherProject(row: Row) {
    return libraryActions.items.find(
      (p) => p.id !== row.projectId && p.title !== null,
    );
  }
  function showTransfer(row: Row) {
    const other = otherProject(row);
    if (!other || row.kind === 'project') return;
    setMenu(null);
    selection.open(
      'move',
      {
        kind: 'project',
        id: other.id,
        projectId: other.id,
        title: other.title!,
      },
      [row],
    );
  }
  const [dialog, setDialog] = useState<{ action: Action; row: Row } | null>(
    null,
  );
  const [name, setName] = useState('');
  const [failed, setFailed] = useState(false),
    [submitting, setSubmitting] = useState(false);
  const [drop, setDrop] = useState<TreeDrop | null>(null);
  const dragged = useRef<{ rows: LibraryRow[]; projects: string[] } | null>(
    null,
  );
  const pendingDrop = useRef<{ rows: LibraryRow[]; drop: TreeDrop } | null>(
    null,
  );
  const trashSummary = useRef<HTMLElement>(null);
  const purgePending = useRef(false);
  const [purgeProject, setPurgeProject] = useState<{
    id: string;
    token: string;
    title: string;
  } | null>(null);
  const [purging, setPurging] = useState(false);
  const [purgeFailed, setPurgeFailed] = useState(false);
  async function preparePurge(item: ProjectSummary) {
    if (
      purgePending.current ||
      busy ||
      locked ||
      item.id === project?.manifest.projectId ||
      !trash.some((entry) => entry.id === item.id)
    )
      return;
    purgePending.current = true;
    setPurging(true);
    setPurgeFailed(false);
    try {
      const snapshot = await onPreparePurge(item.id);
      if (!snapshot.token) {
        setPurgeFailed(true);
        return;
      }
      setPurgeProject({
        id: item.id,
        token: snapshot.token,
        title: snapshot.title,
      });
    } catch {
      setPurgeFailed(true);
    } finally {
      purgePending.current = false;
      setPurging(false);
    }
  }
  async function purge() {
    if (
      !purgeProject ||
      purgePending.current ||
      busy ||
      locked ||
      purgeProject.id === project?.manifest.projectId ||
      !trash.some((item) => item.id === purgeProject.id)
    )
      return;
    purgePending.current = true;
    setPurging(true);
    setPurgeFailed(false);
    try {
      if (
        await onProjectAction(
          'purge',
          purgeProject.id,
          undefined,
          purgeProject.token,
        )
      ) {
        setPurgeProject(null);
        requestAnimationFrame(() => {
          const fallback = root.current?.querySelector<HTMLElement>(
            '[role="treeitem"][tabindex="0"], .navigator-add-project',
          );
          (trashSummary.current ?? fallback)?.focus();
        });
      } else setPurgeFailed(true);
    } catch {
      setPurgeFailed(true);
    } finally {
      purgePending.current = false;
      setPurging(false);
    }
  }
  const branch = `${project?.manifest.projectId ?? ''}:${pageId ?? ''}`;
  const [observedBranch, setObservedBranch] = useState('');
  if (project && branch !== observedBranch) {
    setObservedBranch(branch);
    const doc = project.documents.find((d) =>
      d.pages.some((p) => p.id === pageId),
    );
    setExpanded(
      (old) =>
        new Set([
          ...old,
          project.manifest.projectId,
          ...(doc ? [project.manifest.projectId + ':' + doc.id] : []),
        ]),
    );
    setFocused(pageId ? branch : project.manifest.projectId);
  }
  const local = orderedProjects(items, order.ids);
  if (project && !local.some((p) => p.id === project.manifest.projectId))
    local.unshift({
      id: project.manifest.projectId,
      title: project.manifest.title,
    });
  const activeId = project?.manifest.projectId;
  const inactive = (row: Row) =>
    row.kind !== 'project' && row.projectId !== activeId;
  const [previews, setPreviews] = useState(
    new Map<string, OpenProject | null>(),
  );
  // Keep the exact revision used to preview a drop. Loading another
  // project or opening a document must not restart pending reads.
  const loading = useRef(new Map<string, Promise<OpenProject>>());
  useEffect(() => {
    const ids = new Set(
      items
        .filter(
          (item) =>
            item.title !== null &&
            item.id !== activeId &&
            expanded.has(item.id),
        )
        .map((item) => item.id),
    );
    const pending = loading.current;
    for (const id of pending.keys()) if (!ids.has(id)) pending.delete(id);
    for (const id of ids) {
      if (previews.has(id) || pending.has(id)) continue;
      const request = loadBranch(id);
      pending.set(id, request);
      const complete = (result: OpenProject | null) => {
        if (pending.get(id) !== request) return;
        pending.delete(id);
        setPreviews((old) => new Map(old).set(id, result));
      };
      void request.then(
        (result) =>
          complete(
            result.recovered || result.project.manifest.projectId !== id
              ? null
              : result,
          ),
        () => complete(null),
      );
    }
  }, [items, activeId, expanded, loadBranch, previews, branchVersion]);
  useEffect(() => {
    const pending = loading.current;
    return () => pending.clear();
  }, [loadBranch, branchVersion]);
  // An in-place background save can keep the active project, the page
  // count and even the modification timestamp. Discard its old drop token
  // and any pending read, while preserving the expanded branches.
  const previewKey = (activeId ?? '') + ':' + branchVersion;
  const [lastPreview, setLastPreview] = useState(previewKey);
  if (lastPreview !== previewKey) {
    setLastPreview(previewKey);
    setPreviews(new Map());
  }
  function destination(source: LibraryRow[], row: Row, position: number) {
    if (
      locked ||
      (source[0]?.kind !== 'project' &&
        row.kind === 'project' &&
        row.id !== activeId &&
        (previews.get(row.id) === null ||
          !items.some((p) => p.id === row.id && p.title !== null)))
    )
      return null;
    const value = treeDrop(rows, source, row, position);
    // The active workbook may flush a focused field before the drop commits.
    if (value && value.id === activeId) value.updatedAt = undefined;
    return value;
  }
  const rows: Row[] = local.flatMap((item) => {
    const active = item.id === project?.manifest.projectId;
    const row: Row = {
      kind: 'project',
      projectId: item.id,
      id: item.id,
      title: active
        ? project!.manifest.title
        : (item.title ?? t('project.unreadable')),
      level: 1,
      updatedAt: active ? project?.manifest.updatedAt : item.updatedAt,
      revision: active ? undefined : previews.get(item.id)?.token,
      expanded: item.title !== null && expanded.has(item.id),
      dirty: active && project !== saved,
    };
    const model = active ? project : previews.get(item.id)?.project;
    if (!model || !row.expanded) return [row];
    return [
      row,
      ...model.documents.flatMap((doc, index) => {
        const old = saved?.documents.find((d) => d.id === doc.id);
        const parent: Row = {
          kind: 'document',
          projectId: item.id,
          id: doc.id,
          title: doc.title,
          parent: item.id,
          level: 2,
          original: active ? doc : undefined,
          updatedAt: model.manifest.updatedAt,
          revision: active ? undefined : previews.get(item.id)?.token,
          expanded: expanded.has(item.id + ':' + doc.id),
          dirty:
            active &&
            (old?.title !== doc.title ||
              saved?.documents[index]?.id !== doc.id),
        };
        return [
          parent,
          ...(parent.expanded
            ? doc.pages.map((page, index): Row => ({
                kind: 'page',
                projectId: item.id,
                id: page.id,
                title: page.title,
                parent: doc.id,
                level: 3,
                original: active ? page : undefined,
                updatedAt: model.manifest.updatedAt,
                revision: active ? undefined : previews.get(item.id)?.token,
                dirty:
                  active &&
                  (old?.pages[index]?.id !== page.id ||
                    (old?.pages.find((p) => p.id === page.id) !== page &&
                      JSON.stringify(
                        old?.pages.find((p) => p.id === page.id),
                      ) !== JSON.stringify(page))),
              }))
            : []),
        ];
      }),
    ];
  });
  const duplicateNames = new Set<string>();
  const seenNames = new Set<string>();
  const nameKey = (row: Row) =>
    row.kind === 'project'
      ? row.title
      : row.parent + ':' + row.projectId + ':' + row.title;
  for (const row of rows) {
    const name = nameKey(row);
    if (seenNames.has(name)) duplicateNames.add(name);
    seenNames.add(name);
  }
  const suffix = (row: Row) =>
    duplicateNames.has(nameKey(row)) ? ' · ' + row.id.slice(-8) : '';
  const displayName = (row: Row) => row.title + suffix(row);
  const pendingFocus = useRef<number | null>(null);
  function cancelFocus() {
    if (pendingFocus.current !== null)
      cancelAnimationFrame(pendingFocus.current);
    pendingFocus.current = null;
  }
  const focus = (raw: string) => {
    const id = rows.some((row) => keyOf(row) === raw)
      ? raw
      : activeId + ':' + raw;
    cancelFocus();
    setFocused(id);
    pendingFocus.current = requestAnimationFrame(() => {
      pendingFocus.current = null;
      if (document.activeElement?.closest('dialog[open], [role="menu"]'))
        return;
      (
        root.current?.querySelector<HTMLElement>(
          '[data-tree-key="' + CSS.escape(id) + '"]',
        ) ??
        root.current?.querySelector<HTMLElement>(
          '[role=treeitem][aria-selected=true]',
        ) ??
        root.current?.querySelector<HTMLButtonElement>('button')
      )?.focus();
    });
  };
  const selection = useLibrarySelection(
    rows,
    libraryActions,
    () => setPreviews(new Map()),
    (row) => focus(keyOf(row)),
  );
  function toggle(row: Row, open = !row.expanded) {
    if (row.kind === 'project' && !open) {
      setPreviews((previous) => {
        const next = new Map(previous);
        next.delete(keyOf(row));
        return next;
      });
    }
    setExpanded((old) => {
      const next = new Set(old);
      if (open) next.add(keyOf(row));
      else next.delete(keyOf(row));
      return next;
    });
  }
  function show(action: Action, row: Row) {
    setMenu(null);
    setDialog({ action, row });
    setName(row.title);
    setFailed(false);
  }
  function close() {
    setDialog(null);
    setFailed(false);
    const row = dialog?.row ?? menu?.row;
    setMenu(null);
    if (row) focus(keyOf(row));
  }
  function context(row: Row, anchor: MenuAnchor) {
    // Escape followed by Shift+F10 can arrive before the focus restoration
    // requested by the closing transfer dialog. The new menu owns focus.
    cancelFocus();
    setMenu({ row, anchor });
  }
  function model(id: string) {
    return id === activeId ? project : previews.get(id)?.project;
  }
  function newDocument(row: Row) {
    show('newDocument', row);
    const count =
      model(row.id)?.documents.length ??
      items.find((p) => p.id === row.id)?.documents ??
      0;
    setName(t('tabs.newDocumentName', { number: count + 1 }));
  }
  function newPage(documentId: string, row?: Row) {
    const doc = (row ? model(row.projectId) : project)?.documents.find(
      (d) => d.id === documentId,
    );
    if (doc) {
      const command = {
        type: 'newPage' as const,
        documentId,
        title: t('tabs.newPageName', { number: doc.pages.length + 1 }),
      };
      if (row) void onAddChild(row, command);
      else onCommand(command);
    }
    setMenu(null);
  }
  const restoreFocus = useRef<string | null>(null);
  useEffect(() => {
    const key = restoreFocus.current;
    if (key && rows.some((row) => keyOf(row) === key)) {
      restoreFocus.current = null;
      focus(key);
    }
  });
  function dragRows() {
    const source = dragged.current;
    if (
      !source ||
      local.length !== source.projects.length ||
      local.some((item, index) => item.id !== source.projects[index])
    )
      return [];
    return source.rows;
  }
  function finishDrag() {
    dragged.current = null;
    setDrop(null);
  }
  function commitMove(moving: LibraryRow[], next: TreeDrop) {
    const first = moving[0];
    if (first.kind === 'project') {
      if (next.index === undefined) return;
      order.reorder(
        local.map((p) => p.id),
        moving.map((r) => r.id),
        next.index,
      );
      selection.clear();
      focus(first.id);
      return;
    }
    if (busy) {
      pendingDrop.current = { rows: moving, drop: next };
      return;
    }
    void libraryActions.apply({ rows: moving, drop: next }).then((ok) => {
      if (!ok) {
        setPreviews(new Map());
        return;
      }
      selection.clear();
      if (first.projectId === next.id) restoreFocus.current = keyOf(first);
      setPreviews(new Map());
      setExpanded((old) => {
        const expanded = new Set(old).add(next.id);
        if (next.documentId) expanded.add(next.id + ':' + next.documentId);
        return expanded;
      });
    });
  }
  // An autosave already in progress may finish between dragstart and drop.
  useEffect(() => {
    if (busy || !pendingDrop.current) return;
    const pending = pendingDrop.current;
    pendingDrop.current = null;
    if (!locked && !error) commitMove(pending.rows, pending.drop);
  });
  function adjacent(row: Row, offset: number) {
    const siblings = rows.filter(
      (r) =>
        r.kind === row.kind &&
        (row.kind === 'project' ||
          (r.projectId === row.projectId && r.parent === row.parent)),
    );
    const at = siblings.findIndex((r) => keyOf(r) === keyOf(row));
    return at < 0 ? undefined : siblings[at + offset];
  }
  function canMove(row: Row, offset: number) {
    return !!adjacent(row, offset);
  }
  function move(row: Row, offset: number) {
    const sibling = adjacent(row, offset);
    const next = sibling && destination([row], sibling, offset < 0 ? 0 : 1);
    if (next) commitMove([row], next);
    setMenu(null);
  }
  function key(event: KeyboardEvent<HTMLButtonElement>, row: Row) {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (selection.keyboard(event, row)) return;
    if (
      event.shiftKey &&
      !event.altKey &&
      ['ArrowUp', 'ArrowDown'].includes(event.key)
    ) {
      event.preventDefault();
      const siblings = rows.filter(
        (s) =>
          s.kind === row.kind &&
          (s.kind === 'project' || s.projectId === row.projectId),
      );
      const target =
        siblings[siblings.indexOf(row) + (event.key === 'ArrowUp' ? -1 : 1)];
      if (target) {
        selection.toggle(target, true, row);
        focus(keyOf(target));
      }
      return;
    }
    if (
      locked &&
      (event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        ![
          'ArrowRight',
          'ArrowLeft',
          'ArrowUp',
          'ArrowDown',
          'Home',
          'End',
        ].includes(event.key))
    )
      return;
    if (inactive(row) && (event.key === 'F2' || event.ctrlKey || event.metaKey))
      return;
    const edit = editingShortcut(event.nativeEvent);
    if (edit === 'undo' || edit === 'redo') {
      event.preventDefault();
      event.stopPropagation();
      if (row.projectId === activeId) onHistory(edit);
    } else if (
      event.ctrlKey ||
      event.metaKey ||
      (event.altKey && !['ArrowUp', 'ArrowDown'].includes(event.key))
    ) {
      return;
    } else if (event.key === 'F2') {
      event.preventDefault();
      show('rename', row);
    } else if (
      event.key === 'ContextMenu' ||
      (event.shiftKey && event.key === 'F10')
    ) {
      event.preventDefault();
      context(row, menuAnchor(event.currentTarget));
    } else if (event.altKey && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      move(row, event.key === 'ArrowUp' ? -1 : 1);
    } else if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const index = rows.indexOf(row);
      focus(
        keyOf(
          rows[
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? rows.length - 1
                : Math.max(
                    0,
                    Math.min(
                      rows.length - 1,
                      index + (event.key === 'ArrowUp' ? -1 : 1),
                    ),
                  )
          ],
        ),
      );
    } else if (event.key === 'ArrowRight' && row.kind !== 'page') {
      event.preventDefault();
      if (!row.expanded) toggle(row, true);
      else {
        const next = rows[rows.indexOf(row) + 1];
        if (next?.level === row.level + 1) focus(keyOf(next));
      }
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (row.expanded) toggle(row, false);
      else if (row.parent)
        focus(
          row.kind === 'page' ? row.projectId + ':' + row.parent : row.parent,
        );
    }
  }
  const dialogBusy =
    locked ||
    (busy && dialog?.row.kind === 'project' && dialog.row.id !== activeId);
  async function submit() {
    if (!dialog || dialogBusy) return;
    const { action, row } = dialog;
    setSubmitting(true);
    let ok: boolean;
    try {
      if (action === 'rename')
        ok =
          row.kind === 'project'
            ? await onProjectAction('rename', row.id, name)
            : onCommand(
                row.kind === 'document'
                  ? { type: 'renameDocument', documentId: row.id, title: name }
                  : { type: 'renamePage', pageId: row.id, title: name },
              );
      else if (action === 'newDocument')
        ok = await onAddChild(row, { type: 'newDocument', title: name });
      else if (action === 'deletePage')
        ok = onCommand({ type: 'deletePage', pageId: row.id });
      else if (action === 'deleteDocument')
        ok = onCommand({ type: 'deleteDocument', documentId: row.id });
      else ok = await onProjectAction('delete', row.id);
      if (ok) close();
      else setFailed(true);
    } finally {
      setSubmitting(false);
    }
  }
  return (
    <div className="project-tree-panel studio-navigator" ref={root}>
      <div className="tree-heading">
        <strong>
          <Icon name="layers" />
          {t('tree.heading')}
        </strong>
        <button
          className="button compact navigator-add-project"
          title={t('tree.newProject')}
          disabled={busy}
          onClick={onCreate}
          aria-label={t('tree.newProject')}
        >
          <Icon name="plus" />
        </button>
      </div>
      {selection.toolbar}
      {selection.dialog}
      <div
        role="tree"
        aria-multiselectable="true"
        aria-label={t('tree.heading')}
        className="project-tree"
        aria-busy={busy}
      >
        {rows.map((row) => (
          <div
            key={keyOf(row)}
            role="none"
            className="tree-row"
            data-kind={row.kind}
            data-batch={selection.chosen(row)}
            data-project-id={row.projectId}
            data-drop={drop?.key === keyOf(row) ? drop.edge : undefined}
            data-current={
              row.projectId === activeId &&
              (row.id === pageId || row.kind === 'project')
                ? 'true'
                : undefined
            }
            style={{ paddingInlineStart: (row.level - 1) * 14 }}
            onDragOver={(e) => {
              if (!internalDrag(e.dataTransfer)) return;
              const box = e.currentTarget.getBoundingClientRect();
              const next = destination(
                dragRows(),
                row,
                (e.clientY - box.top) / box.height,
              );
              setDrop(next);
              if (next) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
              }
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                setDrop(null);
            }}
            onDrop={(e) => {
              if (!internalDrag(e.dataTransfer)) return;
              e.preventDefault();
              const source = dragRows();
              const box = e.currentTarget.getBoundingClientRect();
              const next = destination(
                source,
                row,
                (e.clientY - box.top) / box.height,
              );
              finishDrag();
              if (next) commitMove(source, next);
            }}
          >
            {selection.checkbox(row)}
            {row.kind === 'project' && (
              <button
                type="button"
                className="tree-disclosure"
                tabIndex={-1}
                aria-label={displayName(row)}
                aria-expanded={row.expanded}
                disabled={
                  !local.some(
                    (item) => item.id === row.id && item.title !== null,
                  )
                }
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => toggle(row)}
              >
                <span
                  className={
                    row.expanded
                      ? 'navigator-chevron expanded'
                      : 'navigator-chevron'
                  }
                />
              </button>
            )}
            <button
              type="button"
              role="treeitem"
              className={`tree-item ${!inactive(row) && row.id === pageId ? 'active' : ''}`}
              data-tree-id={inactive(row) ? keyOf(row) : row.id}
              data-tree-key={keyOf(row)}
              data-page-id={
                !inactive(row) && row.kind === 'page' ? row.id : undefined
              }
              aria-label={displayName(row)}
              aria-level={row.level}
              aria-expanded={row.expanded}
              aria-selected={
                selection.selected.length
                  ? selection.chosen(row)
                  : !inactive(row) && row.id === pageId
              }
              title={`${displayName(row)}${row.dirty ? ` · ${t('project.unsaved')}` : ''}`}
              aria-disabled={
                locked ||
                (busy &&
                  row.kind === 'project' &&
                  row.id !== project?.manifest.projectId)
              }
              tabIndex={
                keyOf(row) ===
                (rows.some((r) => keyOf(r) === focused)
                  ? focused
                  : keyOf(rows[0]))
                  ? 0
                  : -1
              }
              draggable={!locked}
              onDragStart={(e) => {
                dragged.current = {
                  rows: selection.chosen(row) ? selection.selected : [row],
                  projects: local.map((item) => item.id),
                };
                e.dataTransfer.setData(dragType, 'move');
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragEnd={finishDrag}
              onPointerDown={(event) => {
                // Only preserve canvas focus for unfinished input. Suppressing
                // every pointerdown would also suppress the native drag.
                if (
                  row.kind === 'document' &&
                  document.activeElement?.closest('.interactive-canvas') &&
                  hasPendingInput()
                )
                  event.preventDefault();
              }}
              onFocus={() => setFocused(keyOf(row))}
              onKeyDown={(e) => key(e, row)}
              onClick={(event) => {
                if (event.ctrlKey || event.metaKey || event.shiftKey) {
                  selection.toggle(row, event.shiftKey);
                  return;
                }
                if (row.kind === 'document') return toggle(row);
                if (locked || (busy && row.projectId !== activeId)) return;
                if (row.kind === 'project') onOpen(row.id);
                else if (inactive(row)) onOpen(row.projectId, row.id);
                else onSelect(row.parent!, row.id);
              }}
              onDoubleClick={(event) => {
                if (event.ctrlKey || event.metaKey || event.shiftKey) return;
                if (!locked && !inactive(row)) show('rename', row);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                if (!locked) context(row, menuAnchor(e.currentTarget, e));
              }}
            >
              {row.kind !== 'project' && (
                <span aria-hidden="true" className="tree-disclosure">
                  {row.kind === 'document' && (
                    <span
                      className={
                        row.expanded
                          ? 'navigator-chevron expanded'
                          : 'navigator-chevron'
                      }
                    />
                  )}
                </span>
              )}
              <span aria-hidden="true" className="navigator-kind">
                <Icon
                  name={
                    row.kind === 'project'
                      ? 'layers'
                      : row.kind === 'document'
                        ? 'grid'
                        : 'file'
                  }
                />
              </span>
              <span dir="auto" className="tree-name">
                {row.title}
              </span>
              {suffix(row) && (
                <bdi className="tree-suffix" aria-hidden="true">
                  {suffix(row)}
                </bdi>
              )}
              {row.kind === 'project' &&
                row.expanded &&
                row.id !== activeId &&
                !previews.get(row.id) && (
                  <span role="status">
                    {t(
                      previews.has(row.id)
                        ? 'project.unreadable'
                        : 'operation.loading',
                    )}
                  </span>
                )}
              {row.dirty && (
                <span className="tree-dirty" aria-hidden="true">
                  •
                </span>
              )}
            </button>
            <button
              className="tree-actions"
              aria-disabled={locked}
              aria-label={t(`tree.${row.kind}Actions`, { name: row.title })}
              onClick={(e) => {
                if (!locked) context(row, menuAnchor(e.currentTarget));
              }}
            >
              <span aria-hidden="true" className="navigator-more">
                <i />
                <i />
                <i />
              </span>
            </button>
          </div>
        ))}
      </div>
      {project && (
        <div className="tree-create">
          <button
            className="button compact"
            disabled={locked}
            onClick={() => {
              const row = rows.find(
                (r) => r.id === project.manifest.projectId,
              )!;
              newDocument(row);
            }}
          >
            <Icon name="plus" />
            {t('tabs.newDocument')}
          </button>
          <button
            className="button compact"
            disabled={locked}
            onClick={() =>
              newPage(
                project.documents.find((d) =>
                  d.pages.some((p) => p.id === pageId),
                )?.id ?? project.documents[0].id,
              )
            }
          >
            <Icon name="plus" />
            {t('tabs.newPage')}
          </button>
        </div>
      )}
      {!!trash.length && (
        <details className="project-trash">
          <summary
            ref={trashSummary}
            aria-label={t('tree.trash', { count: trash.length })}
          >
            <Icon name="trash" />
            {t('tree.trash', { count: trash.length })}
          </summary>
          <EmptyTrash
            actions={emptyTrash}
            locale={locale}
            disabled={busy || locked || purging}
          />
          {trash.map((item) => (
            <div key={item.id} className="navigator-trash-entry">
              <span aria-hidden="true" className="navigator-trash-icon">
                <Icon name="file" />
              </span>
              <span
                dir="auto"
                className="navigator-trash-name"
                title={item.title ?? t('project.unreadable')}
              >
                {item.title}
              </span>
              <button
                className="button compact"
                disabled={busy || purging}
                title={t('tree.restore')}
                aria-label={`${t('tree.restore')}: ${item.title ?? t('project.unreadable')}`}
                onClick={() => void onProjectAction('restore', item.id)}
              >
                <Icon name="refresh" />
              </button>
              {item.id !== project?.manifest.projectId && (
                <button
                  type="button"
                  className="button compact navigator-trash-purge"
                  disabled={busy || locked || purging}
                  title={t('tree.purge')}
                  aria-label={t('tree.purgeProjectAction', {
                    name: item.title ?? t('project.unreadable'),
                  })}
                  onClick={() => void preparePurge(item)}
                >
                  <Icon name="trash" />
                </button>
              )}
            </div>
          ))}
        </details>
      )}
      {purgeFailed && !purgeProject && (
        <p role="alert">{t(error ?? 'tabs.error.invalid')}</p>
      )}
      {purgeProject && (
        <Dialog
          title={t('tree.purgeProject')}
          className="navigator-purge-dialog"
          onCancel={() => {
            if (!purgePending.current) setPurgeProject(null);
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void purge();
            }}
            aria-busy={purging}
          >
            <p>
              {t('tree.purgeProjectWarning', {
                name: purgeProject.title ?? t('project.unreadable'),
              })}
            </p>
            {purgeFailed && (
              <p role="alert">{t(error ?? 'tabs.error.invalid')}</p>
            )}
            <div className="dialog-actions">
              <button
                type="button"
                className="button"
                autoFocus
                disabled={purging}
                onClick={() => {
                  if (!purgePending.current) setPurgeProject(null);
                }}
              >
                {t('project.cancel')}
              </button>
              <button
                type="submit"
                className="button navigator-confirm-purge"
                disabled={busy || locked || purging}
              >
                {t('tree.purge')}
              </button>
            </div>
          </form>
        </Dialog>
      )}
      {menu && (
        <ContextMenu
          anchor={menu.anchor}
          label={t(`tree.${menu.row.kind}Actions`, { name: menu.row.title })}
          onClose={() => setMenu(null)}
        >
          {menu.row.kind === 'project' && (
            <button
              role="menuitem"
              disabled={busy && menu.row.id !== activeId}
              onClick={() => newDocument(menu.row)}
            >
              {t('tabs.newDocument')}
            </button>
          )}
          {menu.row.kind === 'document' && (
            <button
              role="menuitem"
              disabled={busy && inactive(menu.row)}
              onClick={() => newPage(menu.row.id, menu.row)}
            >
              {t('tabs.newPage')}
            </button>
          )}
          {inactive(menu.row) ? (
            <>
              <button
                role="menuitem"
                disabled={busy}
                onClick={() => {
                  selection.open('duplicate', undefined, [menu.row]);
                  setMenu(null);
                }}
              >
                {t('tabs.duplicate')}
              </button>
              <button
                role="menuitem"
                disabled={busy || !otherProject(menu.row)}
                onClick={() => showTransfer(menu.row)}
              >
                {t('tree.transfer')}
              </button>
            </>
          ) : (
            <>
              <button role="menuitem" onClick={() => show('rename', menu.row)}>
                {t('tabs.rename')}
              </button>
              {menu.row.kind === 'project' ? (
                <>
                  <button
                    role="menuitem"
                    disabled={
                      busy && menu.row.id !== project?.manifest.projectId
                    }
                    onClick={() => {
                      onOpen(menu.row.id);
                      setMenu(null);
                    }}
                  >
                    {t('project.open')}
                  </button>
                  <button
                    role="menuitem"
                    disabled={busy}
                    onClick={() => {
                      void onProjectAction('duplicate', menu.row.id);
                      setMenu(null);
                    }}
                  >
                    {t('tabs.duplicate')}
                  </button>
                  <button
                    role="menuitem"
                    disabled={busy}
                    onClick={() => show('deleteProject', menu.row)}
                  >
                    {t('tree.deleteProject')}
                  </button>
                </>
              ) : (
                <>
                  {menu.row.kind === 'page' && (
                    <button
                      role="menuitem"
                      onClick={() => newPage(menu.row.parent!, menu.row)}
                    >
                      {t('tabs.newPage')}
                    </button>
                  )}
                  {menu.row.kind === 'document' && (
                    <button
                      role="menuitem"
                      onClick={() => {
                        onCommand({
                          type: 'duplicateDocument',
                          documentId: menu.row.id,
                          title: t('tabs.copyName', { name: menu.row.title }),
                        });
                        setMenu(null);
                      }}
                    >
                      {t('tabs.duplicate')}
                    </button>
                  )}
                  {menu.row.kind === 'page' && (
                    <>
                      <button
                        role="menuitem"
                        onClick={() => {
                          onCommand({
                            type: 'duplicatePage',
                            pageId: menu.row.id,
                            title: t('tabs.copyName', { name: menu.row.title }),
                          });
                          setMenu(null);
                        }}
                      >
                        {t('tabs.duplicate')}
                      </button>
                      <button
                        role="menuitem"
                        disabled={busy}
                        onClick={() => {
                          setMenu(null);
                          selection.open('move', menu.row, [menu.row]);
                        }}
                      >
                        {t('tabs.move')}
                      </button>
                    </>
                  )}
                  <button
                    role="menuitem"
                    disabled={busy || !otherProject(menu.row)}
                    onClick={() => showTransfer(menu.row)}
                  >
                    {t('tree.transfer')}
                  </button>
                  <button
                    role="menuitem"
                    onClick={() =>
                      show(
                        menu.row.kind === 'page'
                          ? 'deletePage'
                          : 'deleteDocument',
                        menu.row,
                      )
                    }
                  >
                    {t(
                      menu.row.kind === 'page'
                        ? 'tabs.delete'
                        : 'tree.deleteDocument',
                    )}
                  </button>
                </>
              )}
            </>
          )}
          <button
            role="menuitem"
            onClick={() => {
              selection.copy(
                selection.chosen(menu.row) ? selection.selected : [menu.row],
              );
              setMenu(null);
            }}
          >
            {t('tree.copy')}
          </button>
          {libraryActions.clipboard.length > 0 && (
            <button
              role="menuitem"
              disabled={busy}
              onClick={() => {
                selection.open('paste', menu.row);
                setMenu(null);
              }}
            >
              {t('tree.paste')}
            </button>
          )}
          <button
            role="menuitem"
            disabled={!canMove(menu.row, -1)}
            onClick={() => move(menu.row, -1)}
          >
            {t('tree.moveUp')}
          </button>
          <button
            role="menuitem"
            disabled={!canMove(menu.row, 1)}
            onClick={() => move(menu.row, 1)}
          >
            {t('tree.moveDown')}
          </button>
        </ContextMenu>
      )}
      {dialog && (
        <Dialog
          title={t(
            dialog.action === 'rename'
              ? 'tabs.rename'
              : dialog.action === 'newDocument'
                ? 'tabs.newDocument'
                : dialog.action === 'deletePage'
                  ? 'tabs.delete'
                  : dialog.action === 'deleteDocument'
                    ? 'tree.deleteDocument'
                    : 'tree.deleteProject',
          )}
          onCancel={() => {
            if (!submitting) close();
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {dialog.action.startsWith('delete') ? (
              <p>
                {t(
                  dialog.action === 'deleteProject'
                    ? 'tree.deleteProjectWarning'
                    : dialog.action === 'deleteDocument'
                      ? 'tree.deleteDocumentWarning'
                      : 'tabs.deleteWarning',
                )}
              </p>
            ) : (
              <label>
                {t('tabs.name')}
                <input
                  autoFocus
                  required
                  maxLength={1024}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            {failed && <p role="alert">{t(error ?? 'tabs.error.invalid')}</p>}
            <div className="dialog-actions">
              <button
                type="button"
                className="button"
                disabled={submitting}
                onClick={close}
              >
                {t('project.cancel')}
              </button>
              <button
                className="button primary"
                disabled={submitting || dialogBusy}
              >
                {t(
                  dialog.action.startsWith('delete')
                    ? 'project.confirm'
                    : dialog.action === 'rename'
                      ? 'tabs.rename'
                      : 'tabs.newDocument',
                )}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
