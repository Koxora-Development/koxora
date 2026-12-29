import {
  ARTWORK_KEY,
  MANAGED_ARTWORK_KEY,
  ProjectError,
  synchronizeIndexes,
  validateProject,
  type Project,
  type Collection,
  type Index,
  type Resource,
} from '@koxora/project';
import { WorkbookError } from './workbook-error';

const collections = ['documents', 'previews', 'datasets', 'assets'] as const;

/** Stage only the draw.io converter's self-contained, managed artwork.
 * The destination owns existing copies, including any extra metadata.
 * A failed save must leave both the project and the preview reusable. */
export function stagePageArtwork(before: Project, source: Project) {
  validateProject(source);
  const pages = source.documents[0].pages;
  const used = new Set<string>();
  for (const page of pages)
    for (const node of page.nodes) {
      if (!node.assetIds.length) continue;
      if (!node.extensions[ARTWORK_KEY]) throw new ProjectError('invalid');
      used.add(node.assetIds[0]);
    }
  if (
    source.assets.length !== used.size ||
    new Set(source.assets.map((item) => item.path)).size !== used.size ||
    Object.keys(source.files).length !== used.size
  )
    throw new ProjectError('invalid');
  if (!used.size) return { base: before, pages };

  const assets = [...before.assets];
  const files = { ...before.files };
  const remap = new Map<string, string>();
  for (const asset of source.assets) {
    if (!used.has(asset.id) || asset.extensions[MANAGED_ARTWORK_KEY] !== 1)
      throw new ProjectError('invalid');
    const data = source.files[asset.path];
    if (Object.hasOwn(files, asset.path)) {
      const current = assets.find(
        (item) =>
          item.path === asset.path && item.mediaType === asset.mediaType,
      );
      const bytes = files[asset.path];
      if (
        !current ||
        data.length !== bytes.length ||
        !data.every((byte, i) => bytes[i] === byte)
      )
        throw new ProjectError('conflict');
      remap.set(asset.id, current.id);
    } else {
      assets.push(asset);
      files[asset.path] = data;
    }
  }
  return {
    base: synchronizeIndexes({ ...before, assets, files }),
    pages: !remap.size
      ? pages
      : pages.map((page) => ({
          ...page,
          nodes: page.nodes.map((node) => {
            const existing = remap.get(node.assetIds[0]);
            return existing ? { ...node, assetIds: [existing] } : node;
          }),
        })),
  };
}
interface Membership {
  indexes: Partial<Record<Collection, Index['items']>>;
  datasets: Project['datasets'];
  assets: Project['assets'];
  previews: Project['previews'];
  files: Record<string, Uint8Array>;
  resources: Record<string, Resource>;
}

/** Document deltas already carry pages and styles. Retain only added or
 * removed index metadata, dependencies and binaries for a workbook change. */
function difference(a: Project, b: Project): Membership {
  const indexes: Membership['indexes'] = {};
  const ids = new Set<string>();
  const resources: Membership['resources'] = {};
  for (const name of collections) {
    const others = new Set(b[name].map((item) => item.id));
    const extra = a.indexes[name].items.filter((item) => !others.has(item.id));
    if (!extra.length) continue;
    indexes[name] = extra;
    for (const { id, path } of extra) {
      ids.add(id);
      if (a.manifest.resources[path] && !b.manifest.resources[path])
        resources[path] = a.manifest.resources[path];
    }
  }
  return {
    indexes,
    resources,
    datasets: a.datasets.filter((x) => ids.has(x.id)),
    assets: a.assets.filter((x) => ids.has(x.id)),
    previews: a.previews.filter((x) => ids.has(x.id)),
    files: Object.fromEntries(
      Object.entries(a.files).filter(([path]) => !Object.hasOwn(b.files, path)),
    ),
  };
}
export function workbookResources(before: Project, after: Project) {
  const added = difference(after, before),
    removed = difference(before, after);
  const bytes = [added, removed].reduce(
    (sum, { files, ...json }) =>
      sum +
      JSON.stringify(json).length * 2 +
      Object.values(files).reduce((n, b) => n + b.byteLength, 0),
    0,
  );
  return { added, removed, bytes };
}

export function restoreWorkbookResources(
  project: Project,
  delta: ReturnType<typeof workbookResources>,
  undo: boolean,
) {
  const add = undo ? delta.removed : delta.added,
    remove = undo ? delta.added : delta.removed;
  const indexes = { ...project.indexes },
    files = { ...project.files },
    resources = { ...project.manifest.resources };
  const ids = new Set<string>();
  for (const name of collections) {
    for (const { id } of remove.indexes[name] ?? []) ids.add(id);
    const index = indexes[name];
    indexes[name] = {
      ...index,
      items: [
        ...index.items.filter((item) => !ids.has(item.id)),
        ...(add.indexes[name] ?? []),
      ],
    };
  }
  for (const [path, data] of Object.entries(remove.files)) {
    if (files[path] !== data) throw new WorkbookError('invalid');
    delete files[path];
  }
  for (const [path, data] of Object.entries(add.files)) {
    if (Object.hasOwn(files, path)) throw new WorkbookError('invalid');
    files[path] = data;
  }
  for (const path in remove.resources) delete resources[path];
  return synchronizeIndexes({
    ...project,
    indexes,
    files,
    manifest: {
      ...project.manifest,
      resources: { ...resources, ...add.resources },
    },
    assets: [...project.assets.filter((x) => !ids.has(x.id)), ...add.assets],
    datasets: [
      ...project.datasets.filter((x) => !ids.has(x.id)),
      ...add.datasets,
    ],
    previews: [
      ...project.previews.filter((x) => !ids.has(x.id)),
      ...add.previews,
    ],
  });
}
