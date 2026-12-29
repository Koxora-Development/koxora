import { applyEdit } from './editing';
import {
  canonical,
  NETWORK_KEY,
  type Json,
  type NetworkEntry,
  type CableNetwork,
  createProject,
  DEFAULT_LIMITS,
  isId,
  type Layer,
  parseJson,
  ProjectError,
  validateProject,
  type Page,
  type Project,
} from '@koxora/project';
import { applyConnectionCode, connectionCode } from './page-code-connections';
import { applyShapeCode, shapeCode } from './page-code-shapes';
import { activePageId } from './project-view';
import { applyWorkbook } from './workbook';

export const pageCodeBytes = 2 * 1024 * 1024;

export interface PageCode {
  readonly page: Page;
  readonly names: ReadonlyMap<string, string>;
  readonly text: string;
  readonly readOnly: boolean;
}

export type PageCodeCommit = (
  base: PageCode,
  text: string,
  group: string,
) => PageCode;

export class PageCodeError extends Error {
  constructor(
    public readonly path: string,
    public readonly line?: number,
  ) {
    super(path);
  }
}

// Camera changes and saving a new revision do not invalidate a code edit.
export function samePageContent(a: Page, b: Page) {
  return (
    a === b ||
    (a.id === b.id &&
      a.title === b.title &&
      a.layers === b.layers &&
      a.nodes === b.nodes &&
      a.connections === b.connections &&
      a.relationships === b.relationships &&
      a.extensions === b.extensions)
  );
}

type Item = Record<string, unknown>;
function object(item: unknown, path: string): asserts item is Item {
  if (!item || typeof item !== 'object' || Array.isArray(item))
    throw new PageCodeError(path);
}

// These local names are an editing aid only. Neither aliases nor source text
// are written to the project, and the project's real object IDs never change.
function namesFor(page: Page, previous?: PageCode) {
  const prior = previous?.page.id === page.id ? previous.names : undefined;
  const names = new Map<string, string>();
  // Encode the entire UUID. Positional names could silently retarget pasted
  // source after a deletion, reordering or a new editor session. The colon
  // reserves this namespace for existing objects only.
  function add(items: { id: string }[], prefix: string) {
    for (const { id } of items) {
      const known = prior?.get(id);
      if (known) {
        names.set(id, known);
        continue;
      }
      const bytes = id
        .replaceAll('-', '')
        .match(/../g)!
        .map((pair) => Number.parseInt(pair, 16));
      const token = btoa(String.fromCharCode(...bytes))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replace(/=+$/, '');
      names.set(id, prefix + ':' + token);
    }
  }
  add(page.layers, 'l');
  add(page.nodes, 's');
  add(page.connections, 'c');
  return names;
}

function layersOf(page: Page, names: ReadonlyMap<string, string>) {
  return page.layers.map((layer) => ({
    id: names.get(layer.id),
    title: layer.title,
    ...(!layer.visible && { visible: false }),
    ...(layer.locked && { locked: true }),
    ...(layer.parentId && { parent: names.get(layer.parentId) }),
  }));
}

function reference(
  value: unknown,
  names: ReadonlyMap<string, string>,
  path: string,
) {
  const name = typeof value === 'string' && names.get(value);
  if (!name) throw new PageCodeError(path);
  return name;
}

function translateRow(
  row: unknown,
  names: ReadonlyMap<string, string>,
  edge: boolean,
  path: string,
) {
  object(row, path);
  const item: Item = {
    ...row,
    id: reference(row.id, names, path + '.id'),
    layer: reference(row.layer, names, path + '.layer'),
  };
  if (edge)
    for (const key of ['from', 'to']) {
      const end = row[key];
      object(end, path + '.' + key);
      if (Object.hasOwn(end, 'shape'))
        item[key] = {
          ...end,
          shape: reference(end.shape, names, path + '.' + key + '.shape'),
        };
    }
  return item;
}

// Keep physical socket IDs device-local when page aliases are remapped.
// Omission preserves metadata. An explicit null removes it.
function takeNetwork(shapes: Item[], connections: Item[], current?: Page) {
  const old = new Map(
    [...(current?.nodes ?? []), ...(current?.connections ?? [])].map((n) => [
      n.id,
      n.extensions[NETWORK_KEY],
    ]),
  );
  const entries: NetworkEntry[] = [];
  for (const row of [...shapes, ...connections]) {
    if (!Object.hasOwn(row, 'network')) continue;
    const id = row.id as string;
    if (canonical(row.network) !== canonical(old.get(id) ?? null))
      entries.push({ id, value: row.network as Json });
    delete row.network;
  }
  const fresh = new Set(
    connections.slice(current?.connections.length ?? 0).map((e) => e.id),
  );
  const cables = new Map<string, CableNetwork>();
  const profiles = entries.filter((entry) => {
    if (!fresh.has(entry.id)) return true;
    cables.set(entry.id, entry.value as CableNetwork);
    return false;
  });
  return { cables, profiles };
}
function setNetwork(
  project: Project,
  documentId: string,
  pageId: string,
  entries: NetworkEntry[],
  now: string,
) {
  if (!entries.length) return project;
  const base = project.documents
    .find((d) => d.id === documentId)!
    .pages.find((p) => p.id === pageId)!;
  return applyEdit(
    project,
    documentId,
    pageId,
    { type: 'network', entries, base },
    now,
  );
}
function renderCode(page: Page, names: ReadonlyMap<string, string>): PageCode {
  const source = {
    title: page.title,
    layers: layersOf(page, names),
    shapes: shapeCode(page).map((row, i) => ({
      ...translateRow(row, names, false, 'shapes'),
      network: page.nodes[i].extensions[NETWORK_KEY],
    })),
    connections: connectionCode(page).map((row, i) => ({
      ...translateRow(row, names, true, 'connections'),
      network: page.connections[i].extensions[NETWORK_KEY],
    })),
    pageId: page.id,
  };
  // Compact repeated points so handwriting remains navigable in the inspector.
  const text = JSON.stringify(source, null, 2).replace(
    /\{\n +("x": [-+.\de]+),\n +("y": [-+.\de]+)\n +\}/g,
    '{ $1, $2 }',
  );
  return {
    page,
    names,
    text,
    readOnly: new TextEncoder().encode(text).length > pageCodeBytes,
  };
}

export function pageCode(page: Page, previous?: PageCode): PageCode {
  if (previous && samePageContent(previous.page, page)) return previous;
  return renderCode(page, namesFor(page, previous));
}

function parse(text: string) {
  if (text.length > pageCodeBytes) throw new PageCodeError('2 MiB');
  try {
    return parseJson(
      new TextEncoder().encode(text),
      '$',
      { ...DEFAULT_LIMITS, jsonBytes: pageCodeBytes },
      undefined,
      { rejectRoundedNumbers: true },
    );
  } catch (error) {
    if (error instanceof ProjectError && error.reason === 'jsonBytes')
      throw new PageCodeError('2 MiB');
    // Engines report either a line or an offset. Never echo the typed JSON.
    try {
      JSON.parse(text);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      const offset = /position (\d+)/i.exec(msg);
      const line = offset
        ? text.slice(0, Number(offset[1])).split('\n').length
        : Number(/line (\d+)/i.exec(msg)?.[1]);
      throw new PageCodeError('JSON', line || undefined);
    }
    throw new PageCodeError('JSON');
  }
}

export function applyPageCode(
  project: Project,
  documentId: string,
  base: PageCode,
  text: string,
  makeId: () => string,
  now: string,
) {
  const current = project.documents
    .find((d) => d.id === documentId)
    ?.pages.find((p) => p.id === base.page.id);
  if (!current || base.readOnly || !samePageContent(current, base.page))
    throw new ProjectError('conflict');
  const input = parse(text);
  object(input, '$');
  if (
    input.pageId !== current.id ||
    Object.keys(input).some(
      (k) =>
        !['pageId', 'title', 'layers', 'shapes', 'connections'].includes(k),
    )
  )
    throw new PageCodeError('$');
  if (
    !Array.isArray(input.layers) ||
    canonical(input.layers) !== canonical(layersOf(current, base.names))
  )
    throw new PageCodeError('layers');
  const names = new Map(base.names);
  const ids = new Map([...names].map(([id, name]) => [name, id]));
  function rows(
    key: 'shapes' | 'connections',
    value: unknown,
    existing: { id: string }[],
  ) {
    if (
      !Array.isArray(value) ||
      value.length < existing.length ||
      value.length > existing.length + 64
    )
      throw new PageCodeError(key);
    return value.map((row: unknown, i) => {
      const path = key + '[' + i + ']';
      object(row, path);
      const alias = row.id;
      if (typeof alias !== 'string') throw new PageCodeError(path + '.id');
      if (i < existing.length) {
        if (ids.get(alias) !== existing[i].id)
          throw new PageCodeError(path + '.id');
      } else {
        if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/.test(alias) || ids.has(alias))
          throw new PageCodeError(path + '.id');
        const id = makeId();
        ids.set(alias, id);
        names.set(id, alias);
      }
      return translateRow(row, ids, key === 'connections', path);
    });
  }
  const shapes = rows('shapes', input.shapes, current.nodes);
  const connections = rows(
    'connections',
    input.connections,
    current.connections,
  );
  let next = project;
  if (input.title !== current.title) {
    if (typeof input.title !== 'string' || input.title.trim() !== input.title)
      throw new PageCodeError('title');
    try {
      next = applyWorkbook(
        next,
        { type: 'renamePage', pageId: current.id, title: input.title },
        makeId,
        now,
      );
    } catch {
      throw new PageCodeError('title');
    }
  }
  try {
    const wiring = takeNetwork(shapes, connections, current);
    next = applyShapeCode(next, documentId, current.id, shapes, now);
    next = setNetwork(next, documentId, current.id, wiring.profiles, now);
    next = applyConnectionCode(
      next,
      documentId,
      current.id,
      connections,
      now,
      wiring.cables,
    );
    if (wiring.profiles.length) {
      const changed = next.documents
        .find((d) => d.id === documentId)!
        .pages.find((p) => p.id === current.id)!;
      if (changed.nodes.filter((n, i) => n !== current.nodes[i]).length > 64)
        throw new Error('shapes');
      if (
        changed.connections.filter((e, i) => e !== current.connections[i])
          .length > 64
      )
        throw new Error('connections');
    }
    validateProject(next);
  } catch (error) {
    const path =
      error instanceof Error &&
      /^(shapes|connections)(\[\d+\]|\.[a-zA-Z]+)*$/.test(error.message)
        ? error.message
        : '$';
    throw new PageCodeError(path);
  }
  const page = next.documents
    .find((d) => d.id === documentId)!
    .pages.find((p) => p.id === current.id)!;
  const code = renderCode(page, names);
  if (code.readOnly) throw new PageCodeError('2 MiB');
  return { next, code };
}

// A file is a detached copy of the visible source. Never resolve a name in
// the destination project, even when the file came from the active page.
export function importPageCode(
  project: Project,
  documentId: string,
  base: PageCode,
  text: string,
  makeId: () => string,
  now: string,
): Project {
  const parent = project.documents.find((doc) => doc.id === documentId);
  const current = parent?.pages.find((page) => page.id === base.page.id);
  if (
    !parent ||
    !current ||
    activePageId(project) !== current.id ||
    !samePageContent(current, base.page)
  )
    throw new ProjectError('conflict');
  const input = parse(text);
  object(input, '$');
  const { title, layers, shapes, connections } = input;
  if (
    !isId(input.pageId) ||
    typeof title !== 'string' ||
    title.trim() !== title ||
    !title ||
    title.length > 1024 ||
    Object.keys(input).length !== 5 ||
    !Array.isArray(layers) ||
    !layers.length ||
    !Array.isArray(shapes) ||
    !Array.isArray(connections)
  )
    throw new PageCodeError('$');
  // Bound the command work separately from the UTF-8 budget.
  if (layers.length > 256 || shapes.length + connections.length > 1024)
    throw new PageCodeError('layers / shapes / connections');
  const names = new Map<string, string>();
  function declare(items: unknown[], key: string) {
    return items.map((item, index) => {
      const path = key + '[' + index + ']';
      object(item, path);
      if (
        typeof item.id !== 'string' ||
        !/^[a-zA-Z][a-zA-Z0-9_:-]{0,47}$/.test(item.id) ||
        names.has(item.id)
      )
        throw new PageCodeError(path + '.id');
      names.set(item.id, makeId());
      return item;
    });
  }
  const layerRows = declare(layers, 'layers');
  const layerIds = new Map(names);
  const mappedLayers = layerRows.map((row, i): Layer => {
    const path = 'layers[' + i + ']';
    if (
      Object.keys(row).some(
        (key) => !['id', 'title', 'parent', 'visible', 'locked'].includes(key),
      ) ||
      typeof row.title !== 'string' ||
      (row.visible !== undefined && typeof row.visible !== 'boolean') ||
      (row.locked !== undefined && typeof row.locked !== 'boolean')
    )
      throw new PageCodeError(path);
    return {
      id: reference(row.id, layerIds, path),
      title: row.title,
      extensions: {},
      locked: row.locked === true,
      visible: row.visible !== false,
      ...(row.parent !== undefined && {
        parentId: reference(row.parent, layerIds, path + '.parent'),
      }),
    };
  });
  const shapeRows = declare(shapes, 'shapes');
  const edgeRows = declare(connections, 'connections');
  const newShapes = shapeRows.map((row, i) =>
    translateRow(row, names, false, 'shapes[' + i + ']'),
  );
  const newEdges = edgeRows.map((row, i) =>
    translateRow(row, names, true, 'connections[' + i + ']'),
  );
  try {
    let next = applyWorkbook(
      project,
      { type: 'newPage', documentId, title },
      makeId,
      now,
    );
    // Future workspace versions can ignore page selection and still report
    // the original first page. Refuse to replace any existing page's layers.
    const pageId = next.documents.find((doc) => doc.id === documentId)?.pages[
      parent.pages.length
    ]?.id;
    if (!pageId || pageId !== activePageId(next))
      throw new PageCodeError('pageId');
    function withLayers(value: Project, list: Layer[]): Project {
      const result = {
        ...value,
        documents: value.documents.map((doc) =>
          doc.id !== documentId
            ? doc
            : {
                ...doc,
                pages: doc.pages.map((page) =>
                  page.id === pageId ? { ...page, layers: list } : page,
                ),
              },
        ),
      };
      validateProject(result);
      return result;
    }
    // Only the fresh page is writable during reconstruction. Restore the
    // file's visibility and lock flags before recording a single history step.
    next = withLayers(
      next,
      mappedLayers.map((layer) => ({ ...layer, visible: true, locked: false })),
    );
    const wiring = takeNetwork(newShapes, newEdges);
    for (let i = 0; i < newShapes.length; i += 64)
      next = applyShapeCode(
        next,
        documentId,
        pageId,
        newShapes.slice(0, i + 64),
        now,
      );
    next = setNetwork(next, documentId, pageId, wiring.profiles, now);
    for (let i = 0; i < newEdges.length; i += 64)
      next = applyConnectionCode(
        next,
        documentId,
        pageId,
        newEdges.slice(0, i + 64),
        now,
        wiring.cables,
        'import',
      );
    next = withLayers(next, mappedLayers);
    const result = next.documents
      .find((doc) => doc.id === documentId)!
      .pages.find((page) => page.id === pageId)!;
    if (pageCode(result).readOnly) throw new PageCodeError('2 MiB');
    return next;
  } catch (error) {
    if (error instanceof PageCodeError) throw error;
    const path =
      error instanceof Error &&
      /^(shapes|connections)(\[\d+\]|\.[a-zA-Z]+)*$/.test(error.message)
        ? error.message
        : '$';
    throw new PageCodeError(path);
  }
}

// Check portability in a fresh document before opening the save dialog.
// The code view can also display opaque objects that have no insert command.
export function exportPageCode(
  code: PageCode,
  makeId: () => string,
  now: string,
) {
  const isolated = createProject(code.page.title, makeId, now);
  const target = isolated.documents[0];
  importPageCode(
    isolated,
    target.id,
    pageCode(target.pages[0]),
    code.text,
    makeId,
    now,
  );
  return new TextEncoder().encode(code.text);
}
