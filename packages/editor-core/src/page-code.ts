import {
  canonical,
  DEFAULT_LIMITS,
  parseJson,
  ProjectError,
  validateProject,
  type Page,
  type Project,
} from '@koxora/project';
import { applyConnectionCode, connectionCode } from './page-code-connections';
import { applyShapeCode, shapeCode } from './page-code-shapes';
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

function renderCode(page: Page, names: ReadonlyMap<string, string>): PageCode {
  const source = {
    title: page.title,
    layers: layersOf(page, names),
    shapes: shapeCode(page).map((row) =>
      translateRow(row, names, false, 'shapes'),
    ),
    connections: connectionCode(page).map((row) =>
      translateRow(row, names, true, 'connections'),
    ),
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
    next = applyShapeCode(next, documentId, current.id, shapes, now);
    next = applyConnectionCode(next, documentId, current.id, connections, now);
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
