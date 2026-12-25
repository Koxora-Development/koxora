import { pageLinks } from './links';
import {
  createProject,
  synchronizeIndexes,
  validateProject,
  type Project,
} from '@koxora/project';
import { EditError } from './editing';
import { WorkbookError } from './workbook-error';
import {
  applyWorkbookBatch,
  type WorkbookBatch,
  pageIds,
  title,
} from './workbook-batch';
import { selectPage, activePageId } from './project-view';

export type WorkbookCommand =
  | { type: 'batch'; batch: WorkbookBatch; source?: Project }
  | { type: 'duplicateDocument'; documentId: string; title: string }
  | { type: 'newPage'; documentId: string; title: string }
  | { type: 'newDocument'; title: string }
  | { type: 'renameDocument'; documentId: string; title: string }
  | { type: 'moveDocument'; documentId: string; index: number }
  | { type: 'deleteDocument'; documentId: string }
  | { type: 'renamePage'; pageId: string; title: string }
  | { type: 'duplicatePage'; pageId: string; title: string }
  | { type: 'deletePage'; pageId: string }
  | { type: 'movePage'; pageId: string; documentId: string; index: number };
export { WorkbookError } from './workbook-error';
/** Page operations retain stable IDs. A duplicate remaps known identities, never arbitrary opaque JSON. */
export function applyWorkbook(
  project: Project,
  command: WorkbookCommand,
  makeId: () => string,
  now: string,
): Project {
  if (command.type === 'batch')
    return applyWorkbookBatch(
      command.source ?? project,
      command.batch,
      makeId,
      now,
      project,
    );
  if (
    command.type === 'duplicateDocument' ||
    command.type === 'duplicatePage'
  ) {
    const doc = command.type === 'duplicateDocument';
    const id = doc ? command.documentId : command.pageId;
    return applyWorkbookBatch(
      project,
      {
        kind: doc ? 'document' : 'page',
        items: [{ id, title: command.title }],
        operation: 'duplicate',
      },
      makeId,
      now,
    );
  }
  let documents = project.documents;
  let selected: { documentId: string; pageId: string } | undefined;
  if (command.type === 'newDocument') {
    const doc = createProject(title(command.title), makeId, now).documents[0];
    documents = [...documents, doc];
    selected = { documentId: doc.id, pageId: doc.pages[0].id };
  } else if (command.type === 'newPage') {
    const doc = documents.find((d) => d.id === command.documentId);
    if (!doc) throw new WorkbookError('invalid');
    const page = createProject(title(command.title), makeId, now).documents[0]
      .pages[0];
    documents = documents.map((d) =>
      d === doc ? { ...d, pages: [...d.pages, page] } : d,
    );
    selected = { documentId: doc.id, pageId: page.id };
  } else if (command.type === 'renameDocument') {
    if (!documents.some((d) => d.id === command.documentId))
      throw new WorkbookError('invalid');
    documents = documents.map((d) =>
      d.id === command.documentId ? { ...d, title: title(command.title) } : d,
    );
  } else if (command.type === 'moveDocument') {
    const doc = documents.find((d) => d.id === command.documentId);
    if (
      !doc ||
      !Number.isInteger(command.index) ||
      command.index < 0 ||
      command.index >= documents.length
    )
      throw new WorkbookError('invalid');
    documents = documents.filter((d) => d !== doc);
    documents.splice(command.index, 0, doc);
  } else if (command.type === 'deleteDocument') {
    return applyWorkbookBatch(
      project,
      {
        kind: 'document',
        operation: 'delete',
        items: [{ id: command.documentId }],
      },
      makeId,
      now,
    );
  } else {
    const source = documents.find((d) =>
      d.pages.some((p) => p.id === command.pageId),
    );
    const page = source?.pages.find((p) => p.id === command.pageId);
    if (!source || !page) throw new WorkbookError('invalid');
    const ids = new Set(pageIds(page));
    if (command.type === 'renamePage') {
      documents = documents.map((d) =>
        d !== source
          ? d
          : {
              ...d,
              pages: d.pages.map((p) =>
                p === page ? { ...p, title: title(command.title) } : p,
              ),
            },
      );
    } else if (command.type === 'deletePage') {
      if (source.pages.length === 1) throw new WorkbookError('lastPage');
      // Protect declared semantic references, actions, animations and cross-page relationships.
      if (
        documents.some(
          (d) =>
            d.domainModels.some((m) =>
              m.references.some((id) => ids.has(id)),
            ) ||
            d.actions.some(
              (a) =>
                ids.has(a.targetId) ||
                Object.values(a.parameters).some(
                  (v) => typeof v === 'string' && ids.has(v),
                ),
            ) ||
            d.animations.some((a) => ids.has(a.targetId)) ||
            d.pages.some(
              (p) =>
                p !== page &&
                p.relationships.some(
                  (r) => ids.has(r.sourceId) || ids.has(r.targetId),
                ),
            ),
        )
      )
        throw new WorkbookError('references');
      if (page.layers.some((l) => l.locked))
        throw new WorkbookError('references');
      for (const p of documents.flatMap((d) => d.pages)) {
        if (p.id === page.id) continue;
        for (const link of pageLinks(project, p).values()) {
          if (link.state !== 'ready' || link.target.type === 'url') continue;
          if (
            link.target.type === 'project' &&
            link.target.projectId !== project.manifest.projectId
          )
            continue;
          if (link.target.pageId === page.id)
            throw new WorkbookError('references');
        }
      }
      documents = documents.map((d) =>
        d !== source ? d : { ...d, pages: d.pages.filter((p) => p !== page) },
      );
      const index = source.pages.indexOf(page);
      if (page.id === activePageId(project))
        selected = {
          documentId: source.id,
          pageId: source.pages[index ? index - 1 : 1].id,
        };
    } else {
      const target = documents.find((d) => d.id === command.documentId);
      if (
        !target ||
        !Number.isInteger(command.index) ||
        command.index < 0 ||
        command.index > target.pages.length
      )
        throw new WorkbookError('invalid');
      if (target !== source && source.pages.length === 1)
        throw new WorkbookError('lastPage');
      if (
        target !== source &&
        documents.some((d) =>
          d.domainModels.some((m) => m.references.some((id) => ids.has(id))),
        )
      )
        throw new WorkbookError('references');
      documents = documents.map((d) => {
        if (d !== source && d !== target) return d;
        const pages = d.pages.filter((p) => p !== page);
        if (d === target)
          pages.splice(Math.min(command.index, pages.length), 0, page);
        return { ...d, pages };
      });
      // Action/animation ownership is retained: v1 targets are project-scoped.
      selected = { documentId: target.id, pageId: page.id };
    }
  }
  if (JSON.stringify(documents) === JSON.stringify(project.documents))
    return project;
  let next = synchronizeIndexes({
    ...project,
    documents,
    manifest: {
      ...project.manifest,
      updatedAt: new Date(
        Math.max(Date.parse(now), Date.parse(project.manifest.updatedAt)),
      ).toISOString(),
    },
  });
  if (selected) next = selectPage(next, selected.documentId, selected.pageId);
  try {
    validateProject(next);
  } catch (error) {
    if (error instanceof EditError) throw error;
    throw new WorkbookError('references');
  }
  return next;
}
