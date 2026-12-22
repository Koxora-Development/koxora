import { editingShortcut } from './shortcuts';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Dialog, Icon } from '@koxora/ui';
import { translate, type MessageKey } from '@koxora/i18n';
import type { Project } from '@koxora/project';
import type { ProjectSummary, OpenProject } from '@koxora/persistence';
import type { WorkbookCommand } from '@koxora/editor-core';
import { ContextMenu } from './context-menu';
import { menuAnchor, type MenuAnchor } from './menu-anchor';
import {
  TransferDialog,
  type TransferActions,
  type TransferDestination,
} from './transfer-dialog';
import { useLibrarySelection } from './library-selection';
import type { LibraryActions, LibraryRow } from './library-batch';
import { EmptyTrash, type EmptyTrashActions } from './empty-trash';
import './navigator.css';

type Row = LibraryRow & {
  level: number;
  expanded?: boolean;
  dirty?: boolean;
};
// Copies can share every document and page ID. Scope focus, selection and
// disclosure by project while keeping the portable IDs for editor commands.
const keyOf = (row: Row) =>
  row.kind === 'project' ? row.id : row.projectId + ':' + row.id;

type Drop = TransferDestination & {
  key: string;
  edge: 'before' | 'after' | 'inside';
};

type Action =
  | 'rename'
  | 'move'
  | 'deletePage'
  | 'deleteDocument'
  | 'deleteProject'
  | 'newDocument';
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
  onTransferDialog,
  loadBranch,
  loadTarget,
  onTransfer,
  onHistory,
}: TransferActions & {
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
  loadBranch: TransferActions['loadTarget'];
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
  const [transfer, setTransfer] = useState<{
    row: Row & { kind: 'page' | 'document' };
    initial?: TransferDestination;
    origin?: OpenProject;
  } | null>(null);
  function showTransfer(row: Row, initial?: TransferDestination) {
    if (row.kind === 'project') return;
    setMenu(null);
    const origin = inactive(row) ? previews.get(row.projectId) : undefined;
    if (inactive(row) && !origin) return;
    setTransfer({
      row: { ...row, kind: row.kind },
      initial,
      origin: origin ?? undefined,
    });
  }
  const [dialog, setDialog] = useState<{ action: Action; row: Row } | null>(
    null,
  );
  const [name, setName] = useState(''),
    [target, setTarget] = useState(''),
    [position, setPosition] = useState(1);
  const [failed, setFailed] = useState(false),
    [submitting, setSubmitting] = useState(false);
  const [drop, setDrop] = useState<Drop | null>(null);
  const dragged = useRef<Row | null>(null);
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
  const local = [...items];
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
  }, [items, activeId, expanded, loadBranch, previews]);
  useEffect(() => {
    const pending = loading.current;
    return () => pending.clear();
  }, [loadBranch]);
  const [lastActive, setLastActive] = useState(activeId);
  if (lastActive !== activeId) {
    setLastActive(activeId);
    setPreviews(new Map());
  }
  function destination(
    source: Row | null,
    row: Row,
    position: number,
  ): Drop | null {
    if (
      !source ||
      locked ||
      !project ||
      source.kind === 'project' ||
      keyOf(source) === keyOf(row) ||
      (source.projectId === row.projectId && inactive(source))
    )
      return null;
    const id = row.projectId,
      key = keyOf(row);
    if (row.kind === 'project')
      return source.projectId !== id &&
        items.some((p) => p.id === id && p.title !== null) &&
        previews.get(id) !== null
        ? { id, key, edge: 'inside' }
        : null;
    const preview = previews.get(id);
    const target = id === activeId ? project : preview?.project;
    if (!target) return null;
    const token = id === activeId ? undefined : preview?.token;
    if (source.kind === 'page' && row.kind === 'document')
      return { id, key, edge: 'inside', documentId: row.id, token };
    if (source.kind !== row.kind) return null;
    const siblings =
      row.kind === 'document'
        ? target.documents
        : target.documents.find((d) => d.id === row.parent)?.pages;
    if (!siblings) return null;
    const at = siblings.findIndex((s) => s.id === row.id);
    if (at < 0) return null;
    const start =
      source.projectId === id && source.parent === row.parent
        ? siblings.findIndex((s) => s.id === source.id)
        : -1;
    // Dropping on a sibling's centre keeps the original reorder gesture:
    // take its position in either direction. The edges select an exact gap.
    const after =
      start >= 0 && position >= 0.4 && position <= 0.6
        ? start < at
        : position > 0.5;
    let index = at + Number(after);
    if (start >= 0 && start < index) index--;
    return {
      id,
      key,
      index,
      documentId: row.kind === 'page' ? row.parent : undefined,
      edge: after ? 'after' : 'before',
      token,
    };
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
  const selection = useLibrarySelection(rows, libraryActions, () =>
    setPreviews(new Map()),
  );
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
    setTarget(row.parent ?? '');
    setPosition(
      (project?.documents
        .find((d) => d.id === row.parent)
        ?.pages.findIndex((p) => p.id === row.id) ?? 0) + 1,
    );
  }
  function close() {
    setDialog(null);
    setFailed(false);
    const id = dialog?.row.id ?? menu?.row.id ?? pageId;
    setMenu(null);
    if (id) focus(rows.some((r) => r.id === id) ? id : (pageId ?? rows[0]?.id));
  }
  function context(row: Row, anchor: MenuAnchor) {
    // Escape followed by Shift+F10 can arrive before the focus restoration
    // requested by the closing transfer dialog. The new menu owns focus.
    cancelFocus();
    setMenu({ row, anchor });
  }
  function newPage(documentId: string) {
    const doc = project?.documents.find((d) => d.id === documentId);
    if (doc)
      onCommand({
        type: 'newPage',
        documentId,
        title: t('tabs.newPageName', { number: doc.pages.length + 1 }),
      });
    setMenu(null);
  }
  function canMove(row: Row, offset: number) {
    const siblings =
      row.kind === 'document'
        ? project?.documents
        : project?.documents.find((d) => d.id === row.parent)?.pages;
    const index = siblings?.findIndex((item) => item.id === row.id) ?? -1;
    return (
      index >= 0 &&
      index + offset >= 0 &&
      index + offset < (siblings?.length ?? 0)
    );
  }
  function move(row: Row, offset: number) {
    if (!project) return;
    const doc = project.documents.find(
      (d) => d.id === (row.kind === 'document' ? row.id : row.parent),
    );
    if (!doc) return;
    if (row.kind === 'document') {
      const index = project.documents.indexOf(doc) + offset;
      if (index >= 0 && index < project.documents.length)
        onCommand({ type: 'moveDocument', documentId: doc.id, index });
    } else {
      const index = doc.pages.findIndex((p) => p.id === row.id) + offset;
      if (index >= 0 && index < doc.pages.length)
        onCommand({
          type: 'movePage',
          pageId: row.id,
          documentId: doc.id,
          index,
        });
    }
    focus(row.id);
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
    if (
      inactive(row) &&
      (event.key === 'F2' || event.altKey || event.ctrlKey || event.metaKey)
    )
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
    } else if (
      event.altKey &&
      ['ArrowUp', 'ArrowDown'].includes(event.key) &&
      row.kind !== 'project'
    ) {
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
  const moveInvalid =
    dialog?.action === 'move' &&
    target !== dialog.row.parent &&
    project?.documents.find((d) => d.id === dialog.row.parent)?.pages.length ===
      1;
  const dialogBusy =
    locked ||
    (busy && dialog?.row.kind === 'project' && dialog.action !== 'newDocument');
  async function submit() {
    if (!dialog || moveInvalid || dialogBusy) return;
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
        ok = onCommand({ type: 'newDocument', title: name });
      else if (action === 'move')
        ok = onCommand({
          type: 'movePage',
          pageId: row.id,
          documentId: target,
          index: position - 1,
        });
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
              const box = e.currentTarget.getBoundingClientRect();
              const next = destination(
                dragged.current,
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
              e.preventDefault();
              const source = dragged.current;
              dragged.current = null;
              setDrop(null);
              const box = e.currentTarget.getBoundingClientRect();
              const next = destination(
                source,
                row,
                (e.clientY - box.top) / box.height,
              );
              if (!source || !next || !project) return;
              if (source.projectId !== row.projectId) {
                showTransfer(source, next);
                return;
              }
              if (source.kind === 'document' && next.index !== undefined)
                onCommand({
                  type: 'moveDocument',
                  documentId: source.id,
                  index: next.index,
                });
              else if (source.kind === 'page' && next.documentId) {
                const doc = project.documents.find(
                  (d) => d.id === next.documentId,
                );
                if (doc)
                  onCommand({
                    type: 'movePage',
                    pageId: source.id,
                    documentId: doc.id,
                    index:
                      next.index ??
                      doc.pages.length - Number(source.parent === doc.id),
                  });
              }
              focus(source.id);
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
              draggable={row.kind !== 'project' && !locked}
              onDragStart={(e) => {
                dragged.current = row;
                e.dataTransfer.setData('text/plain', row.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragEnd={() => {
                dragged.current = null;
                setDrop(null);
              }}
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
              show('newDocument', row);
              setName(
                t('tabs.newDocumentName', {
                  number: project.documents.length + 1,
                }),
              );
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
              <button role="menuitem" onClick={() => showTransfer(menu.row)}>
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
                  <button
                    role="menuitem"
                    onClick={() =>
                      newPage(
                        menu.row.kind === 'document'
                          ? menu.row.id
                          : menu.row.parent!,
                      )
                    }
                  >
                    {t('tabs.newPage')}
                  </button>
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
                        onClick={() => show('move', menu.row)}
                      >
                        {t('tabs.move')}
                      </button>
                    </>
                  )}
                  <button
                    role="menuitem"
                    onClick={() => showTransfer(menu.row)}
                  >
                    {t('tree.transfer')}
                  </button>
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
        </ContextMenu>
      )}
      {transfer && project && (
        <TransferDialog
          {...transfer}
          source={transfer.origin?.project ?? project}
          items={items}
          busy={busy || locked}
          locale={locale}
          error={error}
          onTransferDialog={onTransferDialog}
          loadTarget={loadTarget}
          onTransfer={async (...args) => {
            const moved = await onTransfer(...args);
            if (moved || transfer.origin) setPreviews(new Map());
            return moved;
          }}
          onClose={() => {
            setTransfer(null);
            focus(keyOf(transfer.row));
          }}
        />
      )}
      {dialog && (
        <Dialog
          title={t(
            dialog.action === 'rename'
              ? 'tabs.rename'
              : dialog.action === 'move'
                ? 'tabs.move'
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
            ) : dialog.action === 'move' ? (
              <>
                <label>
                  {t('tabs.document')}
                  <select
                    value={target}
                    onChange={(e) => {
                      setTarget(e.target.value);
                      setPosition(1);
                    }}
                  >
                    {project?.documents.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t('tabs.position')}
                  <input
                    type="number"
                    min={1}
                    max={
                      (project?.documents.find((d) => d.id === target)?.pages
                        .length ?? 1) + (target === dialog.row.parent ? 0 : 1)
                    }
                    required
                    value={position}
                    onChange={(e) => setPosition(e.target.valueAsNumber)}
                  />
                </label>
                <p className="field-help">{t('tree.sameProject')}</p>
                {moveInvalid && <p role="alert">{t('tabs.error.lastPage')}</p>}
              </>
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
                disabled={submitting || dialogBusy || !!moveInvalid}
              >
                {t(
                  dialog.action.startsWith('delete')
                    ? 'project.confirm'
                    : dialog.action === 'rename'
                      ? 'tabs.rename'
                      : dialog.action === 'move'
                        ? 'tabs.moveConfirm'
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
