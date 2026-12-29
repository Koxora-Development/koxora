import { sameConnection, duplicatesNetworkPath } from './connection-identity';
import { previewNetwork, type NetworkArrangement } from './network-layout';
import {
  actionLink,
  elementLink,
  writeElementLink,
  type LinkChange,
} from './links';
import {
  RICH_TEXT_KEY,
  readRichText,
  isRichText,
  plainText,
  richTextJson,
  formatRichText,
  type RichText,
} from './rich-text';
import {
  FREEHAND_KEY,
  freehandGeometry,
  readFreehand,
  brushExtension,
  editStroke,
  appendStroke,
  trimStroke,
  type StrokeEdit,
  type StrokePoint,
} from './freehand';
import { type ChartSettings } from './data-charts';
import {
  STACK_KEY,
  readStackOrder,
  stackOrder,
  orderedElements,
  type StackAction,
} from './stacking';
import {
  validateProject,
  EXTERNAL_SYMBOLS_FEATURE,
  EXTERNAL_SYMBOL_KEY,
  ARTWORK_FEATURE,
  ARTWORK_KEY,
  BRUSH_FEATURE,
  BRUSH_KEY,
  PARTS_KEY,
  PARTS_FEATURE,
  type Brush,
  FREEHAND_TEXT_FEATURE,
  FREEHAND_TEXT_KEY,
  CONNECTION_CURVES_FEATURE,
  CONNECTION_PORTS_FEATURE,
  hasConnectionPorts,
  isConnectionAnchor,
  isSwimlaneKind,
  withSwimlaneFeature,
  DATA_CHART_KIND,
  DATA_CHART_KEY,
  chartTypes,
  chartPalettes,
  chartFieldError,
  chartProfileVersion,
  readChartConfig,
  withDataChartFeature,
  writeChartBindings,
  type Project,
  type Node,
  type Connection,
  type Page,
  type Action,
  NETWORK_FEATURE,
  NETWORK_KEY,
  networkCable,
  type NetworkEntry,
  type CableNetwork,
} from '@koxora/project';
import { isDrawing, LINE_KEY, MIN_SIZE, movedGeometries } from './interaction';
import type { Geometry } from './shapes';
import { snapPoint, type Point } from './viewport';
import { readCanvas } from './project-view';
import {
  CONNECTION_KEY,
  ELEMENT_KEY,
  MAX_TEXT,
  editableExtension,
  isShapeKind,
  initialShapeExtensions,
  supportsSymbolMarker,
  jsonObject,
  layerStates,
  readAppearance,
  resolveAppearance,
  shapeRegistry,
  supportsDeviceStyle,
  supportsLabelPosition,
  type Appearance,
  type ShapeKind,
} from './shapes';
import {
  type ConnectionOptions,
  type ConnectionEndpoint,
  readConnection,
  readConnectionEndpoints,
  canBendConnection,
  editableBendCount,
  withBends,
  validConnectionPoint,
  FLOATING_CONNECTIONS_FEATURE,
  CONNECTION_DECORATIONS_FEATURE,
  hasConnectionDecorations,
  TRIANGLE_MARKERS_FEATURE,
  hasTriangleMarker,
  validConnectionDecorations,
} from './connections';
import {
  defaultTextRegions,
  isTextRegions,
  readTextRegions,
  tableTextSummary,
  TEXT_REGIONS_KEY,
  TEXT_REGIONS_FEATURE,
  MAX_TABLE_CELL_TEXT,
  ADVANCED_TEXT_REGIONS_FEATURE,
  hasAdvancedTextRegions,
  hasTableCalculations,
  TABLE_CALCULATION_FEATURE,
  setRegionRichText,
  type TextRegionTarget,
  type TextRegions,
} from './text-regions';
export type EditCommand =
  | NetworkArrangement
  | { type: 'network'; base: Page; entries: NetworkEntry[] }
  | { type: 'link'; id: string; link: LinkChange }
  | {
      type: 'insertChart';
      id: string;
      layerId: string;
      position: Point;
      settings: ChartSettings;
    }
  | { type: 'updateChart'; id: string; settings: ChartSettings }
  | {
      type: 'freehand';
      id: string;
      layerId: string;
      points: StrokePoint[];
      brush?: Brush;
      highlighter?: boolean;
      stroke: string;
      strokeWidth: number;
    }
  | { type: 'appendStroke'; id: string; points: StrokePoint[] }
  | { type: 'eraseInk'; changes: { id: string; points: StrokePoint[] }[] }
  | { type: 'strokePoint'; id: string; edit: StrokeEdit }
  | { type: 'stack'; ids: string[]; action: StackAction }
  | { type: 'format'; ids: string[]; patch: Partial<Appearance> }
  | { type: 'richText'; id: string; value: RichText }
  | {
      type: 'regionText';
      id: string;
      target: TextRegionTarget;
      value: RichText;
    }
  | {
      type: 'insert';
      id: string;
      kind: ShapeKind;
      artworkId?: string;
      position: Point;
      layerId: string;
      text?: string;
      geometry?: Geometry;
      snap?: boolean;
      startArrow?: boolean;
      endArrow?: boolean;
    }
  | {
      type: 'connect';
      network?: CableNetwork;
      waypoints?: Point[];
      id: string;
      sourceId?: string;
      targetId?: string;
      sourcePoint?: Point;
      targetPoint?: Point;
      layerId: string;
      options: ConnectionOptions;
    }
  | {
      type: 'move';
      ids: string[];
      delta: Point;
      spacing: number;
      snap: boolean;
    }
  | { type: 'bends'; id: string; points: Point[] }
  | { type: 'transform'; geometries: Record<string, Geometry> }
  | { type: 'delete'; ids: string[] }
  | {
      type: 'duplicate';
      ids: string[];
      idMap: Record<string, string>;
      offset: Point;
    }
  | {
      type: 'paste';
      actions?: Action[];
      stackIds?: string[];
      nodes: Node[];
      connections: Connection[];
      idMap: Record<string, string>;
      offset: Point;
      layerId: string;
    }
  | {
      type: 'updateNode';
      link?: LinkChange;
      richText?: RichText;
      id: string;
      text: string;
      style: Appearance;
      geometry?: Geometry;
      startArrow?: boolean;
      endArrow?: boolean;
      textRegions?: TextRegions;
    }
  | {
      type: 'updateConnection';
      link?: LinkChange;
      richText?: RichText;
      id: string;
      options: ConnectionOptions;
      style: Appearance;
      source?: ConnectionEndpoint;
      target?: ConnectionEndpoint;
    };
// Erasing all ink must never silently discard a label, link or opaque payload.
// Explicit deletion of the selected element still uses the normal reference checks.
export function inkOnly(node: Node, project: Project) {
  return (
    node.kind === 'freehand' &&
    !node.content.text &&
    Object.keys(node.content).every((k) => k === 'text') &&
    !node.assetIds.length &&
    !node.dataBindings.length &&
    !Object.keys(node.metadata).length &&
    Object.keys(node.extensions).every((k) =>
      [FREEHAND_KEY, BRUSH_KEY, PARTS_KEY, ELEMENT_KEY].includes(k),
    ) &&
    !project.documents.some((d) =>
      d.actions.some(
        (a) => a.targetId === node.id || a.parameters.nodeId === node.id,
      ),
    )
  );
}
export class EditError extends Error {
  constructor(
    public code: 'layer' | 'endpoint' | 'duplicate' | 'unsupported' | 'invalid',
  ) {
    super(code);
  }
}
function text(value: string) {
  if (typeof value !== 'string' || value.length > MAX_TEXT)
    throw new EditError('invalid');
}
function style(value: Appearance) {
  if (JSON.stringify(readAppearance({ ...value })) !== JSON.stringify(value)) {
    const safe = readAppearance({ ...value });
    for (const key of Object.keys(safe) as (keyof Appearance)[])
      if (safe[key] !== value[key]) throw new EditError('invalid');
  }
}
function options(value: ConnectionOptions) {
  text(value.label);
  if (
    !validConnectionDecorations(value) ||
    !['straight', 'orthogonal', 'curved'].includes(value.routing) ||
    typeof value.arrow !== 'boolean' ||
    (value.startArrow !== undefined && typeof value.startArrow !== 'boolean') ||
    ![value.sourceAnchor, value.targetAnchor].every(isConnectionAnchor)
  )
    throw new EditError('invalid');
}
/** Mutable command/read objects must not become part of a stored history entry. */
function storedConnectionOptions(value: ConnectionOptions): ConnectionOptions {
  return {
    ...value,
    sourceAnchor: structuredClone(value.sourceAnchor),
    targetAnchor: structuredClone(value.targetAnchor),
  };
}
/** Refuse edits when rendering defaults/clipping would discard unsupported stored semantics. */
export function assertEditableElement(item: Node | Connection): void {
  if (item.extensions[RICH_TEXT_KEY] !== undefined && !readRichText(item))
    throw new EditError('unsupported');
  if ('kind' in item) {
    const n = item as Node;
    if (
      (n.extensions[TEXT_REGIONS_KEY] !== undefined && !readTextRegions(n)) ||
      (n.kind === 'table' &&
        (!readTextRegions(n) || n.extensions[RICH_TEXT_KEY] !== undefined))
    )
      throw new EditError('unsupported');
    if (
      ['flipX', 'flipY'].some(
        (key) =>
          n.geometry[key] !== undefined && typeof n.geometry[key] !== 'boolean',
      )
    )
      throw new EditError('unsupported');
    if (
      !supportsSymbolMarker(n) ||
      (!isShapeKind(n.kind) &&
        n.kind !== 'freehand' &&
        n.kind !== DATA_CHART_KIND) ||
      (n.kind === DATA_CHART_KIND && !readChartConfig(n)) ||
      (n.kind === 'freehand' && !readFreehand(n)) ||
      (n.extensions[FREEHAND_TEXT_KEY] !== undefined &&
        (n.kind !== 'freehand' ||
          jsonObject(n.extensions[FREEHAND_TEXT_KEY]).version !== 1)) ||
      !editableExtension(n.extensions[ELEMENT_KEY]) ||
      (isDrawing(n.kind) &&
        (!editableExtension(n.extensions[LINE_KEY]) ||
          ['startArrow', 'endArrow'].some((k) => {
            const v = jsonObject(n.extensions[LINE_KEY])[k];
            return v !== undefined && typeof v !== 'boolean';
          }))) ||
      (n.content.text !== undefined &&
        (typeof n.content.text !== 'string' ||
          n.content.text.length > MAX_TEXT))
    )
      throw new EditError('unsupported');
  } else {
    const e = item as Connection,
      raw = jsonObject(e.extensions[CONNECTION_KEY]);
    if (!editableExtension(e.extensions[CONNECTION_KEY]))
      throw new EditError('unsupported');
    if (!readConnectionEndpoints(e)) throw new EditError('unsupported');
    const normalized = readConnection(e);
    for (const k of [
      'routing',
      'arrow',
      'startArrow',
      'label',
      'sourceAnchor',
      'targetAnchor',
      'lineStyle',
      'sourceMarker',
      'targetMarker',
    ] as const)
      if (
        raw[k] !== undefined &&
        (k === 'sourceAnchor' || k === 'targetAnchor'
          ? JSON.stringify(raw[k]) !== JSON.stringify(normalized[k])
          : raw[k] !== normalized[k])
      )
        throw new EditError('unsupported');
  }
}
function updateAppearance(
  item: Node | Connection,
  key: string,
  desired: Appearance,
  current: Appearance,
) {
  const extension = jsonObject(item.extensions[key]);
  const changes = Object.fromEntries(
    (Object.keys(current) as (keyof Appearance)[])
      .filter(
        (k) =>
          desired[k] !== current[k] &&
          (k !== 'deviceStyle' ||
            (typeof item.kind === 'string' && supportsDeviceStyle(item.kind))),
      )
      .map((k) => [k, desired[k]]),
  );
  if (!Object.keys(changes).length) return extension;
  const raw = extension.style;
  if (
    raw !== undefined &&
    (raw === null || typeof raw !== 'object' || Array.isArray(raw))
  )
    throw new EditError('unsupported');
  return { ...extension, style: { ...jsonObject(raw), ...changes } };
}
function checkPathChange(page: Page, before: Connection, after: Connection) {
  const { sourceId, targetId, layerId, waypoints } = after;
  if (!sourceId || !targetId) return;
  const requested = readConnection(after);
  // Preserve unchanged parallel paths in imported documents, including edits
  // to their colours and typography. Only a new overlap can be accidental.
  if (
    sameConnection(
      before,
      sourceId,
      targetId,
      requested,
      waypoints,
      networkCable(after),
    )
  )
    return;
  if (
    page.connections.some(
      (other) =>
        other.id !== before.id &&
        other.layerId === layerId &&
        sameConnection(
          other,
          sourceId,
          targetId,
          requested,
          waypoints,
          networkCable(after),
        ),
    )
  )
    throw new EditError('duplicate');
}
/** Shared eligibility for pointer/keyboard linking, target hints and committed commands. */
export function connectionError(
  page: Pick<Page, 'nodes' | 'connections' | 'layers'>,
  sourceId: string | undefined,
  targetId: string | null | undefined,
  layerId: string,
  requested: ReturnType<typeof readConnection>,
  waypoints: readonly Point[] = [],
  cable?: CableNetwork,
): EditError['code'] | null {
  const layers = layerStates(page.layers);
  if (!layers.get(layerId)?.editable) return 'layer';
  for (const id of [sourceId, targetId].filter(
    (id): id is string => id !== undefined && id !== null,
  )) {
    const node = page.nodes.find((n) => n.id === id);
    if (
      !node ||
      isDrawing(node.kind) ||
      node.kind === 'freehand' ||
      isSwimlaneKind(node.kind)
    )
      return 'endpoint';
    if (!layers.get(node.layerId)?.editable) return 'layer';
    try {
      assertEditableElement(node);
    } catch {
      return 'unsupported';
    }
  }
  if (sourceId !== undefined && targetId === sourceId) return 'endpoint';
  if (
    sourceId &&
    targetId &&
    page.connections.some(
      (c) =>
        c.layerId === layerId &&
        sameConnection(c, sourceId, targetId, requested, waypoints, cable),
    )
  )
    return 'duplicate';
  return null;
}
function writeEndpoint(
  edge: Connection,
  side: 'source' | 'target',
  value: ConnectionEndpoint,
): Connection {
  if (!value || typeof value !== 'object') throw new EditError('invalid');
  const next = { ...edge };
  delete next[`${side}Id`];
  delete next[`${side}Point`];
  if (
    'nodeId' in value &&
    typeof value.nodeId === 'string' &&
    !('point' in value)
  )
    next[`${side}Id`] = value.nodeId;
  else if (
    'point' in value &&
    !('nodeId' in value) &&
    validConnectionPoint(value.point)
  )
    next[`${side}Point`] = { ...value.point };
  else throw new EditError('invalid');
  return next;
}
function validateEndpoints(
  page: Page,
  edge: Connection,
  requested: ConnectionOptions,
): void {
  if (!readConnectionEndpoints(edge)) throw new EditError('endpoint');
  const error = connectionError(
    {
      ...page,
      connections: page.connections.filter((item) => item.id !== edge.id),
    },
    edge.sourceId,
    edge.targetId,
    edge.layerId,
    requested,
    edge.waypoints,
    networkCable(edge),
  );
  if (error) throw new EditError(error);
  if (
    edge.sourcePoint &&
    edge.targetPoint &&
    Math.hypot(
      edge.sourcePoint.x - edge.targetPoint.x,
      edge.sourcePoint.y - edge.targetPoint.y,
    ) < 1e-8
  )
    throw new EditError('endpoint');
}
/** One validated immutable transaction. IDs and time are supplied, so commands can be replayed by future history. */
export function applyEdit(
  project: Project,
  documentId: string,
  pageId: string,
  command: EditCommand,
  now: string,
): Project {
  const document = project.documents.find((d) => d.id === documentId),
    page = document?.pages.find((p) => p.id === pageId);
  if (!page || !document) throw new EditError('invalid');
  const layers = layerStates(page.layers);
  const styles = [
    ...project.themes.flatMap((t) => t.styles),
    ...project.documents.flatMap((d) => d.styles),
  ];
  const editable = (layerId: string) => {
    if (!layers.get(layerId)?.editable) throw new EditError('layer');
  };
  const node = (id: string): Node => {
    const n = page.nodes.find((n) => n.id === id);
    if (!n) throw new EditError('endpoint');
    editable(n.layerId);
    assertEditableElement(n);
    return n;
  };
  let documents = project.documents;
  let nodes = page.nodes,
    connections = page.connections;
  let extensions = page.extensions;
  if (command.type === 'networkLayout' || command.type === 'network') {
    if (
      page.id !== command.base.id ||
      page.nodes !== command.base.nodes ||
      page.connections !== command.base.connections ||
      page.layers !== command.base.layers ||
      page.extensions !== command.base.extensions
    )
      throw new EditError('invalid');
  }
  if (command.type === 'network') {
    const changes = new Map(command.entries.map((e) => [e.id, e.value]));
    if (!changes.size || changes.size !== command.entries.length)
      throw new EditError('invalid');
    function update<T extends Node | Connection>(item: T) {
      if (!changes.has(item.id)) return item;
      const value = changes.get(item.id);
      if (value === undefined) throw new EditError('invalid');
      editable(item.layerId);
      assertEditableElement(item);
      const extensions = { ...item.extensions };
      if (value === null) delete extensions[NETWORK_KEY];
      else extensions[NETWORK_KEY] = structuredClone(value);
      changes.delete(item.id);
      return { ...item, extensions };
    }
    // A user-drawn shape can also represent equipment. Enforce the
    // same protections for the cable and both of its attached devices.
    nodes = nodes.map((n) => update(n));
    connections = connections.map((e) => {
      if (changes.has(e.id)) {
        if (e.sourceId) node(e.sourceId);
        if (e.targetId) node(e.targetId);
      }
      return update(e);
    });
    if (changes.size) throw new EditError('endpoint');
    if (duplicatesNetworkPath(page, connections))
      throw new EditError('duplicate');
  } else if (command.type === 'networkLayout') {
    const proposed = previewNetwork(project, page, command);
    if (!proposed?.changed) throw new EditError('invalid');
    nodes = proposed.page.nodes;
    connections = proposed.page.connections;
    for (const item of nodes)
      if (!page.nodes.includes(item)) {
        node(item.id);
        assertGeometry(item.geometry, false, false);
      }
    for (const item of connections)
      if (!page.connections.includes(item)) {
        editable(item.layerId);
        assertEditableElement(item);
      }
  } else if (command.type === 'link') {
    const item = [...nodes, ...connections].find((e) => e.id === command.id);
    if (!item) throw new EditError('endpoint');
    editable(item.layerId);
    assertEditableElement(item);
  } else if (command.type === 'stack') {
    if (page.extensions[STACK_KEY] !== undefined && !readStackOrder(page))
      throw new EditError('unsupported');
    if (!['forward', 'backward', 'front', 'back'].includes(command.action))
      throw new EditError('invalid');
    const ids = new Set(command.ids);
    const items = [...nodes, ...connections].filter((item) => ids.has(item.id));
    if (!ids.size || items.length !== ids.size) throw new EditError('invalid');
    for (const item of items) {
      editable(item.layerId);
      assertEditableElement(item);
    }
    extensions = {
      ...extensions,
      [STACK_KEY]: {
        version: 1,
        ids: stackOrder(page, command.ids, command.action),
      },
    };
  } else if (
    command.type === 'strokePoint' ||
    command.type === 'appendStroke'
  ) {
    const current = node(command.id);
    let next;
    try {
      next =
        command.type === 'appendStroke'
          ? appendStroke(current, command.points)
          : editStroke(current, command.edit);
    } catch {
      throw new EditError('invalid');
    }
    assertGeometry(next.geometry, false, true);
    nodes = nodes.map((entry) => (entry === current ? next : entry));
  } else if (command.type === 'freehand') {
    editable(command.layerId);
    if (
      !/^#[0-9a-f]{6}$/i.test(command.stroke) ||
      !Number.isFinite(command.strokeWidth) ||
      command.strokeWidth < 1 ||
      command.strokeWidth > 32
    )
      throw new EditError('invalid');
    let stroke, profile;
    try {
      stroke = freehandGeometry(command.points);
      profile = brushExtension(command.points, command.brush);
    } catch {
      throw new EditError('invalid');
    }
    nodes = [
      ...nodes,
      {
        id: command.id,
        kind: 'freehand',
        layerId: command.layerId,
        geometry: stroke.geometry,
        content: { text: '' },
        metadata: {},
        assetIds: [],
        dataBindings: [],
        extensions: {
          [FREEHAND_KEY]: stroke.extension,
          ...profile,
          [ELEMENT_KEY]: {
            version: 1,
            style: {
              fill: 'none',
              stroke: command.stroke,
              strokeWidth: command.strokeWidth,
              ...(command.highlighter ? { opacity: 0.35 } : {}),
            },
          },
        },
      },
    ];
  } else if (command.type === 'regionText') {
    const n = node(command.id);
    if (!isRichText(command.value)) throw new EditError('invalid');
    if (command.target.type === 'container-body') {
      if (n.kind !== 'container') throw new EditError('invalid');
      const value = plainText(command.value);
      nodes = nodes.map((item) =>
        item.id !== n.id
          ? item
          : {
              ...item,
              content: { ...item.content, text: value },
              extensions: {
                ...item.extensions,
                [RICH_TEXT_KEY]: richTextJson(structuredClone(command.value)),
              },
            },
      );
    } else {
      const regions = defaultTextRegions(n);
      if (!regions) throw new EditError('unsupported');
      let updated: TextRegions;
      try {
        updated = setRegionRichText(regions, command.target, command.value);
      } catch {
        throw new EditError('invalid');
      }
      nodes = nodes.map((item) =>
        item.id !== n.id
          ? item
          : {
              ...item,
              content: {
                ...item.content,
                ...(updated.type === 'table'
                  ? { text: tableTextSummary(updated) }
                  : {}),
              },
              extensions: { ...item.extensions, [TEXT_REGIONS_KEY]: updated },
            },
      );
    }
  } else if (command.type === 'richText' || command.type === 'format') {
    const ids = new Set(command.type === 'format' ? command.ids : [command.id]);
    const items = [...nodes, ...connections].filter((item) => ids.has(item.id));
    if (!items.length || items.length !== ids.size)
      throw new EditError('endpoint');
    for (const item of items) {
      editable(item.layerId);
      assertEditableElement(item);
    }
    if (
      command.type === 'richText' &&
      (!isRichText(command.value) ||
        items.some(
          (item) =>
            'kind' in item &&
            (item.kind === 'table' || item.kind === DATA_CHART_KIND),
        ))
    )
      throw new EditError('invalid');
    const update = <T extends Node | Connection>(item: T): T => {
      if (!ids.has(item.id)) return item;
      const key = 'kind' in item ? ELEMENT_KEY : CONNECTION_KEY;
      const old = resolveAppearance(item, styles, key);
      const ext = jsonObject(item.extensions[key]);
      if (command.type === 'richText') {
        const value = plainText(command.value);
        return {
          ...item,
          ...('kind' in item
            ? { content: { ...(item as Node).content, text: value } }
            : {}),
          extensions: {
            ...item.extensions,
            ...(key === CONNECTION_KEY
              ? { [key]: { ...ext, version: 1, label: value } }
              : {}),
            [RICH_TEXT_KEY]: richTextJson(command.value),
          },
        };
      }
      if (Object.keys(command.patch).some((k) => !Object.hasOwn(old, k)))
        throw new EditError('invalid');
      const patch = { ...command.patch };
      // Fill/corners are meaningless for text, drawings and semantic edges.
      if (
        !('kind' in item) ||
        ['text', 'line', 'arrow', 'freehand'].includes(String(item.kind))
      ) {
        delete patch.fill;
        delete patch.cornerRadius;
      }
      if ('kind' in item && item.kind === 'text') {
        delete patch.stroke;
        delete patch.strokeWidth;
      }
      if (
        Object.hasOwn(patch, 'labelPosition') &&
        (typeof item.kind !== 'string' || !supportsLabelPosition(item.kind))
      )
        delete patch.labelPosition;
      if (
        Object.hasOwn(patch, 'deviceStyle') &&
        (typeof item.kind !== 'string' || !supportsDeviceStyle(item.kind))
      )
        delete patch.deviceStyle;
      const changedKeys = Object.keys(patch);
      if (!changedKeys.length) return item;
      const desired = { ...old, ...patch };
      style(desired);
      const rich = changedKeys.some(
        (key) => key !== 'labelPosition' && key !== 'deviceStyle',
      )
        ? readRichText(item)
        : undefined;
      const regions = 'kind' in item ? readTextRegions(item as Node) : null;
      if (regions?.type === 'container' && regions.titleRichText)
        regions.titleRichText = formatRichText(regions.titleRichText, patch);
      if (regions?.type === 'table' && regions.cellRichText)
        regions.cellRichText = regions.cellRichText.map((row) =>
          row.map((cell) => (cell ? formatRichText(cell, patch) : null)),
        );
      return {
        ...item,
        extensions: {
          ...item.extensions,
          [key]: { ...updateAppearance(item, key, desired, old), version: 1 },
          ...(regions ? { [TEXT_REGIONS_KEY]: regions } : {}),
          ...(rich
            ? { [RICH_TEXT_KEY]: richTextJson(formatRichText(rich, patch)) }
            : {}),
        },
      };
    };
    nodes = nodes.map(update);
    connections = connections.map(update);
  } else if (command.type === 'insertChart' || command.type === 'updateChart') {
    const { datasetId, title, type, palette } = command.settings;
    if (!chartTypes.includes(type) || !chartPalettes.includes(palette))
      throw new EditError('invalid');
    const fields = project.datasets.find(({ id }) => id === datasetId)?.fields;
    const dataBindings = writeChartBindings(type, command.settings);
    if (
      !dataBindings ||
      chartFieldError(
        type,
        dataBindings.map(({ fieldId }) =>
          fields?.find(({ id }) => id === fieldId),
        ),
      )
    )
      throw new EditError('invalid');
    text(title);
    let chart: Node;
    if (command.type === 'insertChart') {
      editable(command.layerId);
      const width = 480;
      const height = 320;
      const grid = readCanvas(page).grid;
      const position = snapPoint(
        {
          x: command.position.x - width / 2,
          y: command.position.y - height / 2,
        },
        grid.spacing,
        grid.snap,
      );
      const geometry = { ...position, width, height, rotation: 0 };
      assertGeometry(geometry);
      chart = {
        id: command.id,
        kind: DATA_CHART_KIND,
        layerId: command.layerId,
        geometry,
        content: {},
        metadata: {},
        assetIds: [],
        dataBindings: [],
        extensions: {
          [ELEMENT_KEY]: {
            version: 1,
            style: { fill: '#ffffff', stroke: '#94a3b8', strokeWidth: 1 },
          },
        },
      };
    } else {
      chart = node(command.id);
      if (chart.kind !== DATA_CHART_KIND) throw new EditError('invalid');
    }
    const updated: Node = {
      ...chart,
      content: { ...chart.content, text: title },
      dataBindings,
      extensions: {
        ...chart.extensions,
        [DATA_CHART_KEY]: {
          ...jsonObject(chart.extensions[DATA_CHART_KEY]),
          version: chartProfileVersion(type),
          type,
          palette,
        },
      },
    };
    nodes =
      command.type === 'insertChart'
        ? [...nodes, updated]
        : nodes.map((item) => (item.id === updated.id ? updated : item));
  } else if (command.type === 'insert') {
    editable(command.layerId);
    text(command.text ?? '');
    if (
      [command.startArrow, command.endArrow].some(
        (value) => value !== undefined && typeof value !== 'boolean',
      )
    )
      throw new EditError('invalid');
    if (
      !isDrawing(command.kind) &&
      (command.startArrow !== undefined || command.endArrow !== undefined)
    )
      throw new EditError('invalid');
    if (
      !isShapeKind(command.kind) ||
      !Number.isFinite(command.position.x) ||
      !Number.isFinite(command.position.y) ||
      Math.abs(command.position.x) > 1e12 ||
      Math.abs(command.position.y) > 1e12
    )
      throw new EditError('invalid');
    const def = shapeRegistry[command.kind],
      grid = readCanvas(page).grid;
    const p = snapPoint(
      {
        x: command.position.x - def.width / 2,
        y: command.position.y - def.height / 2,
      },
      grid.spacing,
      command.snap ?? grid.snap,
    );
    if (command.geometry)
      assertGeometry(command.geometry, isDrawing(command.kind));
    const created: Node = {
      id: command.id,
      kind:
        command.kind === 'uml-class' || command.kind === 'uml-object'
          ? 'table'
          : command.kind,
      layerId: command.layerId,
      geometry: command.geometry ?? {
        ...p,
        width: def.width,
        height: def.height,
        rotation: 0,
      },
      content: { text: command.text ?? '' },
      metadata: {},
      assetIds: [],
      dataBindings: [],
      extensions: initialShapeExtensions(command.kind),
    };
    if (command.artworkId !== undefined) {
      if (command.kind !== 'rectangle') throw new EditError('invalid');
      created.assetIds = [command.artworkId];
      created.extensions[ARTWORK_KEY] = { version: 1 };
      created.extensions[ELEMENT_KEY] = {
        version: 1,
        style: { fill: 'none', strokeWidth: 0, cornerRadius: 0 },
      };
    }
    if (
      isDrawing(command.kind) &&
      (command.startArrow !== undefined || command.endArrow !== undefined)
    )
      created.extensions[LINE_KEY] = {
        version: 1,
        ...(command.startArrow !== undefined
          ? { startArrow: command.startArrow }
          : {}),
        ...(command.endArrow !== undefined
          ? { endArrow: command.endArrow }
          : {}),
      };
    const regions = defaultTextRegions(created);
    if (regions) {
      if (
        regions.type === 'table' &&
        (command.kind === 'uml-class' || command.kind === 'uml-object')
      ) {
        regions.cells =
          command.kind === 'uml-class' ? [[''], [''], ['']] : [[''], ['']];
        regions.rowHeights =
          command.kind === 'uml-class' ? [44, 56, 56] : [46, 70];
      }
      if (regions.type === 'table' && command.text) {
        if (command.text.length > MAX_TABLE_CELL_TEXT)
          throw new EditError('invalid');
        regions.cells[0][0] = command.text;
      }
      created.extensions[TEXT_REGIONS_KEY] = regions;
      if (regions.type === 'table')
        created.content.text = tableTextSummary(regions);
    }
    nodes = [...nodes, created];
  } else if (command.type === 'connect') {
    options(command.options);
    const edge: Connection = {
      id: command.id,
      ...(command.sourceId !== undefined ? { sourceId: command.sourceId } : {}),
      ...(command.targetId !== undefined ? { targetId: command.targetId } : {}),
      ...(command.sourcePoint
        ? { sourcePoint: { ...command.sourcePoint } }
        : {}),
      ...(command.targetPoint
        ? { targetPoint: { ...command.targetPoint } }
        : {}),
      layerId: command.layerId,
      relationType: 'connection',
      waypoints: [],
      extensions: {
        ...(command.network !== undefined
          ? { [NETWORK_KEY]: structuredClone(command.network) }
          : {}),
        [CONNECTION_KEY]: {
          version: 1,
          ...storedConnectionOptions(command.options),
        },
      },
    };
    for (const key of ['lineStyle', 'sourceMarker', 'targetMarker'] as const)
      if (edge.extensions[CONNECTION_KEY] && command.options[key] === undefined)
        delete (edge.extensions[CONNECTION_KEY] as Record<string, unknown>)[
          key
        ];
    const initial = command.waypoints;
    if (
      initial !== undefined &&
      (!Array.isArray(initial) ||
        !editableBendCount(command.options.routing, initial.length) ||
        !Array.from(initial).every(validConnectionPoint) ||
        !canBendConnection(edge))
    )
      throw new EditError('invalid');
    const connected = initial ? withBends(edge, initial) : edge;
    validateEndpoints(page, connected, readConnection(connected));
    connections = [...connections, connected];
  } else if (command.type === 'transform' || command.type === 'move') {
    const geometries =
      command.type === 'move'
        ? movedGeometries(
            command.ids.map(node),
            command.delta,
            command.spacing,
            command.snap,
          )
        : command.geometries;
    for (const [id, geometry] of Object.entries(geometries)) {
      const n = node(id);
      assertGeometry(
        geometry,
        isDrawing(n.kind),
        geometry.width !== n.geometry.width ||
          geometry.height !== n.geometry.height,
      );
    }
    nodes = nodes.map((n) =>
      geometries[n.id]
        ? { ...n, geometry: { ...n.geometry, ...geometries[n.id] } }
        : n,
    );
  } else if (command.type === 'delete' || command.type === 'eraseInk') {
    const removed = new Set<string>(
      command.type === 'delete' ? command.ids : [],
    );
    if (command.type === 'eraseInk') {
      const changed = new Map<string, Node>();
      for (const { id, points } of command.changes) {
        const current = node(id);
        if (current.kind !== 'freehand' || changed.has(id) || removed.has(id))
          throw new EditError('invalid');
        if (!points.length) {
          if (!inkOnly(current, project)) throw new EditError('unsupported');
          removed.add(id);
          continue;
        }
        try {
          const next = trimStroke(current, points);
          assertGeometry(next.geometry);
          changed.set(id, next);
        } catch {
          throw new EditError('invalid');
        }
      }
      nodes = nodes.map((n) => changed.get(n.id) ?? n);
    }
    for (const id of removed) {
      const n = nodes.find((n) => n.id === id);
      if (n) node(id);
      else {
        const edge = connections.find((e) => e.id === id);
        if (!edge) throw new EditError('endpoint');
        editable(edge.layerId);
        assertEditableElement(edge);
      }
    }
    for (const edge of connections) {
      if (
        (edge.sourceId && removed.has(edge.sourceId)) ||
        (edge.targetId && removed.has(edge.targetId))
      ) {
        editable(edge.layerId);
        assertEditableElement(edge);
        removed.add(edge.id);
      }
    }
    // Specialized references are protected, never silently rewritten or cascaded.
    for (const d of project.documents) {
      if (
        d.domainModels.some((m) =>
          m.references.some((id) => removed.has(id)),
        ) ||
        d.actions.some(
          (a) =>
            (removed.has(a.targetId) &&
              (!actionLink(a) ||
                elementLink(project, a.targetId).state !== 'ready' ||
                Object.keys(a.extensions).length > 0)) ||
            (typeof a.parameters.nodeId === 'string' &&
              removed.has(a.parameters.nodeId)),
        ) ||
        d.animations.some((a) => removed.has(a.targetId)) ||
        d.pages.some((p) =>
          p.relationships.some(
            (r) => removed.has(r.sourceId) || removed.has(r.targetId),
          ),
        )
      )
        throw new EditError('unsupported');
    }
    documents = documents.map((d) => ({
      ...d,
      actions: d.actions.filter((a) => !removed.has(a.targetId)),
    }));
    nodes = nodes.filter((n) => !removed.has(n.id));
    connections = connections.filter((e) => !removed.has(e.id));
  } else if (command.type === 'duplicate' || command.type === 'paste') {
    const clipboard =
      command.type === 'paste'
        ? command
        : copyElements(page, command.ids, project);
    if (command.type === 'paste') editable(command.layerId);
    if (![command.offset.x, command.offset.y].every(Number.isFinite))
      throw new EditError('invalid');
    const ids = new Set(clipboard.nodes.map((n) => n.id));
    const copyId = (id: string) => {
      if (!command.idMap[id]) throw new EditError('invalid');
      return command.idMap[id];
    };
    const copiedNodes = clipboard.nodes.map((n) => {
      assertEditableElement(n);
      if (command.type === 'duplicate') editable(n.layerId);
      const geometry = {
        ...n.geometry,
        x: n.geometry.x + command.offset.x,
        y: n.geometry.y + command.offset.y,
      };
      assertGeometry(geometry, isDrawing(n.kind), false);
      return {
        ...n,
        id: copyId(n.id),
        layerId: command.type === 'paste' ? command.layerId : n.layerId,
        geometry,
      };
    });
    const copiedEdges = clipboard.connections.map((e) => {
      assertEditableElement(e);
      if (command.type === 'duplicate') editable(e.layerId);
      if (
        (e.sourceId && !ids.has(e.sourceId)) ||
        (e.targetId && !ids.has(e.targetId))
      )
        throw new EditError('endpoint');
      return {
        ...e,
        id: copyId(e.id),
        ...(e.sourceId ? { sourceId: copyId(e.sourceId) } : {}),
        ...(e.targetId ? { targetId: copyId(e.targetId) } : {}),
        ...(e.sourcePoint
          ? {
              sourcePoint: {
                ...e.sourcePoint,
                x: e.sourcePoint.x + command.offset.x,
                y: e.sourcePoint.y + command.offset.y,
              },
            }
          : {}),
        ...(e.targetPoint
          ? {
              targetPoint: {
                ...e.targetPoint,
                x: e.targetPoint.x + command.offset.x,
                y: e.targetPoint.y + command.offset.y,
              },
            }
          : {}),
        layerId: command.type === 'paste' ? command.layerId : e.layerId,
        waypoints: e.waypoints.map((p) => ({
          ...p,
          x: p.x + command.offset.x,
          y: p.y + command.offset.y,
        })),
      };
    });
    const sourceIds = [...clipboard.connections, ...clipboard.nodes].map(
      (item) => item.id,
    );
    const order = clipboard.stackIds ?? sourceIds;
    if (
      order.length !== sourceIds.length ||
      new Set(order).size !== order.length ||
      order.some((id) => !sourceIds.includes(id))
    )
      throw new EditError('invalid');
    if (page.extensions[STACK_KEY] !== undefined && !readStackOrder(page))
      throw new EditError('unsupported');
    extensions = {
      ...extensions,
      [STACK_KEY]: {
        version: 1,
        ids: [
          ...orderedElements(page).map((item) => item.id),
          ...order.map(copyId),
        ],
      },
    };
    const actions = (clipboard.actions ?? []).map((a) => {
      if (!ids.has(a.targetId)) throw new EditError('invalid');
      return { ...a, id: copyId(a.id), targetId: copyId(a.targetId) };
    });
    documents = documents.map((d) =>
      d.id === documentId ? { ...d, actions: [...d.actions, ...actions] } : d,
    );
    nodes = [...nodes, ...copiedNodes];
    connections = [...connections, ...copiedEdges];
  } else if (command.type === 'bends') {
    const edge = connections.find((e) => e.id === command.id);
    if (!edge) throw new EditError('endpoint');
    editable(edge.layerId);
    assertEditableElement(edge);
    if (!canBendConnection(edge)) throw new EditError('unsupported');
    if (
      !Array.isArray(command.points) ||
      (command.points.length !== 0 &&
        !editableBendCount(
          readConnection(edge).routing,
          command.points.length,
        )) ||
      !Array.from(command.points).every(validConnectionPoint)
    )
      throw new EditError('invalid');
    const bent = withBends(edge, command.points);
    checkPathChange(page, edge, bent);
    connections = connections.map((e) => (e === edge ? bent : e));
  } else if (command.type === 'updateNode') {
    const n = node(command.id);
    text(command.text);
    if (
      command.textRegions !== undefined &&
      !isTextRegions(command.textRegions, n.kind)
    )
      throw new EditError('invalid');
    if (
      (n.kind === 'table' || n.kind === DATA_CHART_KIND) &&
      (command.richText ||
        (command.textRegions === undefined && command.text !== n.content.text))
    )
      throw new EditError('unsupported');
    const nextRegions = command.textRegions
      ? {
          ...jsonObject(n.extensions[TEXT_REGIONS_KEY]),
          ...structuredClone(command.textRegions),
        }
      : undefined;
    if (nextRegions && command.textRegions) {
      // Known optional fields are authoritative; omitted ones must not linger.
      // Unknown sibling fields remain losslessly preserved.
      for (const key of [
        'titleRichText',
        'cellRichText',
        'merges',
        'columnWidths',
        'rowHeights',
        'formulas',
      ])
        if (!Object.hasOwn(command.textRegions, key))
          delete (nextRegions as Record<string, unknown>)[key];
      if (!isTextRegions(nextRegions, n.kind)) throw new EditError('invalid');
    }
    const nextText =
      command.textRegions?.type === 'table'
        ? tableTextSummary(command.textRegions)
        : command.text;
    if (
      command.richText &&
      (!isRichText(command.richText) ||
        plainText(command.richText) !== command.text)
    )
      throw new EditError('invalid');
    if (!command.richText && readRichText(n) && command.text !== n.content.text)
      throw new EditError('unsupported');
    if (command.geometry)
      assertGeometry(
        command.geometry,
        isDrawing(n.kind),
        command.geometry.width !== n.geometry.width ||
          command.geometry.height !== n.geometry.height,
      );
    if (
      [command.startArrow, command.endArrow].some(
        (v) => v !== undefined && typeof v !== 'boolean',
      )
    )
      throw new EditError('invalid');
    style(command.style);
    if (
      typeof n.content.text !== 'undefined' &&
      typeof n.content.text !== 'string'
    )
      throw new EditError('unsupported');
    nodes = nodes.map((item) =>
      item.id !== n.id
        ? item
        : {
            ...item,
            geometry: command.geometry
              ? { ...item.geometry, ...command.geometry }
              : item.geometry,
            content: { ...item.content, text: nextText },
            extensions: {
              ...item.extensions,
              ...(nextRegions ? { [TEXT_REGIONS_KEY]: nextRegions } : {}),
              ...(command.richText
                ? { [RICH_TEXT_KEY]: richTextJson(command.richText) }
                : {}),
              ...(isDrawing(item.kind) &&
              (command.startArrow !== undefined ||
                command.endArrow !== undefined)
                ? {
                    [LINE_KEY]: {
                      ...jsonObject(item.extensions[LINE_KEY]),
                      version: 1,
                      ...(command.startArrow !== undefined
                        ? { startArrow: command.startArrow }
                        : {}),
                      ...(command.endArrow !== undefined
                        ? { endArrow: command.endArrow }
                        : {}),
                    },
                  }
                : {}),
              [ELEMENT_KEY]: {
                ...updateAppearance(
                  item,
                  ELEMENT_KEY,
                  command.style,
                  resolveAppearance(item, styles),
                ),
                version: 1,
              },
            },
          },
    );
  } else {
    const edge = connections.find((e) => e.id === command.id);
    if (!edge) throw new EditError('endpoint');
    editable(edge.layerId);
    assertEditableElement(edge);
    options(command.options);
    if (
      command.richText &&
      (!isRichText(command.richText) ||
        plainText(command.richText) !== command.options.label)
    )
      throw new EditError('invalid');
    if (
      !command.richText &&
      readRichText(edge) &&
      command.options.label !== readConnection(edge).label
    )
      throw new EditError('unsupported');
    style(command.style);
    let nextEdge = edge;
    if (command.source !== undefined)
      nextEdge = writeEndpoint(nextEdge, 'source', command.source);
    if (command.target !== undefined)
      nextEdge = writeEndpoint(nextEdge, 'target', command.target);
    // A socket belongs to its device. Detach it explicitly before moving
    // this cable to a different device, even if it has a matching port ID.
    const wiring = networkCable(edge);
    if (
      (wiring?.sourcePort && edge.sourceId !== nextEdge.sourceId) ||
      (wiring?.targetPort && edge.targetId !== nextEdge.targetId)
    )
      throw new EditError('endpoint');
    const preserveRoute =
      command.options.routing === readConnection(edge).routing;
    if (!preserveRoute) nextEdge = { ...nextEdge, waypoints: [] };
    const updatedExtension = {
      ...updateAppearance(
        edge,
        CONNECTION_KEY,
        command.style,
        resolveAppearance(edge, styles, CONNECTION_KEY),
      ),
      version: 1,
      ...storedConnectionOptions(command.options),
    };
    if (!preserveRoute || !readConnection(edge).cubicControls)
      Reflect.deleteProperty(updatedExtension, 'cubicControls');
    for (const key of ['lineStyle', 'sourceMarker', 'targetMarker'] as const)
      if (command.options[key] === undefined) delete updatedExtension[key];
    const updated = {
      ...nextEdge,
      extensions: {
        ...edge.extensions,
        ...(command.richText
          ? { [RICH_TEXT_KEY]: richTextJson(command.richText) }
          : {}),
        [CONNECTION_KEY]: updatedExtension,
      },
    };
    if (command.source !== undefined || command.target !== undefined)
      validateEndpoints(page, updated, readConnection(updated));
    else checkPathChange(page, edge, updated);
    connections = connections.map((e) => (e === edge ? updated : e));
  }
  nodes = nodes.map((n) =>
    n.kind === 'freehand' &&
    readFreehand(n) &&
    editableExtension(n.extensions[ELEMENT_KEY]) &&
    n.extensions[FREEHAND_TEXT_KEY] === undefined &&
    ((typeof n.content.text === 'string' && n.content.text.length > 0) ||
      n.extensions[RICH_TEXT_KEY] !== undefined)
      ? {
          ...n,
          extensions: { ...n.extensions, [FREEHAND_TEXT_KEY]: { version: 1 } },
        }
      : n,
  );
  let next: Project = {
    ...project,
    manifest: {
      ...project.manifest,
      updatedAt: new Date(
        Math.max(Date.parse(now), Date.parse(project.manifest.updatedAt)),
      ).toISOString(),
    },
    documents: documents.map((d) =>
      d.id !== documentId
        ? d
        : {
            ...d,
            pages: d.pages.map((p) =>
              p.id !== pageId ? p : { ...p, nodes, connections, extensions },
            ),
          },
    ),
  };
  if (
    !next.manifest.requiredFeatures.includes(PARTS_FEATURE) &&
    nodes.some((n) => n.extensions[PARTS_KEY] !== undefined)
  )
    next.manifest.requiredFeatures = [
      ...next.manifest.requiredFeatures,
      PARTS_FEATURE,
    ];
  if (
    !next.manifest.requiredFeatures.includes(BRUSH_FEATURE) &&
    nodes.some((n) => n.extensions[BRUSH_KEY] !== undefined)
  )
    next.manifest.requiredFeatures = [
      ...next.manifest.requiredFeatures,
      BRUSH_FEATURE,
    ];
  if (
    !next.manifest.requiredFeatures.includes(EXTERNAL_SYMBOLS_FEATURE) &&
    nodes.some((n) => n.extensions[EXTERNAL_SYMBOL_KEY] !== undefined)
  )
    next.manifest.requiredFeatures = [
      ...next.manifest.requiredFeatures,
      EXTERNAL_SYMBOLS_FEATURE,
    ];
  if (
    !next.manifest.requiredFeatures.includes(ARTWORK_FEATURE) &&
    nodes.some((n) => n.extensions[ARTWORK_KEY] !== undefined)
  )
    next.manifest.requiredFeatures = [
      ...next.manifest.requiredFeatures,
      ARTWORK_FEATURE,
    ];
  if (
    !next.manifest.requiredFeatures.includes(CONNECTION_CURVES_FEATURE) &&
    connections.some((edge) => readConnection(edge).cubicControls)
  )
    next.manifest.requiredFeatures = [
      ...next.manifest.requiredFeatures,
      CONNECTION_CURVES_FEATURE,
    ];
  if ('link' in command && command.link !== undefined) {
    try {
      next = writeElementLink(next, command.id, command.link);
    } catch {
      throw new EditError('unsupported');
    }
  }
  if (
    next.documents.some((d) =>
      d.pages.some(
        (p) =>
          p.nodes.some((node) => node.kind === 'junction') ||
          p.connections.some((edge) => {
            const raw = jsonObject(edge.extensions[CONNECTION_KEY]);
            return raw.version === 1 && hasConnectionPorts(raw);
          }),
      ),
    ) &&
    !next.manifest.requiredFeatures.includes(CONNECTION_PORTS_FEATURE)
  )
    next = {
      ...next,
      manifest: {
        ...next.manifest,
        requiredFeatures: [
          ...next.manifest.requiredFeatures,
          CONNECTION_PORTS_FEATURE,
        ],
      },
    };
  if (
    next.documents.some((d) =>
      d.pages.some((p) =>
        p.connections.some((edge) => {
          const raw = jsonObject(edge.extensions[CONNECTION_KEY]);
          return raw.version === 1 && hasConnectionDecorations(raw);
        }),
      ),
    ) &&
    !next.manifest.requiredFeatures.includes(CONNECTION_DECORATIONS_FEATURE)
  )
    next = {
      ...next,
      manifest: {
        ...next.manifest,
        requiredFeatures: [
          ...next.manifest.requiredFeatures,
          CONNECTION_DECORATIONS_FEATURE,
        ],
      },
    };
  if (
    !next.manifest.requiredFeatures.includes(TRIANGLE_MARKERS_FEATURE) &&
    next.documents.some((d) =>
      d.pages.some((p) =>
        p.connections.some((edge) =>
          hasTriangleMarker(edge.extensions[CONNECTION_KEY]),
        ),
      ),
    )
  ) {
    next = {
      ...next,
      manifest: {
        ...next.manifest,
        requiredFeatures: [
          ...next.manifest.requiredFeatures,
          TRIANGLE_MARKERS_FEATURE,
        ],
      },
    };
  }
  if (
    next.documents.some((d) =>
      d.pages.some((p) =>
        p.nodes.some((n) =>
          hasTableCalculations(n.extensions[TEXT_REGIONS_KEY]),
        ),
      ),
    ) &&
    !next.manifest.requiredFeatures.includes(TABLE_CALCULATION_FEATURE)
  ) {
    next = {
      ...next,
      manifest: {
        ...next.manifest,
        requiredFeatures: [
          ...next.manifest.requiredFeatures,
          TABLE_CALCULATION_FEATURE,
        ],
      },
    };
  }
  if (
    next.documents.some((d) =>
      d.pages.some((p) =>
        p.nodes.some((n) => n.extensions[FREEHAND_TEXT_KEY] !== undefined),
      ),
    ) &&
    !next.manifest.requiredFeatures.includes(FREEHAND_TEXT_FEATURE)
  )
    next = {
      ...next,
      manifest: {
        ...next.manifest,
        requiredFeatures: [
          ...next.manifest.requiredFeatures,
          FREEHAND_TEXT_FEATURE,
        ],
      },
    };
  if (
    next.documents.some((d) =>
      d.pages.some((p) =>
        p.connections.some(
          (edge) =>
            edge.sourceId === undefined ||
            edge.targetId === undefined ||
            readConnection(edge).startArrow === true,
        ),
      ),
    ) &&
    !next.manifest.requiredFeatures.includes(FLOATING_CONNECTIONS_FEATURE)
  )
    next = {
      ...next,
      manifest: {
        ...next.manifest,
        requiredFeatures: [
          ...next.manifest.requiredFeatures,
          FLOATING_CONNECTIONS_FEATURE,
        ],
      },
    };
  if (
    next.documents.some((d) =>
      d.pages.some((p) =>
        p.nodes.some((n) => n.extensions[TEXT_REGIONS_KEY] !== undefined),
      ),
    ) &&
    !next.manifest.requiredFeatures.includes(TEXT_REGIONS_FEATURE)
  ) {
    next = {
      ...next,
      manifest: {
        ...next.manifest,
        requiredFeatures: [
          ...next.manifest.requiredFeatures,
          TEXT_REGIONS_FEATURE,
        ],
      },
    };
  }
  if (
    next.documents.some((d) =>
      d.pages.some((p) =>
        p.nodes.some((n) =>
          hasAdvancedTextRegions(n.extensions[TEXT_REGIONS_KEY]),
        ),
      ),
    ) &&
    !next.manifest.requiredFeatures.includes(ADVANCED_TEXT_REGIONS_FEATURE)
  ) {
    next = {
      ...next,
      manifest: {
        ...next.manifest,
        requiredFeatures: [
          ...next.manifest.requiredFeatures,
          ADVANCED_TEXT_REGIONS_FEATURE,
        ],
      },
    };
  }
  if (
    next.documents.some((d) =>
      d.pages.some((p) =>
        p.nodes.some(
          (n) =>
            n.geometry.flipX !== undefined || n.geometry.flipY !== undefined,
        ),
      ),
    ) &&
    !next.manifest.requiredFeatures.includes('node-reflection-v1')
  ) {
    next = {
      ...next,
      manifest: {
        ...next.manifest,
        requiredFeatures: [
          ...next.manifest.requiredFeatures,
          'node-reflection-v1',
        ],
      },
    };
  }
  if (
    (command.type === 'insert' && isSwimlaneKind(command.kind)) ||
    (command.type === 'paste' &&
      command.nodes.some((node) => isSwimlaneKind(node.kind)))
  )
    next = withSwimlaneFeature(next);
  if (
    command.type === 'insertChart' ||
    command.type === 'updateChart' ||
    (command.type === 'paste' &&
      command.nodes.some((node) => node.kind === DATA_CHART_KIND))
  )
    next = withDataChartFeature(next);
  if (
    (command.type === 'network' ||
      command.type === 'paste' ||
      (command.type === 'connect' && command.network !== undefined)) &&
    !next.manifest.requiredFeatures.includes(NETWORK_FEATURE) &&
    (nodes.some((n) => n.extensions[NETWORK_KEY] !== undefined) ||
      connections.some((e) => e.extensions[NETWORK_KEY] !== undefined))
  )
    next = {
      ...next,
      manifest: {
        ...next.manifest,
        requiredFeatures: [...next.manifest.requiredFeatures, NETWORK_FEATURE],
      },
    };
  validateProject(next);
  return next;
}

export function assertGeometry(
  g: Geometry,
  line = false,
  minimum = true,
): void {
  if (
    ['flipX', 'flipY'].some(
      (key) => g[key] !== undefined && typeof g[key] !== 'boolean',
    ) ||
    ![g.x, g.y, g.width, g.height, g.rotation].every(
      (v) => Number.isFinite(v) && Math.abs(v) <= 1e12,
    ) ||
    g.width < (minimum ? MIN_SIZE : 0) ||
    g.height < (minimum ? (line ? 1 : MIN_SIZE) : 0)
  )
    throw new EditError('invalid');
}
export function copyElements(
  page: Page,
  selected: readonly string[],
  project?: Project,
): {
  nodes: Node[];
  connections: Connection[];
  stackIds: string[];
  actions: Action[];
} {
  const ids = new Set(selected),
    layers = layerStates(page.layers);
  const nodes = page.nodes.filter((n) => ids.has(n.id));
  const nodeIds = new Set(nodes.map((n) => n.id));
  const connections = page.connections.filter(
    (e) =>
      ids.has(e.id) ||
      ((e.sourceId !== undefined || e.targetId !== undefined) &&
        (!e.sourceId || nodeIds.has(e.sourceId)) &&
        (!e.targetId || nodeIds.has(e.targetId))),
  );
  for (const item of [...nodes, ...connections]) {
    if (!layers.get(item.layerId)?.editable) throw new EditError('layer');
    assertEditableElement(item);
  }
  if (
    (!nodes.length && !connections.length) ||
    connections.some(
      (e) =>
        (e.sourceId !== undefined && !nodeIds.has(e.sourceId)) ||
        (e.targetId !== undefined && !nodeIds.has(e.targetId)),
    )
  )
    throw new EditError('endpoint');
  const copied = new Set([...nodes, ...connections].map((item) => item.id));
  const actions =
    project?.documents
      .flatMap((d) => d.actions)
      .filter((a) => nodeIds.has(a.targetId)) ?? [];
  // Unknown action semantics may contain identities we cannot safely remap.
  if (
    actions.some(
      (a) =>
        !actionLink(a) || elementLink(project!, a.targetId).state !== 'ready',
    )
  )
    throw new EditError('unsupported');
  return {
    nodes,
    connections,
    actions,
    stackIds: orderedElements(page)
      .filter((item) => copied.has(item.id))
      .map((item) => item.id),
  };
}
export function renameProject(
  project: Project,
  name: string,
  now: string,
): Project {
  const title = name.trim();
  if (
    !title ||
    title.length > 1024 ||
    Array.from(title).some(
      (c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127,
    )
  )
    throw new EditError('invalid');
  if (title === project.manifest.title) return project;
  const next = {
    ...project,
    manifest: {
      ...project.manifest,
      title,
      updatedAt: new Date(
        Math.max(Date.parse(now), Date.parse(project.manifest.updatedAt)),
      ).toISOString(),
    },
  };
  validateProject(next);
  return next;
}
