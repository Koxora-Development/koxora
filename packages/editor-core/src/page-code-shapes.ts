import {
  BRUSH_KEY,
  canonical,
  isId,
  isTextRegions,
  MAX_FREEHAND_POINTS,
  type Brush,
  type Json,
  type Node,
  type Page,
  type Project,
  type TextRegions,
} from '@koxora/project';
import { applyEdit, assertEditableElement, type EditCommand } from './editing';
import { readFreehand, type StrokePoint } from './freehand';
import { isDrawing, LINE_KEY, MIN_SIZE } from './interaction';
import { codeText, readCodeText } from './page-code-text';
import { readRichText } from './rich-text';
import {
  appearanceResolver,
  DEFAULT_APPEARANCE,
  ELEMENT_KEY,
  initialShapeExtensions,
  isShapeKind,
  jsonObject,
  layerStates,
  readAppearance,
  shapeCenter,
  supportsDeviceStyle,
  supportsLabelPosition,
  type Appearance,
  type Geometry,
} from './shapes';
import { defaultTextRegions, readTextRegions } from './text-regions';

type Row = Record<string, unknown>;

function check(ok: unknown, path: string): asserts ok {
  if (!ok) throw new Error(path);
}

function object(value: unknown, path: string): asserts value is Row {
  check(value && typeof value === 'object' && !Array.isArray(value), path);
}

function supported(kind: string, key: string) {
  if (key === 'deviceStyle') return supportsDeviceStyle(kind);
  if (key === 'labelPosition') return supportsLabelPosition(kind);
  if (key === 'stroke' || key === 'strokeWidth') return kind !== 'text';
  if (key === 'fill' || key === 'cornerRadius')
    return kind !== 'text' && kind !== 'freehand' && !isDrawing(kind);
  return Object.hasOwn(DEFAULT_APPEARANCE, key);
}

// Only local overrides are source fields. Theme inheritance, links, opaque
// properties and resource references remain owned by the native object.
function localStyle(node: Node) {
  const extension = jsonObject(node.extensions[ELEMENT_KEY]);
  const values = extension.version === 1 ? jsonObject(extension.style) : {};
  const known = readAppearance(values);
  return Object.fromEntries(
    Object.entries(known).filter(
      ([key, value]) => supported(node.kind, key) && values[key] === value,
    ),
  );
}

// While typing, the inspector retains the original shorthand. A native
// insert can materialize defaults that were never present in that text.
function initialStyle(kind: string): Row {
  if (kind === 'freehand')
    return {
      stroke: DEFAULT_APPEARANCE.stroke,
      strokeWidth: DEFAULT_APPEARANCE.strokeWidth,
    };
  if (!isShapeKind(kind)) return {};
  return jsonObject(
    jsonObject(initialShapeExtensions(kind)[ELEMENT_KEY]).style,
  );
}

function readStyle(
  value: unknown,
  kind: string,
  node: Node | undefined,
  path: string,
) {
  const fields = value === undefined ? {} : value;
  object(fields, path);
  const result = readAppearance(fields as Record<string, Json>);
  if (node) {
    const raw = jsonObject(jsonObject(node.extensions[ELEMENT_KEY]).style);
    const current = localStyle(node);
    const defaults = initialStyle(kind);
    for (const key of Object.keys(current))
      check(
        Object.hasOwn(fields, key) || current[key] === defaults[key],
        path + '.' + key,
      );
    // Unknown or unsupported paint data is invisible to this projection.
    // Do not let a new override silently replace a hidden value.
    for (const key of Object.keys(fields))
      check(!Object.hasOwn(raw, key) || Object.hasOwn(current, key), path);
  }
  for (const [key, v] of Object.entries(fields))
    check(
      supported(kind, key) && result[key as keyof Appearance] === v,
      path + '.' + key,
    );
  return fields as Partial<Appearance>;
}

const regionKeys = {
  container: ['version', 'type', 'title', 'titleRichText'],
  table: [
    'version',
    'type',
    'cells',
    'headerRow',
    'cellRichText',
    'merges',
    'columnWidths',
    'rowHeights',
    'formulas',
  ],
};

function projectRegions(node: Node) {
  const regions = readTextRegions(node);
  return regions
    ? Object.fromEntries(
        Object.entries(regions).filter(([k]) =>
          regionKeys[regions.type].includes(k),
        ),
      )
    : undefined;
}

function readRegions(
  raw: unknown,
  node: Node | undefined,
  kind: string,
  path: string,
): TextRegions | undefined {
  const previous = node && projectRegions(node);
  if (raw === undefined) {
    if (previous)
      check(
        canonical(previous) ===
          canonical(defaultTextRegions({ kind, extensions: {} })),
        path,
      );
    return;
  }
  check(
    isTextRegions(raw, kind) &&
      Object.keys(raw).every((key) => regionKeys[raw.type].includes(key)),
    path,
  );
  if (!previous) return raw;
  for (const key of Object.keys(previous))
    check(Object.hasOwn(raw, key), path + '.' + key);
  if (canonical(previous) === canonical(raw)) return;
  // Changing the grid can remove cells or rewrite formulas. Leave structural
  // edits to the table tools and allow cell values and dimensions here.
  const table = node && readTextRegions(node);
  if (table?.type === 'table' && raw.type === 'table') {
    check(
      table.cells.length === raw.cells.length &&
        table.cells[0].length === raw.cells[0].length,
      path + '.cells',
    );
    check(
      canonical(table.merges ?? []) === canonical(raw.merges ?? []),
      path + '.merges',
    );
    check(
      Boolean(table.formulas) === Boolean(raw.formulas),
      path + '.formulas',
    );
    table.cellRichText?.forEach((row, i) =>
      row.forEach((value, j) => {
        if (value) check(raw.cellRichText?.[i][j], path + '.cellRichText');
      }),
    );
  }
  return raw;
}

function geometry(
  row: Row,
  previous: Node | undefined,
  drawing: boolean,
  path: string,
): Geometry {
  const { x, y, width, height, rotation = 0, flipX, flipY } = row;
  for (const [k, v] of Object.entries({ x, y, width, height, rotation }))
    check(
      typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e12,
      path + '.' + k,
    );
  if (
    width !== previous?.geometry.width ||
    height !== previous?.geometry.height
  ) {
    check(typeof width === 'number' && width >= MIN_SIZE, path + '.width');
    check(
      typeof height === 'number' && height >= (drawing ? 1 : MIN_SIZE),
      path + '.height',
    );
  }
  check(flipX === undefined || typeof flipX === 'boolean', path + '.flipX');
  check(flipY === undefined || typeof flipY === 'boolean', path + '.flipY');
  return {
    x,
    y,
    width,
    height,
    rotation,
    ...(flipX !== undefined && { flipX }),
    ...(flipY !== undefined && { flipY }),
  } as Geometry;
}

function stroke(row: Row, previous: Node | undefined, path: string) {
  const { points, brush } = row;
  check(
    brush === undefined || brush === 'pressure' || brush === 'tilt',
    path + '.brush',
  );
  if (previous)
    check(
      brush === jsonObject(previous.extensions[BRUSH_KEY]).brush,
      path + '.brush',
    );
  check(
    Array.isArray(points) &&
      points.length &&
      points.length <= MAX_FREEHAND_POINTS,
    path + '.points',
  );
  const samples = points.map((point: unknown, i): StrokePoint => {
    const key = path + '.points[' + i + ']';
    object(point, key);
    check(
      Object.keys(point).every((k) => ['x', 'y', 'width', 'start'].includes(k)),
      key,
    );
    const { x, y, width, start } = point;
    check(typeof x === 'number' && x >= 0 && x <= 1, key + '.x');
    check(typeof y === 'number' && y >= 0 && y <= 1, key + '.y');
    check(start === undefined || (i > 0 && start === true), key + '.start');
    check(
      brush
        ? typeof width === 'number' && width >= 0.1 && width <= 1
        : width === undefined,
      key + '.width',
    );
    return {
      x,
      y,
      ...(typeof width === 'number' && { width }),
      ...(start && { start }),
    };
  });
  return { points: samples, brush: brush as Brush | undefined };
}

function projectShape(node: Node): Row {
  const { id, kind, layerId, geometry: g } = node;
  const { x, y, width, height, rotation, flipX, flipY } = g;
  const regions = projectRegions(node);
  const line = jsonObject(node.extensions[LINE_KEY]);
  const points = kind === 'freehand' && readFreehand(node);
  const brush = jsonObject(node.extensions[BRUSH_KEY]).brush;
  return {
    id,
    layer: layerId,
    kind,
    x,
    y,
    width,
    height,
    rotation,
    ...(typeof flipX === 'boolean' && { flipX }),
    ...(typeof flipY === 'boolean' && { flipY }),
    ...((kind !== 'table' || !regions) && codeText(node)),
    ...(regions && { regions }),
    ...(points && { points, ...(brush && { brush }) }),
    ...(isDrawing(kind) && {
      startArrow: line.startArrow === true,
      endArrow:
        typeof line.endArrow === 'boolean' ? line.endArrow : kind === 'arrow',
    }),
    style: localStyle(node),
  };
}

export function shapeCode(page: Page): unknown[] {
  return page.nodes.map(projectShape);
}

const fields = [
  'id',
  'layer',
  'kind',
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'flipX',
  'flipY',
  'style',
  'text',
  'richText',
  'regions',
];

export function applyShapeCode(
  project: Project,
  documentId: string,
  pageId: string,
  rows: unknown[],
  now: string,
): Project {
  const page = project.documents
    .find((d) => d.id === documentId)
    ?.pages.find((p) => p.id === pageId);
  check(
    page &&
      Array.isArray(rows) &&
      rows.length >= page.nodes.length &&
      rows.length <= page.nodes.length + 64,
    'shapes',
  );
  const layers = layerStates(page.layers);
  const appearance = appearanceResolver([
    ...project.themes.flatMap((t) => t.styles),
    ...project.documents.flatMap((d) => d.styles),
  ]);
  let next = project;
  let changes = 0;
  for (const [i, row] of rows.entries()) {
    const path = 'shapes[' + i + ']';
    object(row, path);
    const old = page.nodes[i];
    const previous = old && projectShape(old);
    try {
      const source = canonical(row);
      if (previous && canonical(previous) === source) continue;
    } catch {
      throw new Error(path);
    }
    const {
      id,
      kind,
      layer,
      startArrow = false,
      endArrow = kind === 'arrow',
    } = row;
    check(isId(id) && (!old || old.id === id), path + '.id');
    check(
      isId(layer) &&
        (!old || old.layerId === layer) &&
        layers.get(layer)?.editable,
      path + '.layer',
    );
    check(
      typeof kind === 'string' && (!old || old.kind === kind),
      path + '.kind',
    );
    if (old) {
      try {
        assertEditableElement(old);
      } catch {
        throw new Error(path);
      }
    }
    const drawing = isDrawing(kind);
    for (const k of Object.keys(row))
      check(
        fields.includes(k) ||
          (kind === 'freehand' && ['points', 'brush'].includes(k)) ||
          (drawing && ['startArrow', 'endArrow'].includes(k)),
        path + '.' + k,
      );
    if (drawing) {
      for (const [key, flag] of Object.entries({ startArrow, endArrow }))
        check(
          typeof flag === 'boolean' &&
            (!previous || Object.hasOwn(row, key) || previous[key] === flag),
          path + '.' + key,
        );
    }
    const arrows = drawing
      ? {
          startArrow: startArrow as boolean,
          endArrow: endArrow as boolean,
        }
      : {};
    const g = geometry(row, old, drawing, path);
    if (old) {
      for (const key of ['flipX', 'flipY', 'rotation'])
        check(
          old.geometry[key] === undefined ||
            row[key] !== undefined ||
            !old.geometry[key],
          path + '.' + key,
        );
    }
    const overrides = readStyle(row.style, kind, old, path + '.style');
    const regions = readRegions(row.regions, old, kind, path + '.regions');
    if (kind === 'table')
      check(
        row.text === undefined && row.richText === undefined,
        path + '.regions',
      );
    const label =
      kind === 'table'
        ? {
            text: typeof old?.content.text === 'string' ? old.content.text : '',
          }
        : readCodeText(old, row, path);
    const ink = kind === 'freehand' ? stroke(row, old, path) : null;
    let edited = false;
    const edit = (command: EditCommand) => {
      if (!edited) check(++changes <= 64, path);
      edited = true;
      try {
        next = applyEdit(next, documentId, pageId, command, now);
      } catch {
        throw new Error(path);
      }
    };
    if (!old) {
      if (ink) {
        edit({
          type: 'freehand',
          id,
          layerId: layer,
          brush: ink.brush,
          stroke: overrides.stroke ?? DEFAULT_APPEARANCE.stroke,
          strokeWidth: overrides.strokeWidth ?? DEFAULT_APPEARANCE.strokeWidth,
          points: ink.points.map((p) => ({
            ...p,
            x: g.x + p.x * g.width,
            y: g.y + p.y * g.height,
          })),
        });
      } else {
        // UML palette commands insert a native table. Accept the persisted
        // kind and its regions so a later edit cannot replace the table.
        check(
          isShapeKind(kind) && kind !== 'uml-class' && kind !== 'uml-object',
          path + '.kind',
        );
        edit({
          type: 'insert',
          id,
          layerId: layer,
          kind,
          geometry: g,
          position: shapeCenter(g),
          snap: false,
          text: label.text,
          ...arrows,
        });
      }
    }
    const node =
      old ??
      next.documents
        .find((d) => d.id === documentId)!
        .pages.find((p) => p.id === pageId)!.nodes[i];
    const current = appearance(node);
    const style = { ...current, ...overrides };
    if (
      regions ||
      (label.richText &&
        canonical(label.richText) !== canonical(readRichText(node) ?? null)) ||
      label.text !== (node.content.text ?? '') ||
      canonical(style) !== canonical(current) ||
      (previous &&
        drawing &&
        (startArrow !== previous.startArrow || endArrow !== previous.endArrow))
    ) {
      edit({
        type: 'updateNode',
        id,
        geometry: g,
        style,
        ...label,
        ...arrows,
        textRegions: regions,
      });
    } else if (Object.entries(g).some(([k, v]) => v !== node.geometry[k])) {
      edit({ type: 'transform', geometries: { [id]: g } });
    }
    // Refit samples in the supplied frame after transforms. New strokes
    // can occupy only part of that frame, just like edits to existing ink.
    if (ink && canonical(ink.points) !== canonical(readFreehand(node)))
      edit({ type: 'eraseInk', changes: [{ id, points: ink.points }] });
  }
  return next;
}
