import {
  canonical,
  isConnectionAnchor,
  isEndpointMarker,
  isId,
  isLineStyle,
  validConnectionPoint,
  type Connection,
  type Json,
  type CableNetwork,
  type Page,
  type Project,
} from '@koxora/project';
import {
  DEFAULT_CONNECTION,
  editableBendCount,
  readConnection,
  type ConnectionEndpoint,
  type ConnectionOptions,
} from './connections';
import { applyEdit, type EditCommand } from './editing';
import { codeText, readCodeText } from './page-code-text';
import { buildScene, type SceneNode } from './scene';
import {
  CONNECTION_KEY,
  connectionPortsForNode,
  jsonObject,
  readAppearance,
  supportsDeviceStyle,
  type Anchor,
} from './shapes';
import type { Point } from './viewport';

const styleKeys = [
  'stroke',
  'strokeWidth',
  'opacity',
  'textColor',
  'fontSize',
  'fontFamily',
  'fontWeight',
  'fontStyle',
  'textDecoration',
  'align',
] as const;
const rowKeys = [
  'id',
  'layer',
  'from',
  'to',
  'label',
  'richText',
  'routing',
  'arrow',
  'startArrow',
  'lineStyle',
  'sourceMarker',
  'targetMarker',
  'style',
  'waypoints',
];

function projectEdge(edge: Connection) {
  const { sourceAnchor, targetAnchor, ...options } = readConnection(edge);
  const ext = jsonObject(edge.extensions[CONNECTION_KEY]);
  const raw = ext.version === 1 ? jsonObject(ext.style) : {};
  const known = readAppearance(raw);
  const style = Object.fromEntries(
    styleKeys
      .filter((k) => raw[k] !== undefined && raw[k] === known[k])
      .map((k) => [k, raw[k]]),
  );
  const content = codeText(edge);
  const endpoint = (
    shape: string | undefined,
    point: Point | undefined,
    anchor: Anchor,
  ) => (shape ? { shape, anchor } : { x: point!.x, y: point!.y });
  return {
    id: edge.id,
    layer: edge.layerId,
    from: endpoint(edge.sourceId, edge.sourcePoint, sourceAnchor),
    to: endpoint(edge.targetId, edge.targetPoint, targetAnchor),
    ...('text' in content ? { label: content.text } : content),
    routing: options.routing,
    arrow: options.arrow,
    startArrow: options.startArrow === true,
    ...(options.lineStyle !== undefined && { lineStyle: options.lineStyle }),
    ...(options.sourceMarker !== undefined && {
      sourceMarker: options.sourceMarker,
    }),
    ...(options.targetMarker !== undefined && {
      targetMarker: options.targetMarker,
    }),
    ...(edge.waypoints.length && {
      waypoints: edge.waypoints.map(({ x, y }) => ({ x, y })),
    }),
    ...(Object.keys(style).length && { style }),
  };
}

export function connectionCode(page: Page): unknown[] {
  return page.connections.map(projectEdge);
}

function check(condition: unknown, path: string): asserts condition {
  if (!condition) throw new Error(path);
}

// canonical has checked the entire input row before descending into its fields.
function fields(
  data: unknown,
  keys: readonly string[],
  path: string,
): asserts data is Record<string, Json> {
  check(
    data &&
      typeof data === 'object' &&
      !Array.isArray(data) &&
      Object.keys(data).every((key) => keys.includes(key)),
    path,
  );
}

function point(value: unknown, path: string) {
  fields(value, ['x', 'y'], path);
  check(validConnectionPoint(value), path);
  return { x: value.x, y: value.y };
}

// Handwritten rows can omit defaults. Comparing their expanded form avoids
// replaying unchanged commands on every keystroke in the code editor.
function expand(
  row: unknown,
  previous: ReturnType<typeof projectEdge> | undefined,
  path: string,
): Record<string, Json> | undefined {
  const saved = previous && canonical(previous);
  try {
    if (canonical(row) === saved) return;
  } catch {
    throw new Error(path);
  }
  fields(row, rowKeys, path);
  const data = { ...row };
  for (const key of ['arrow', 'startArrow', 'routing'] as const) {
    if (data[key] !== undefined) continue;
    const fallback = DEFAULT_CONNECTION[key]!;
    check(!previous || previous[key] === fallback, path + '.' + key);
    data[key] = fallback;
  }
  for (const key of ['lineStyle', 'sourceMarker', 'targetMarker'] as const) {
    if (previous?.[key] !== undefined)
      check(data[key] !== undefined, path + '.' + key);
  }
  if (
    data.label === undefined &&
    data.richText === undefined &&
    (!previous || ('label' in previous && !previous.label))
  )
    data.label = '';
  if (
    !previous?.waypoints &&
    Array.isArray(data.waypoints) &&
    !data.waypoints.length
  )
    delete data.waypoints;
  if (
    !previous?.style &&
    data.style &&
    typeof data.style === 'object' &&
    !Array.isArray(data.style) &&
    !Object.keys(data.style).length
  )
    delete data.style;
  for (const key of ['from', 'to'] as const) {
    const end = data[key];
    if (
      end &&
      typeof end === 'object' &&
      !Array.isArray(end) &&
      Object.hasOwn(end, 'shape') &&
      end.anchor === undefined
    ) {
      const old = previous?.[key];
      check(
        old?.shape !== end.shape || old?.anchor === 'auto',
        path + '.' + key + '.anchor',
      );
      data[key] = { ...end, anchor: 'auto' };
    }
  }
  return saved && canonical(data) === saved ? undefined : data;
}

function endpoint(
  value: unknown,
  nodes: SceneNode[],
  path: string,
  previous?: { shape?: string; anchor?: Anchor },
  oldAnchor?: Anchor,
  mode: 'edit' | 'import' = 'edit',
): { value: ConnectionEndpoint; anchor: Anchor; changed: boolean } {
  check(value, path);
  const changed = !previous || canonical(value) !== canonical(previous);
  if (changed && typeof oldAnchor === 'object')
    fields(oldAnchor, ['x', 'y'], path + '.anchor');
  if (validConnectionPoint(value)) {
    return {
      value: { point: point(value, path) },
      anchor: changed ? 'auto' : (oldAnchor ?? 'auto'),
      changed,
    };
  }
  fields(value, ['shape', 'anchor'], path);
  const node = nodes.find((n) => n.id === value.shape);
  check(node?.editable, path + '.shape');
  const { anchor = 'auto' } = value;
  check(isConnectionAnchor(anchor), path + '.anchor');
  // Size changes alter port density. Keep a saved direction even when it
  // is no longer offered. When rebuilding an isometric device from a
  // portable page, preserve valid local directions imported from draw.io.
  // They need not be among the handles offered at the current size.
  const ports = connectionPortsForNode(node, node.style.cornerRadius);
  check(ports.length, path);
  if (changed && anchor !== 'auto') {
    if (typeof anchor === 'object')
      fields(anchor, ['x', 'y'], path + '.anchor');
    const key = canonical(anchor);
    check(
      (mode === 'import' && supportsDeviceStyle(node.kind)) ||
        ports.some((p) => canonical(p.anchor) === key),
      path + '.anchor',
    );
  }
  return { value: { nodeId: node.id }, anchor, changed };
}

export function applyConnectionCode(
  project: Project,
  documentId: string,
  pageId: string,
  rows: unknown[],
  now: string,
  wiring?: ReadonlyMap<string, CableNetwork>,
  mode: 'edit' | 'import' = 'edit',
): Project {
  const page = project.documents
    .find((d) => d.id === documentId)
    ?.pages.find((p) => p.id === pageId);
  check(
    page && Array.isArray(rows) && rows.length >= page.connections.length,
    'connections',
  );
  let next = project;
  let scene: ReturnType<typeof buildScene> | undefined;
  let count = 0;
  for (const [index, input] of rows.entries()) {
    const path = 'connections[' + index + ']';
    const old = page.connections[index];
    const previous = old && projectEdge(old);
    const row = expand(input, previous, path);
    if (!row) continue;
    check(++count <= 64, path);
    const {
      id,
      layer,
      from,
      to,
      arrow,
      startArrow,
      routing,
      lineStyle,
      sourceMarker,
      targetMarker,
      style = {},
      waypoints = [],
    } = row;
    check(isId(id) && (!old || old.id === id), path + '.id');
    check(isId(layer) && (!old || old.layerId === layer), path + '.layer');
    scene ??= buildScene(
      page,
      [
        ...project.themes.flatMap((t) => t.styles),
        ...project.documents.flatMap((d) => d.styles),
      ],
      project.datasets,
      project,
    );
    const existing = old && scene.connections.find((c) => c.id === id);
    check(!old || existing?.editable, path);
    const before = old && readConnection(old);
    const source = endpoint(
      from,
      scene.nodes,
      path + '.from',
      previous?.from,
      before?.sourceAnchor,
      mode,
    );
    const target = endpoint(
      to,
      scene.nodes,
      path + '.to',
      previous?.to,
      before?.targetAnchor,
      mode,
    );
    check(typeof arrow === 'boolean', path + '.arrow');
    check(typeof startArrow === 'boolean', path + '.startArrow');
    check(
      routing === 'straight' ||
        routing === 'orthogonal' ||
        routing === 'curved',
      path + '.routing',
    );
    check(
      lineStyle === undefined || isLineStyle(lineStyle),
      path + '.lineStyle',
    );
    check(
      sourceMarker === undefined || isEndpointMarker(sourceMarker),
      path + '.sourceMarker',
    );
    check(
      targetMarker === undefined || isEndpointMarker(targetMarker),
      path + '.targetMarker',
    );
    const content = readCodeText(old, row, path, 'label');
    fields(style, styleKeys, path + '.style');
    const projected = previous?.style ?? {};
    check(
      Object.keys(projected).every((k) => Object.hasOwn(style, k)),
      path + '.style',
    );
    // Imported paint can use a known property name with an opaque value.
    // Treat only absent keys as available for a new local override.
    const stored = old && jsonObject(old.extensions[CONNECTION_KEY]).style;
    if (stored !== undefined && Object.keys(style).length) {
      check(
        stored && typeof stored === 'object' && !Array.isArray(stored),
        path + '.style',
      );
      for (const key of Object.keys(style))
        check(
          !Object.hasOwn(stored, key) || Object.hasOwn(projected, key),
          path + '.style.' + key,
        );
    }
    const safe = readAppearance(style);
    for (const key of styleKeys)
      if (key in style) check(safe[key] === style[key], path + '.style.' + key);
    const options: ConnectionOptions = {
      sourceAnchor: source.anchor,
      targetAnchor: target.anchor,
      arrow,
      startArrow,
      routing,
      lineStyle,
      sourceMarker,
      targetMarker,
      label: content.text,
    };
    function edit(command: EditCommand) {
      try {
        next = applyEdit(next, documentId, pageId, command, now);
      } catch {
        throw new Error(path);
      }
    }
    // Check parallel paths using their final bends, including during
    // reconstruction of a page with several cables on the same anchors.
    let bends;
    if (canonical(waypoints) !== canonical(previous?.waypoints ?? [])) {
      check(
        Array.isArray(waypoints) &&
          (editableBendCount(routing, waypoints.length) ||
            (waypoints.length === 0 && row.waypoints !== undefined)),
        path + '.waypoints',
      );
      bends = waypoints.map((p) => point(p, path + '.waypoints'));
    }
    if (existing) {
      // Changing routing clears bends in the native command. Keep imported
      // paths intact and require the user to clear editable bends first.
      check(
        !old.waypoints.length || routing === before.routing,
        path + '.routing',
      );
      // Editing an imported point must not drop its additional fields.
      if (source.changed && old.sourcePoint)
        fields(old.sourcePoint, ['x', 'y'], path + '.from');
      if (target.changed && old.targetPoint)
        fields(old.targetPoint, ['x', 'y'], path + '.to');
      edit({
        type: 'updateConnection',
        id,
        options,
        style: { ...existing.style, ...style },
        ...(content.richText && { richText: content.richText }),
        ...(source.changed && { source: source.value }),
        ...(target.changed && { target: target.value }),
      });
    } else {
      edit({
        type: 'connect',
        id,
        network: wiring?.get(id),
        waypoints: bends,
        layerId: layer,
        options,
        ...('nodeId' in source.value
          ? { sourceId: source.value.nodeId }
          : { sourcePoint: source.value.point }),
        ...('nodeId' in target.value
          ? { targetId: target.value.nodeId }
          : { targetPoint: target.value.point }),
      });
      // Formatting an existing label rewrites its explicit runs. Set the
      // base appearance before installing any individually styled text.
      if (Object.keys(style).length)
        edit({ type: 'format', ids: [id], patch: style });
      if (content.richText)
        edit({ type: 'richText', id, value: content.richText });
    }
    if (existing && bends) edit({ type: 'bends', id, points: bends });
  }
  return next;
}
