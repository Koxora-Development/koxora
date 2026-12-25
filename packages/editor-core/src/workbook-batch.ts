import {
  createProject,
  synchronizeIndexes,
  validateProject,
  type Page,
  type Document,
  type Project,
} from '@koxora/project';
import {
  LINK_KEY,
  pageLinks,
  remapConnectionLink,
  remapElementLink,
} from './links';
import { STACK_KEY, readStackOrder } from './stacking';
import { activePageId, selectPage } from './project-view';
import { WorkbookError } from './workbook-error';
import { conflict, copyResources, redirectLinks } from './transfer-tools';
export interface WorkbookBatch {
  kind: 'document' | 'page';
  items: { id: string; title?: string }[];
  operation: 'rename' | 'duplicate' | 'move' | 'delete' | 'paste';
  /** Supply a localized placeholder when moving the final page out of a document. */
  blankPageTitle?: string;
  documentId?: string;
  index?: number;
}
export function title(value: string) {
  const v = value.trim();
  if (
    !v ||
    v.length > 1024 ||
    Array.from(v).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  )
    throw new WorkbookError('invalid');
  return v;
}
export function pageIds(page: Page) {
  return [
    page.id,
    ...page.layers.map((x) => x.id),
    ...page.nodes.map((x) => x.id),
    ...page.connections.map((x) => x.id),
    ...page.relationships.map((x) => x.id),
  ];
}

function clonePage(
  page: Page,
  map: Map<string, string>,
  linkIds: Record<string, string>,
  name?: string,
) {
  if (page.extensions[STACK_KEY] !== undefined && !readStackOrder(page))
    conflict();
  const mapped = (id: string) => map.get(id) ?? id;

  const copy: Page = {
    ...page,
    extensions: {
      ...page.extensions,
      ...(readStackOrder(page)
        ? {
            [STACK_KEY]: {
              version: 1,
              ids: readStackOrder(page)!.map(mapped),
            },
          }
        : {}),
    },
    id: mapped(page.id),
    title: name === undefined ? page.title : title(name),
    layers: page.layers.map((l) => ({
      ...l,
      id: mapped(l.id),
      ...(l.parentId ? { parentId: mapped(l.parentId) } : {}),
    })),
    nodes: page.nodes.map((n) => ({
      ...remapElementLink(n, linkIds),
      id: mapped(n.id),
      layerId: mapped(n.layerId),
      ...(n.styleId ? { styleId: mapped(n.styleId) } : {}),
    })),
    connections: page.connections.map((e) => ({
      ...remapConnectionLink(e, linkIds),
      id: mapped(e.id),
      layerId: mapped(e.layerId),
      ...(e.styleId ? { styleId: mapped(e.styleId) } : {}),
      ...(e.sourceId ? { sourceId: mapped(e.sourceId) } : {}),
      ...(e.targetId ? { targetId: mapped(e.targetId) } : {}),
    })),
    relationships: page.relationships.map((r) => ({
      ...r,
      id: mapped(r.id),
      sourceId: mapped(r.sourceId),
      targetId: mapped(r.targetId),
    })),
  };

  return copy;
}

function insert<T>(list: T[], additions: T[], index = list.length) {
  if (!Number.isSafeInteger(index) || index < 0 || index > list.length)
    throw new WorkbookError('invalid');
  return [...list.slice(0, index), ...additions, ...list.slice(index)];
}

function prepareTarget(project: Project): Project {
  return {
    ...project,
    documents: [...project.documents],
    datasets: [...project.datasets],
    assets: [...project.assets],
    previews: [...project.previews],
    files: { ...project.files },
    manifest: {
      ...project.manifest,
      resources: { ...project.manifest.resources },
    },
    indexes: structuredClone(project.indexes),
  };
}

/** One ID map for the entire selection keeps links between copied pages local. */
export function applyWorkbookBatch(
  original: Project,
  batch: WorkbookBatch,
  makeId: () => string,
  now: string,
  target = original,
): Project {
  const { kind, items, operation } = batch;
  const cross = target !== original;
  if (
    cross &&
    (operation !== 'paste' ||
      target.manifest.projectId === original.manifest.projectId)
  )
    conflict();
  const source = cross ? structuredClone(original) : original;
  const next = prepareTarget(target);
  const whole = kind === 'document';
  const names = new Map(items.map((item) => [item.id, item.title]));
  if (!items.length || items.length !== names.size)
    throw new WorkbookError('invalid');
  const docs = source.documents.filter((d) =>
    whole ? names.has(d.id) : d.pages.some((p) => names.has(p.id)),
  );
  const pages = docs.flatMap((d) =>
    d.pages.filter((p) => whole || names.has(p.id)),
  );
  if ((whole ? docs : pages).length !== items.length)
    throw new WorkbookError('invalid');
  const pageSet = new Set(pages.map((p) => p.id));
  const selected = activePageId(target);
  let focus = selected;
  const ids = new Set(pages.flatMap(pageIds));
  if (whole)
    for (const d of docs) {
      ids.add(d.id);
      for (const style of d.styles) ids.add(style.id);
    }
  if (
    operation !== 'rename' &&
    source.documents.some(
      (d) =>
        d.domainModels.some((m) => m.references.some((id) => ids.has(id))) ||
        (whole && names.has(d.id) && d.domainModels.length),
    )
  )
    conflict();
  if (
    (operation === 'delete' || operation === 'move') &&
    pages.some((p) => p.layers.some((l) => l.locked))
  )
    conflict();

  if (operation === 'rename') {
    const rename = <T extends { id: string }>(item: T) =>
      names.has(item.id)
        ? { ...item, title: title(names.get(item.id) ?? '') }
        : item;
    next.documents = source.documents.map((d) =>
      whole ? rename(d) : { ...d, pages: d.pages.map(rename) },
    );
  } else if (operation === 'delete') {
    // An action can live in another document after its node moved. Remove
    // outgoing actions, but protect every remaining incoming navigation.
    for (const d of source.documents)
      for (const p of d.pages) {
        if (pageSet.has(p.id)) continue;
        for (const link of pageLinks(source, p).values()) {
          if (link.state !== 'ready' || link.target.type === 'url') continue;
          const t = link.target;
          if (t.type === 'project' && t.projectId !== source.manifest.projectId)
            continue;
          if (t.pageId && pageSet.has(t.pageId)) conflict();
        }
      }
    next.documents = source.documents
      .filter((d) => !whole || !names.has(d.id))
      .map((d) => ({
        ...d,
        pages: d.pages.filter((p) => !pageSet.has(p.id)),
        actions: d.actions.filter((a) => !ids.has(a.targetId)),
        animations: d.animations.filter((a) => !ids.has(a.targetId)),
      }));
    if (whole)
      for (const d of docs) {
        // Action ownership may have survived a move to a sibling document.
        for (const owner of next.documents) {
          const remaining = new Set(
            owner.pages.flatMap((p) => p.nodes.map((n) => n.id)),
          );
          owner.actions.push(
            ...d.actions.filter((a) => remaining.has(a.targetId)),
          );
          owner.animations.push(
            ...d.animations.filter((a) => remaining.has(a.targetId)),
          );
        }
        delete next.manifest.resources['documents/' + d.id + '.json'];
        for (const preview of next.previews.filter(
          (p) => p.documentId === d.id,
        )) {
          delete next.manifest.resources[preview.path];
          delete next.files[preview.path];
        }
        next.previews = next.previews.filter((p) => p.documentId !== d.id);
      }
  } else if (operation === 'move') {
    if (whole) {
      next.documents = insert(
        source.documents.filter((d) => !names.has(d.id)),
        docs,
        batch.index,
      );
    } else {
      if (!source.documents.some((d) => d.id === batch.documentId)) conflict();
      next.documents = source.documents.map((d) => {
        const remaining = d.pages.filter((p) => !pageSet.has(p.id));
        if (
          !remaining.length &&
          d.id !== batch.documentId &&
          batch.blankPageTitle
        ) {
          remaining.push(
            createProject(title(batch.blankPageTitle), makeId, now).documents[0]
              .pages[0],
          );
        }
        return {
          ...d,
          pages:
            d.id === batch.documentId
              ? insert(remaining, pages, batch.index)
              : remaining,
        };
      });
    }
  } else {
    if (cross) {
      // Supported local links to pages outside the selection become explicit
      // links back to the original project, never links to unrelated siblings.
      redirectLinks(
        source,
        source.manifest.projectId,
        target.manifest.projectId,
        pageSet,
      );
    }
    const map = new Map([...ids].map((id) => [id, makeId()]));
    const mapped = (id: string) => map.get(id) ?? id;
    const linkIds = Object.fromEntries(map);
    const actions = source.documents.flatMap((d) => d.actions);
    const animations = source.documents.flatMap((d) => d.animations);
    const copy = (p: Page) => {
      const result = clonePage(p, map, linkIds, names.get(p.id));
      const from = original.documents
        .flatMap((d) => d.pages)
        .find((page) => page.id === p.id)!;
      const links = pageLinks(original, from);
      const items = new Map(
        [...result.nodes, ...result.connections].map((item) => [item.id, item]),
      );
      for (const [id, link] of links) {
        if (link.state !== 'ready' || link.target.type !== 'project') continue;
        const t = link.target;
        if (
          t.projectId !== original.manifest.projectId ||
          !t.pageId ||
          !pageSet.has(t.pageId)
        )
          continue;
        const item = items.get(mapped(id))!;
        item.extensions = {
          ...item.extensions,
          [LINK_KEY]: {
            version: 2,
            type: 'project',
            projectId: target.manifest.projectId,
            pageId: mapped(t.pageId),
            ...(t.elementId ? { elementId: mapped(t.elementId) } : {}),
          },
        };
      }
      return result;
    };
    function effects(parent: Document, subset: Page[]) {
      const nodes = new Set(subset.flatMap((p) => p.nodes.map((n) => n.id)));
      for (const a of actions) {
        if (!nodes.has(a.targetId)) continue;
        const params = { ...a.parameters };
        if (a.operation === 'navigate' && typeof params.pageId === 'string') {
          if (cross && !map.has(params.pageId)) conflict();
          params.pageId = mapped(params.pageId);
        }
        if (a.operation === 'expand' && typeof params.nodeId === 'string') {
          if (cross && !map.has(params.nodeId)) conflict();
          params.nodeId = mapped(params.nodeId);
        }
        parent.actions.push({
          ...a,
          id: makeId(),
          targetId: mapped(a.targetId),
          parameters: params,
        });
      }
      for (const a of animations)
        if (nodes.has(a.targetId))
          parent.animations.push({
            ...a,
            id: makeId(),
            targetId: mapped(a.targetId),
          });
    }
    if (
      cross &&
      pages.some((p) =>
        p.relationships.some(
          (r) => !ids.has(r.sourceId) || !ids.has(r.targetId),
        ),
      )
    )
      conflict();
    if (whole) {
      const copies = docs.map((d) => {
        const owner: Document = {
          ...d,
          id: mapped(d.id),
          title: title(names.get(d.id) ?? d.title),
          pages: d.pages.map(copy),
          styles: d.styles.map((s) => ({
            ...s,
            id: mapped(s.id),
            ...(s.parentId ? { parentId: mapped(s.parentId) } : {}),
          })),
          actions: [],
          animations: [],
        };
        effects(owner, d.pages);
        const index = source.indexes.documents.items.find((i) => i.id === d.id);
        if (index) {
          const path = 'documents/' + owner.id + '.json';
          next.indexes.documents.items.push({ ...index, id: owner.id, path });
          const resource = source.manifest.resources[index.path];
          if (resource) next.manifest.resources[path] = resource;
        }
        for (const preview of source.previews.filter(
          (p) => p.documentId === d.id,
        )) {
          const id = makeId(),
            path = 'previews/' + id;
          if (Object.hasOwn(next.files, path) || !source.files[preview.path])
            conflict();
          next.files[path] = source.files[preview.path];
          next.previews.push({ ...preview, id, path, documentId: owner.id });
          const resource = source.manifest.resources[preview.path];
          if (resource) next.manifest.resources[path] = resource;
        }
        return owner;
      });
      next.documents =
        operation === 'duplicate'
          ? source.documents.flatMap((d) =>
              names.has(d.id) ? [d, copies[docs.indexOf(d)]] : [d],
            )
          : insert(next.documents, copies, batch.index);
      if (cross) {
        const resources = {
          ...source,
          documents: [...source.documents, ...copies],
        };
        for (const doc of copies)
          copyResources(resources, next, doc.pages, doc, false);
      }
    } else {
      if (
        operation === 'paste' &&
        !next.documents.some((d) => d.id === batch.documentId)
      )
        conflict();
      next.documents = next.documents.map((d) => {
        const subset =
          operation === 'paste'
            ? d.id === batch.documentId
              ? pages
              : []
            : d.pages.filter((p) => names.has(p.id));
        if (!subset.length) return d;
        const copies = subset.map(copy);
        const owner = {
          ...d,
          pages:
            operation === 'paste'
              ? insert(d.pages, copies, batch.index)
              : d.pages.flatMap((p) =>
                  names.has(p.id) ? [p, copies[subset.indexOf(p)]] : [p],
                ),
          styles: [...d.styles],
          actions: [...d.actions],
          animations: [...d.animations],
        };
        effects(owner, subset);
        if (cross) copyResources(source, next, copies, owner, false);
        return owner;
      });
    }
    focus = mapped(pages[0].id);
  }
  if (!next.documents.length) throw new WorkbookError('lastDocument');
  if (next.documents.some((d) => !d.pages.length))
    throw new WorkbookError('lastPage');
  const parent =
    next.documents.find((d) => d.pages.some((p) => p.id === focus)) ??
    next.documents[0];
  const page = parent.pages.find((p) => p.id === focus) ?? parent.pages[0];
  if (cross)
    next.manifest.requiredFeatures = [
      ...new Set([
        ...target.manifest.requiredFeatures,
        ...source.manifest.requiredFeatures,
      ]),
    ];
  next.manifest.updatedAt = new Date(
    Math.max(Date.parse(now), Date.parse(target.manifest.updatedAt)),
  ).toISOString();
  const result = synchronizeIndexes(selectPage(next, parent.id, page.id));
  try {
    const required = new Set(target.manifest.requiredFeatures);
    validateProject(result, undefined, required);
    result.manifest.requiredFeatures = [...required];
  } catch {
    conflict();
  }
  return result;
}
