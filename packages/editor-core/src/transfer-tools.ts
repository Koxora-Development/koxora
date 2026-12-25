import type {
  Project,
  Page,
  Node,
  Connection,
  Document,
  Style,
} from '@koxora/project';
import { LINK_KEY, pageLinks, preserveLinkAction } from './links';
import { readDatasetTransformRecipe } from './dataset-transform-recipe';
import { WorkbookError } from './workbook-error';

export function conflict(): never {
  throw new WorkbookError('references');
}

// Only change supported targets in the two participating projects. The working
// copies are private to this operation, so no intermediate state reaches history.
export function redirectLinks(
  project: Project,
  from: string,
  to: string,
  moving: Set<string>,
) {
  const pages = project.documents.flatMap((d) => d.pages);
  const links = pageLinks(project, {
    nodes: pages.flatMap((p) => p.nodes),
    connections: pages.flatMap((p) => p.connections),
  });
  const actions = new Map(
    project.documents
      .flatMap((d) => d.actions)
      .filter((a) => a.operation === 'navigate')
      .map((a) => [a.targetId, a]),
  );
  const replaced = new Set<string>();
  function redirect(item: Node | Connection, moved: boolean) {
    const link = links.get(item.id);
    if (link?.state !== 'ready') return;
    const target = link.target;
    if (target.type === 'url' || !target.pageId) return;
    const pointsToMovedPage = moving.has(target.pageId);
    if (target.type === 'project') {
      if (target.projectId !== from || !pointsToMovedPage) return;
    } else if (
      project.manifest.projectId !== from ||
      moved === pointsToMovedPage
    )
      return;
    const action = actions.get(item.id);
    if (action) {
      preserveLinkAction(item.extensions, action);
      replaced.add(action.id);
    }
    item.extensions[LINK_KEY] = {
      version: 2,
      type: 'project',
      projectId: pointsToMovedPage ? to : from,
      pageId: target.pageId,
      ...('elementId' in target && target.elementId
        ? { elementId: target.elementId }
        : {}),
    };
  }
  for (const page of pages) {
    const moved = moving.has(page.id);
    for (const item of [...page.nodes, ...page.connections])
      redirect(item, moved);
  }
  for (const doc of project.documents)
    doc.actions = doc.actions.filter((a) => !replaced.has(a.id));
}

export function copyResources(
  source: Project,
  destination: Project,
  pages: Page[],
  owner: Document,
  whole: boolean,
) {
  const nodes = pages.flatMap((p) => p.nodes);
  const datasets = new Set(
    nodes.flatMap((n) => n.dataBindings.map((b) => b.datasetId)),
  );
  const assets = new Set(nodes.flatMap((n) => n.assetIds));
  const targets = new Set(nodes.map((n) => n.id));
  for (const a of owner.actions) {
    if (
      targets.has(a.targetId) &&
      a.operation === 'filter' &&
      typeof a.parameters.datasetId === 'string'
    )
      datasets.add(a.parameters.datasetId);
  }
  // Keep the source snapshots needed to reapply a recognized transform.
  const available = new Map(source.datasets.map((d) => [d.id, d]));
  for (const id of datasets) {
    const data = available.get(id);
    if (!data) conflict();
    const transform = readDatasetTransformRecipe(data);
    if (transform && available.has(transform.sourceDatasetId))
      datasets.add(transform.sourceDatasetId);
  }
  const styles = new Map<string, Style>();
  for (const container of [...source.documents, ...source.themes])
    for (const style of container.styles) styles.set(style.id, style);
  const existing = new Map(
    [...destination.documents, ...destination.themes]
      .flatMap((d) => d.styles)
      .map((style) => [style.id, style]),
  );
  const needed = new Set<string>();
  for (const item of [...nodes, ...pages.flatMap((p) => p.connections)])
    if (item.styleId) needed.add(item.styleId);
  // A referenced style may inherit from another style.
  for (const id of needed) {
    const style = styles.get(id);
    if (!style) conflict();
    if (style.parentId) needed.add(style.parentId);
    const old = existing.get(id);
    if (!old) owner.styles.push(style);
    else if (JSON.stringify(old) !== JSON.stringify(style)) conflict();
  }

  function indexEntry(
    collection: 'documents' | 'datasets' | 'previews' | 'assets',
    id: string,
  ) {
    const entry = source.indexes[collection].items.find((i) => i.id === id);
    if (
      !entry ||
      destination.indexes[collection].items.some((i) => i.id === id)
    )
      conflict();
    destination.indexes[collection].items.push(entry);
    const resource = source.manifest.resources[entry.path];
    if (resource && !Object.hasOwn(destination.manifest.resources, entry.path))
      destination.manifest.resources[entry.path] = resource;
    return entry.path;
  }
  for (const dataset of source.datasets) {
    if (!datasets.has(dataset.id)) continue;
    const old = destination.datasets.find((d) => d.id === dataset.id);
    if (old) {
      if (JSON.stringify(old) !== JSON.stringify(dataset)) conflict();
      continue;
    }
    indexEntry('datasets', dataset.id);
    destination.datasets.push(dataset);
  }
  for (const asset of source.assets) {
    if (!assets.has(asset.id)) continue;
    const old = destination.assets.find((a) => a.id === asset.id);
    if (old) {
      if (JSON.stringify(old) !== JSON.stringify(asset)) conflict();
      continue;
    }
    indexEntry('assets', asset.id);
    destination.assets.push(asset);
    copyFile(asset.path);
  }
  function copyFile(path: string) {
    const bytes = source.files[path];
    if (!bytes) conflict();
    if (Object.hasOwn(destination.files, path)) {
      const current = destination.files[path];
      if (
        current.length !== bytes.length ||
        !current.every((byte, i) => bytes[i] === byte)
      )
        conflict();
    } else destination.files[path] = bytes;
  }
  if (whole) {
    const path = indexEntry('documents', owner.id);
    delete source.manifest.resources[path];
    const previews = source.previews.filter(
      (item) => item.documentId === owner.id,
    );
    source.previews = source.previews.filter(
      (item) => item.documentId !== owner.id,
    );
    const retained = new Set(
      [...source.assets, ...source.previews].map((a) => a.path),
    );
    for (const preview of previews) {
      indexEntry('previews', preview.id);
      destination.previews.push(preview);
      copyFile(preview.path);
    }
    for (const preview of previews)
      if (!retained.has(preview.path)) {
        delete source.files[preview.path];
        delete source.manifest.resources[preview.path];
      }
  }
}
