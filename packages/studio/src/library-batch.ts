import {
  activePageId,
  applyWorkbookBatch,
  copyTemplateProject,
  renameProject,
  transferToProject,
  WorkbookError,
  type WorkbookBatch,
  type WorkbookCommand,
} from '@koxora/editor-core';
import type { MessageKey } from '@koxora/i18n';
import type { ProjectRepository, ProjectSummary } from '@koxora/persistence';
import { ProjectError, type Project } from '@koxora/project';

export interface LibraryRow {
  id: string;
  kind: 'project' | 'document' | 'page';
  title: string;
  projectId: string;
  parent?: string;
  revision?: string;
  updatedAt?: string;
  original?:
    | Project['documents'][number]
    | Project['documents'][number]['pages'][number];
}
export interface LibrarySnapshot {
  project: Project;
  token: string | null;
}
export interface BatchRequest {
  operation: WorkbookBatch['operation'];
  rows: LibraryRow[];
  sources: LibrarySnapshot[];
  target?: LibrarySnapshot;
  titles: string[];
  documentId?: string;
  index?: number;
}
export interface MoveTarget {
  id: string;
  documentId?: string;
  index?: number;
  revision?: string;
  updatedAt?: string;
}
export interface LibraryDrop {
  rows: LibraryRow[];
  drop: MoveTarget;
}

/** Resolve the exact preview under the navigation lock, before either write. */
export async function resolveDrop(
  { rows, drop }: LibraryDrop,
  load: LibraryActions['load'],
): Promise<BatchRequest> {
  const first = rows[0];
  if (!first || first.kind === 'project') throw new WorkbookError('invalid');
  const source = await load(first.projectId);
  const target = first.projectId === drop.id ? source : await load(drop.id);
  const { project, token } = target;
  if (
    project.manifest.projectId !== drop.id ||
    (drop.revision !== undefined && token !== drop.revision) ||
    (drop.updatedAt !== undefined &&
      project.manifest.updatedAt !== drop.updatedAt)
  )
    throw new ProjectError('conflict');
  let documentId = drop.documentId;
  if (first.kind === 'page' && !documentId) {
    const current = activePageId(project);
    documentId = project.documents.find((d) =>
      d.pages.some((p) => p.id === current),
    )?.id;
    if (!documentId) throw new ProjectError('conflict');
  }
  return {
    operation: 'move',
    rows,
    sources: [source],
    titles: [],
    target: target === source ? undefined : target,
    documentId,
    index: drop.index,
  };
}

export interface LibraryActions {
  locale: string;
  items: ProjectSummary[];
  clipboard: LibraryRow[];
  active?: string;
  locked: boolean;
  busy: boolean;
  error: MessageKey | null;
  draftLocation?: string;
  setClipboard: (rows: LibraryRow[]) => void;
  onDialog: (open: boolean) => void;
  load: (id: string) => Promise<LibrarySnapshot>;
  apply: (request: BatchRequest | LibraryDrop) => Promise<boolean>;
}
// Resolve against the source before the move, including an inactive project.
// The same title can occur twice in one workbook.
export function draftLocation(source: Project, pageId: string | undefined) {
  function label(items: { title: string }[], index: number) {
    const title = items[index].title;
    return items.some((item, i) => i !== index && item.title === title)
      ? title + ' (' + (index + 1) + ')'
      : title;
  }
  for (const [i, doc] of source.documents.entries()) {
    const j = doc.pages.findIndex((page) => page.id === pageId);
    if (j >= 0)
      return [
        source.manifest.title,
        label(source.documents, i),
        label(doc.pages, j),
      ].join(' › ');
  }
}
export const rowKey = (item: LibraryRow) => item.projectId + ':' + item.id;
export function validateSelection(
  rows: LibraryRow[],
  sources: LibrarySnapshot[],
) {
  if (!rows.length || new Set(rows.map(rowKey)).size !== rows.length)
    throw new WorkbookError('invalid');
  for (const row of rows) {
    const snapshot = sources.find(
      (s) => s.project.manifest.projectId === row.projectId,
    );
    if (
      !snapshot ||
      row.kind !== rows[0].kind ||
      (row.kind !== 'project' && sources.length !== 1)
    )
      throw new WorkbookError('invalid');
    const { project, token } = snapshot;
    const item =
      row.kind === 'project'
        ? project.manifest
        : row.kind === 'document'
          ? project.documents.find((d) => d.id === row.id)
          : project.documents
              .find((d) => d.id === row.parent)
              ?.pages.find((p) => p.id === row.id);
    if (
      !item ||
      item.title !== row.title ||
      // Switching pages updates the manifest even if the copied content is identical.
      (row.updatedAt !== undefined &&
        row.updatedAt !== project.manifest.updatedAt &&
        row.original !== item) ||
      (row.revision !== undefined && row.revision !== token)
    )
      throw new ProjectError('conflict');
  }
}

/** All items belong to one homogeneous selection. Active workbook edits
 * use ordinary history, stored workbooks are committed once with CAS. */
export async function applyLibraryBatch(
  request: BatchRequest,
  repository: ProjectRepository,
  active: string | undefined,
  latest: string | null,
  blank: { document: string; page: string },
  callbacks: {
    workbook: (command: WorkbookCommand) => void;
    committed: (project: Project, token: string, reset: boolean) => void;
    deleted: (id: string) => void;
    partial: (done: string[], failed: string[]) => void;
  },
) {
  const { operation, rows, sources, target, titles, documentId, index } =
    request;
  const now = new Date().toISOString(),
    makeId = () => crypto.randomUUID();
  validateSelection(rows, sources);
  const token = (item: LibrarySnapshot) => {
    const value =
      item.project.manifest.projectId === active ? latest : item.token;
    if (!value) throw new ProjectError('conflict');
    return value;
  };
  for (const item of [...sources, ...(target ? [target] : [])])
    await repository.checkRevision(
      item.project.manifest.projectId,
      token(item),
    );
  const kind = rows[0].kind;
  if (kind === 'project') {
    if (operation === 'move') throw new WorkbookError('invalid');
    const changes = sources.map((source, i) => {
      const { project } = source,
        id = project.manifest.projectId;
      const duplicate = operation === 'duplicate' || operation === 'paste';
      const after =
        operation === 'delete' ? null : renameProject(project, titles[i], now);
      return { id, after, source, duplicate };
    });
    const done: string[] = [],
      failed: string[] = [];
    for (const { id, after, source, duplicate } of changes) {
      const label = source.project.manifest.title + ' · ' + id.slice(-8);
      try {
        if (after) {
          if (duplicate) await repository.checkRevision(id, token(source));
          // Avoid keeping a second full set of selected archives in memory.
          const saved = await repository.save(
            duplicate ? copyTemplateProject(after, makeId, now) : after,
            duplicate ? null : token(source),
          );
          if (id === active && !duplicate)
            callbacks.committed(after, saved, false);
        } else {
          await repository.setDeleted(id, token(source), true);
          callbacks.deleted(id);
        }
        done.push(label);
      } catch {
        failed.push(label);
      }
    }
    if (failed.length) callbacks.partial(done, failed);
    return;
  }
  const source = sources[0],
    destination = target ?? source;
  const from = source.project.manifest.projectId,
    to = destination.project.manifest.projectId;
  const batch: WorkbookBatch = {
    kind,
    operation,
    blankPageTitle: operation === 'move' ? blank.page : undefined,
    items: rows.map((row, i) => ({
      id: row.id,
      title:
        operation === 'rename' || operation === 'duplicate'
          ? titles[i]
          : undefined,
    })),
    documentId,
    index,
  };
  if (operation === 'move' && from !== to) {
    let remaining = source.project,
      received = destination.project;
    const chosen = new Set(rows.map((r) => r.id));
    const movingPages: string[] = [];
    const ordered = (
      kind === 'page'
        ? remaining.documents.flatMap((d) => d.pages)
        : remaining.documents
    ).filter((item) => chosen.has(item.id));
    for (const [offset, item] of ordered.entries()) {
      const position = index === undefined ? undefined : index + offset;
      const pages =
        kind === 'page'
          ? [item as Project['documents'][number]['pages'][number]]
          : (item as Project['documents'][number]).pages;
      if (pages.some((p) => p.layers.some((l) => l.locked)))
        throw new WorkbookError('references');
      for (const page of pages) movingPages.push(page.id);
      const moved = transferToProject(
        remaining,
        received,
        kind === 'page'
          ? { kind, id: item.id, documentId: documentId!, index: position }
          : { kind, id: item.id, index: position },
        blank,
        makeId,
        now,
      );
      remaining = moved.source;
      received = moved.destination;
    }
    const saved = await repository.saveTransfer(
      remaining,
      token(source),
      received,
      token(destination),
      movingPages,
    );
    callbacks.committed(received, saved, true);
    return;
  }
  if (to === active) {
    callbacks.workbook({
      type: 'batch',
      batch,
      source: from !== to ? source.project : undefined,
    });
  } else {
    const next = applyWorkbookBatch(
      source.project,
      batch,
      makeId,
      now,
      from === to ? source.project : destination.project,
    );
    await repository.save(next, token(destination));
  }
}
