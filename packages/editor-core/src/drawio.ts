import {
  createProject,
  exportProject,
  ARTWORK_FEATURE,
  ARTWORK_KEY,
  synchronizeIndexes,
  validateProject,
  type Action,
  type Connection,
  type Node,
  type Page,
  type Project,
  type Point,
  FLOATING_CONNECTIONS_FEATURE,
  CONNECTION_DECORATIONS_FEATURE,
  CONNECTION_PORTS_FEATURE,
  TRIANGLE_MARKERS_FEATURE,
  hasTriangleMarker,
  hasConnectionPorts,
  isSwimlaneKind,
  SWIMLANES_FEATURE,
  TEXT_REGIONS_KEY,
  TEXT_REGIONS_FEATURE,
  ADVANCED_TEXT_REGIONS_FEATURE,
} from '@koxora/project';
import { fitBounds } from './viewport';
import { buildScene } from './scene';
import { STACK_KEY } from './stacking';
import { LINK_KEY } from './links';
import { MIN_SIZE } from './interaction';
import { connectionPath, type ConnectionOptions } from './connections';
import { CONNECTION_KEY, ELEMENT_KEY, type ShapeKind } from './shapes';
import { drawioDevice, type DrawioDeviceMode } from './drawio-devices';
import { appendCaption, type DrawioLabel } from './drawio-label';
import { RICH_TEXT_KEY, richTextJson } from './rich-text';
import { DrawioStyle, decimal } from './drawio-style';
import {
  DrawioImages,
  type DrawioArtworkDecoder,
  type DrawioPicture,
} from './drawio-artwork';
import {
  DrawioBudget,
  drawioBytes,
  drawioPages,
  DrawioError,
  requireInput,
  withinBudget,
  onlyElements,
} from './drawio-source';
export { DrawioError, drawioBytes } from './drawio-source';
export type { DrawioDeviceMode } from './drawio-devices';

type LaneConversion = 'native' | 'disabled' | 'unsupported';
type LaneFold = 'unavailable' | 'expandable' | 'expanded';
interface LaneOptions {
  useLanes?: boolean;
  expandLanes?: boolean;
}

export interface DrawioReport {
  total: number;
  // Only for the import preview. Source IDs never become project references.
  changes: {
    id: string;
    properties: string[];
    elementId?: string;
    device?: ShapeKind;
    lane?: LaneConversion;
    fold?: LaneFold;
  }[];
  pageLinks: { id: string; pageIndex: number }[];
  skippedLinks: number;
  formattedLabels: number;
  embeddedImages: number;
  skippedImages: number;
}
export interface DrawioImport {
  project: Project;
  reports: DrawioReport[];
}
interface Cell {
  id: string;
  parent: string | null;
  xml: Element;
  geometry?: Element;
  label: DrawioLabel;
  image?: DrawioPicture | null;
  device?: ShapeKind;
  lane?: LaneConversion;
  fold?: LaneFold;
  destination: string | null;
  style: DrawioStyle;
  edge: boolean;
  vertex: boolean;
  group: boolean;
  native: string;
  captionOwner?: string;
}
const idPattern = /^[^\s\p{Cc}]{1,256}$/u;
// Missing, unsupported and recognized links stay distinct. Never parse a URL,
// decode a second time or keep the source action as native project data.
function pageDestination(wrapper: Element, xml: Element) {
  const outer = wrapper !== xml ? wrapper.getAttribute('link') : null;
  const inner = xml.getAttribute('link');
  if (outer !== null && inner !== null) return '';
  const raw = outer ?? inner;
  if (raw === null) return null;
  return /^data:page\/id,([\p{L}\p{N}_.-]{1,256})$/u.exec(raw)?.[1] ?? '';
}

function readCell(wrapper: Element, makeId: () => string): Cell {
  const wrapped = wrapper.tagName !== 'mxCell';
  if (wrapped)
    requireInput(
      ['object', 'UserObject'].includes(wrapper.tagName) &&
        onlyElements(wrapper).length === 1,
    );
  const xml = wrapped ? wrapper.children[0] : wrapper;
  requireInput(xml.tagName === 'mxCell');
  const id = wrapper.getAttribute('id') ?? xml.getAttribute('id');
  requireInput(
    id &&
      idPattern.test(id) &&
      (!xml.hasAttribute('id') || xml.getAttribute('id') === id),
  );
  const style = new DrawioStyle(xml.getAttribute('style') ?? '');
  if (
    wrapped &&
    (Array.from(wrapper.attributes).some(
      (a) => !['id', 'label', 'link'].includes(a.name),
    ) ||
      (wrapper.hasAttribute('label') && xml.hasAttribute('value')))
  )
    style.losses.add('object');
  const raw = wrapper.getAttribute('label') ?? xml.getAttribute('value') ?? '';
  const edge = xml.getAttribute('edge') === '1',
    vertex = xml.getAttribute('vertex') === '1';
  requireInput(!edge || !vertex);
  const fields = [
    'id',
    'link',
    'value',
    'parent',
    'style',
    'vertex',
    'edge',
    'visible',
    'source',
    'target',
    'connectable',
    'collapsed',
    'locked',
  ];
  if (Array.from(xml.attributes).some((a) => !fields.includes(a.name)))
    style.losses.add('metadata');
  if (xml.getAttribute('connectable') === '0') style.losses.add('connectable');
  if (xml.getAttribute('collapsed') === '1') style.losses.add('collapsed');
  const children = onlyElements(xml);
  requireInput(
    children.length <= 1 && children.every((c) => c.tagName === 'mxGeometry'),
  );
  return {
    id,
    xml,
    parent: xml.getAttribute('parent'),
    label: { text: raw },
    destination: pageDestination(wrapper, xml),
    geometry: children[0],
    style,
    edge,
    vertex,
    group: vertex && style.get('shape') === 'group',
    native: makeId(),
  };
}

function point(el: Element, origin: Point = { x: 0, y: 0 }): Point {
  return boundedPoint({
    x: origin.x + decimal(el.getAttribute('x')),
    y: origin.y + decimal(el.getAttribute('y')),
  });
}
function boundedPoint<T extends Point>(p: T) {
  withinBudget(Math.abs(p.x) <= 1e8 && Math.abs(p.y) <= 1e8);
  return p;
}
interface Location extends Point {
  layerId: string;
  laneLayer: string | null;
  hidden: boolean;
  width: number;
  height: number;
  depth: number;
  rotated: boolean;
}

function hiddenCell(xml: Element) {
  const visible = xml.getAttribute('visible');
  return visible === '0' || visible === 'false';
}

// Folding in mxGraph swaps dimensions at the cell's *current* position.
// The stored x/y can predate a move. Rotated frames need a different pivot.
function expandedLaneSize(cell: Cell, parent: Location) {
  const g = cell.geometry;
  if (
    !g ||
    cell.lane === 'unsupported' ||
    parent.hidden ||
    parent.rotated ||
    hiddenCell(cell.xml) ||
    g.getAttribute('relative') === '1' ||
    cell.style.losses.has('rotation') ||
    decimal(cell.style.get('rotation'))
  )
    return;
  const bounds = Array.from(g.children).filter(
    (child) => child.getAttribute('as') === 'alternateBounds',
  );
  if (bounds.length !== 1 || bounds[0].tagName !== 'mxRectangle') return;
  const rect = bounds[0];
  if (rect.childElementCount || rect.textContent?.trim()) return;
  // An unusable optional size must not prevent importing the folded original.
  try {
    const width = decimal(rect.getAttribute('width'));
    const height = decimal(rect.getAttribute('height'));
    if (width >= MIN_SIZE && height >= MIN_SIZE) return { width, height };
  } catch (error) {
    if (!(error instanceof DrawioError)) throw error;
  }
}

function geometry(cell: Cell, parent: Location) {
  const g = cell.geometry;
  requireInput(g);
  const relative = g.getAttribute('relative') === '1';
  const position = point(g);
  const offsets = onlyElements(g).filter((child) => {
    if (child.tagName === 'mxPoint' && child.getAttribute('as') === 'offset')
      return true;
    cell.style.losses.add('geometry');
    return false;
  });
  requireInput(offsets.length <= 1);
  const offset = offsets.length ? point(offsets[0]) : { x: 0, y: 0 };
  if (relative || offsets.length || parent.rotated)
    cell.style.losses.add('position');
  const width = decimal(g.getAttribute('width')),
    height = decimal(g.getAttribute('height'));
  requireInput(width >= 0 && height >= 0);
  if (width < MIN_SIZE || height < MIN_SIZE) cell.style.losses.add('size');
  return boundedPoint({
    x:
      parent.x + (relative ? position.x * parent.width + offset.x : position.x),
    y:
      parent.y +
      (relative ? position.y * parent.height + offset.y : position.y),
    width: Math.max(width, MIN_SIZE),
    height: Math.max(height, MIN_SIZE),
    rotation: decimal(cell.style.get('rotation')),
    ...(cell.style.flag('flipH') && { flipX: true }),
    ...(cell.style.flag('flipV') && { flipY: true }),
  });
}

function addEdge(
  page: Page,
  cell: Cell,
  loc: Location,
  nodes: Map<string, Node>,
) {
  const { style, xml, geometry: g } = cell;
  const waypoints: Point[] = [];
  const ends = new Map<string, Point>();
  if (g) {
    if (decimal(g.getAttribute('x')) || decimal(g.getAttribute('y')))
      style.losses.add('label');
    let points = false;
    for (const child of onlyElements(g)) {
      const role = child.getAttribute('as') ?? '';
      if (child.tagName === 'Array' && role === 'points') {
        requireInput(!points);
        points = true;
        const items = onlyElements(child);
        withinBudget(items.length <= 128);
        for (const item of items) {
          requireInput(item.tagName === 'mxPoint');
          waypoints.push(point(item, loc));
        }
      } else if (
        child.tagName === 'mxPoint' &&
        ['sourcePoint', 'targetPoint'].includes(role)
      ) {
        requireInput(!ends.has(role));
        ends.set(role, point(child, loc));
      } else style.losses.add('geometry');
    }
  }
  function endpoint(which: 'source' | 'target') {
    const id = xml.getAttribute(which);
    const free = ends.get(which + 'Point');
    if (id !== null) {
      const node = nodes.get(id);
      requireInput(node);
      if (free) style.losses.add(which + 'Point');
      return { id: node.id };
    }
    requireInput(free);
    return { point: free };
  }
  const from = endpoint('source'),
    to = endpoint('target');
  const sourceMarker = style.marker(true),
    targetMarker = style.marker(false);
  const arrow = (marker: string) =>
    ['arrow', 'triangle', 'open-arrow'].includes(marker);
  const routing = style.routing();
  let sourceAnchor: ConnectionOptions['sourceAnchor'] = style.anchor(
      true,
      !!from.id,
    ),
    targetAnchor: ConnectionOptions['targetAnchor'] = style.anchor(
      false,
      !!to.id,
    );
  const sourceNode = nodes.get(xml.getAttribute('source') ?? '');
  const a = sourceNode ?? from.point!;
  const b = nodes.get(xml.getAttribute('target') ?? '') ?? to.point!;
  if (from.id && from.id === to.id && waypoints.length === 0 && sourceNode) {
    const { x, y, width, height } = sourceNode.geometry;
    const gutter = Math.max(width, height) * 0.6 + 32;
    waypoints.push(
      { x: x + width + gutter, y: y + height / 2 },
      ...(routing === 'orthogonal'
        ? [{ x: x + width + gutter, y: y - gutter }]
        : []),
      { x: x + width / 2, y: y - gutter },
    );
    style.losses.add('loop');
  }
  if (routing === 'orthogonal' && waypoints.length) {
    // Native manual routes are polylines. Add explicit bends for diagonal
    // spans through draw.io hints and retain the authored points in order.
    function side(node: Node, via: Point) {
      const g = node.geometry,
        dx = via.x - g.x - g.width / 2,
        dy = via.y - g.y - g.height / 2;
      if (g.rotation || g.flipX || g.flipY) style.losses.add('rotation');
      if (Math.abs(dx) >= Math.abs(dy))
        return dx >= 0 ? ('east' as const) : ('west' as const);
      return dy >= 0 ? ('south' as const) : ('north' as const);
    }
    const targetNode = nodes.get(xml.getAttribute('target') ?? '');
    if (sourceNode && sourceAnchor === 'auto')
      sourceAnchor = side(sourceNode, waypoints[0]);
    if (targetNode && targetAnchor === 'auto')
      targetAnchor = side(targetNode, waypoints.at(-1)!);
    const options: ConnectionOptions = {
      sourceAnchor,
      targetAnchor,
      arrow: false,
      label: '',
      routing: 'orthogonal' as const,
    };
    const { points } = connectionPath(a, b, options, waypoints);
    const bends: Point[] = [];
    for (let i = 1; i < points.length; i++) {
      const left = points[i - 1],
        right = points[i];
      if (
        Math.abs(left.x - right.x) > 1e-6 &&
        Math.abs(left.y - right.y) > 1e-6
      ) {
        const horizontal =
          Math.abs(left.x - right.x) >= Math.abs(left.y - right.y);
        bends.push(
          horizontal ? { x: right.x, y: left.y } : { x: left.x, y: right.y },
        );
        style.losses.add('edgeStyle');
      }
      if (i < points.length - 1) bends.push({ ...right });
    }
    waypoints.splice(0, waypoints.length, ...bends);
  }
  if (waypoints.length === 1 && routing !== 'curved') {
    // Collinear subdivision gives the native editor its two bend handles.
    const { points } = connectionPath(
      a,
      b,
      { sourceAnchor, targetAnchor, arrow: false, label: '', routing },
      waypoints,
    );
    const first = points[0],
      mid = waypoints[0];
    waypoints.unshift({ x: (first.x + mid.x) / 2, y: (first.y + mid.y) / 2 });
    style.losses.add('waypoints');
  }
  if (waypoints.length > 2 || (waypoints.length && routing === 'curved'))
    style.losses.add('waypoints');
  const connection: Connection = {
    id: cell.native,
    layerId: loc.layerId,
    relationType: 'connection',
    waypoints,
    ...(from.id ? { sourceId: from.id } : { sourcePoint: from.point }),
    ...(to.id ? { targetId: to.id } : { targetPoint: to.point }),
    extensions: {
      [CONNECTION_KEY]: {
        version: 1,
        sourceMarker,
        targetMarker,
        startArrow: arrow(sourceMarker),
        arrow: arrow(targetMarker),
        sourceAnchor,
        targetAnchor,
        routing,
        label: cell.label.text,
        lineStyle: style.flag('dashed') ? 'dashed' : 'solid',
        style: style.appearance(true),
      },
    },
  };
  page.connections.push(connection);
  return connection;
}

interface ReportRow {
  id: string;
  formatted?: boolean;
  properties: string[];
  destination: string | null;
  node?: Node;
  device?: ShapeKind;
  lane?: LaneConversion;
  fold?: LaneFold;
  edge?: Connection;
  captionOwner?: string;
}

// Edges between lanes usually belong to the pool or the source layer.
// In Studio the parent layer paints first, even if its edges come last
// in the XML. Keep its visibility and lock via a shared foreground child.
function laneConnections(
  page: Page,
  locations: Map<string, Location>,
  makeId: () => string,
) {
  const order = new Map(page.layers.map((layer, index) => [layer.id, index]));
  const foreground = new Map<string, string>();
  return (cell: Cell, origin: Location) => {
    const owner = origin.layerId;
    const covered = ['source', 'target'].some((end) => {
      const id = cell.xml.getAttribute(end);
      const lane = id && locations.get(id)?.laneLayer;
      return lane && order.get(lane)! > order.get(owner)!;
    });
    if (!covered) return origin;
    let layerId = foreground.get(owner);
    if (!layerId) {
      withinBudget(page.layers.length < 256);
      layerId = makeId();
      foreground.set(owner, layerId);
      page.layers.push({
        id: layerId,
        parentId: owner,
        title:
          '↗ ' +
          page.layers[order.get(owner)!].title
            .slice(0, 254)
            .replace(/[\uD800-\uDBFF]$/, ''),
        locked: false,
        visible: true,
        extensions: {},
      });
    }
    cell.style.losses.add('layer');
    return { ...origin, layerId };
  };
}

async function convert(
  model: Element,
  page: Page,
  makeId: () => string,
  features: Set<string>,
  remaining: number,
  images: DrawioImages,
  deviceMode: DrawioDeviceMode,
  { useLanes = true, expandLanes = false }: LaneOptions,
) {
  const roots = onlyElements(model);
  requireInput(roots.length === 1 && roots[0].tagName === 'root');
  const items = onlyElements(roots[0]);
  withinBudget(items.length <= Math.min(1024, remaining));
  const cells = new Map<string, Cell>(),
    parents = new Set<string>(),
    attachments = new Set<string>();
  for (const item of items) {
    const cell = readCell(item, makeId);
    requireInput(!cells.has(cell.id));
    cells.set(cell.id, cell);
    if (cell.parent !== null) parents.add(cell.parent);
    for (const end of ['source', 'target']) {
      const ref = cell.xml.getAttribute(end);
      if (ref !== null) {
        requireInput(cell.edge);
        attachments.add(ref);
      }
    }
  }
  // Edge captions can precede their owner in the XML. Resolve inherited
  // alignment after indexing all cells and before combining any captions.
  for (const cell of cells.values()) {
    const parent = cell.parent === null ? undefined : cells.get(cell.parent);
    cell.label = cell.style.text(
      cell.label.text,
      parent?.edge ? parent.style.alignment() : undefined,
    );
    if (cell.vertex && cell.style.get('shape') === 'image')
      cell.image = await images.read(cell.style);
  }
  const rootCells = [...cells.values()].filter((c) => c.parent === null);
  requireInput(
    rootCells.length === 1 && !rootCells[0].vertex && !rootCells[0].edge,
  );
  const root = rootCells[0];
  const width = decimal(model.getAttribute('pageWidth'), page.size.width);
  const height = decimal(model.getAttribute('pageHeight'), page.size.height);
  requireInput(width > 0 && height > 0);
  page.size = { width, height };
  page.layers = [];
  const nodes = new Map<string, Node>(),
    locations = new Map<string, Location>();
  const visiting = new Set<string>();
  function resolve(cell: Cell, depth = 0): Location {
    const known = locations.get(cell.id);
    if (known) return known;
    withinBudget(depth < 24);
    requireInput(cell.parent !== null && !visiting.has(cell.id));
    visiting.add(cell.id);
    const parent = cells.get(cell.parent);
    requireInput(parent);
    if (parent.edge) {
      requireInput(
        cell.vertex &&
          cell.style.get('shape') === 'edgeLabel' &&
          !parents.has(cell.id) &&
          !attachments.has(cell.id),
      );
      const edgeLocation = resolve(parent, depth + 1);
      if (
        hiddenCell(cell.xml) ||
        parent.xml.getAttribute('collapsed') === '1' ||
        cell.style.hiddenLabel()
      )
        cell.style.losses.add('hiddenLabel');
      else {
        if (cell.label.text.trim()) cell.captionOwner = parent.native;
        parent.label = appendCaption(
          parent.label,
          cell.label,
          parent.style.alignment(),
        );
      }
      cell.style.losses.add('edgeLabel');
      visiting.delete(cell.id);
      locations.set(cell.id, edgeLocation);
      return edgeLocation;
    }
    const layer = !cell.vertex && !cell.edge;
    requireInput(parent !== root || layer);
    const origin: Location =
      parent === root
        ? {
            x: 0,
            y: 0,
            width,
            height,
            layerId: '',
            laneLayer: null,
            hidden: false,
            rotated: false,
            depth: 0,
          }
        : resolve(parent, depth + 1);
    const { style, xml } = cell;
    const locked = style.flag('locked') || xml.getAttribute('locked') === '1';
    let kind: ShapeKind = 'rectangle';
    if (cell.vertex && cell.image === undefined) {
      cell.device = drawioDevice(style, deviceMode);
      kind = cell.device ?? style.shape();
      if (isSwimlaneKind(kind)) {
        cell.lane = useLanes ? 'native' : 'disabled';
        if (useLanes) features.add(SWIMLANES_FEATURE);
        else kind = 'container';
      } else if (style.get('shape') === 'swimlane') cell.lane = 'unsupported';
    }
    const collapsed = xml.getAttribute('collapsed') === '1';
    let size: Pick<Location, 'width' | 'height'> | undefined;
    if (cell.lane && collapsed) {
      const saved = expandedLaneSize(cell, origin);
      if (saved && expandLanes) {
        size = saved;
        cell.fold = 'expanded';
      } else cell.fold = saved ? 'expandable' : 'unavailable';
    }
    const visible =
      !hiddenCell(xml) && (!collapsed || cell.fold === 'expanded');
    let layerId = origin.layerId;
    if (
      layer ||
      cell.group ||
      !visible ||
      locked ||
      (!cell.edge && (parents.has(cell.id) || (cell.lane && parent.vertex)))
    ) {
      withinBudget(page.layers.length < 256);
      layerId = layer ? cell.native : makeId();
      const title = layer || visible ? cell.label.text.trim() : '';
      const name =
        !title || (collapsed && title.length > 256) ? cell.id : title;
      withinBudget(name.length <= 256);
      page.layers.push({
        id: layerId,
        title: name,
        visible,
        locked,
        ...(origin.layerId && { parentId: origin.layerId }),
        extensions: {},
      });
      if (!layer) style.losses.add('layer');
    }
    withinBudget(origin.depth < 24);
    let loc = {
      ...origin,
      layerId,
      hidden: origin.hidden || !visible,
      depth: origin.depth + 1,
    };
    if (cell.vertex) {
      const shape = { ...geometry(cell, origin), ...size };
      if (cell.image) {
        features.add(ARTWORK_FEATURE);
        const aspect = style.get('imageAspect') ?? '1';
        if (
          aspect !== '0' &&
          (aspect !== '1' ||
            Math.abs(shape.width / shape.height - cell.image.ratio) > 1e-6)
        )
          style.losses.add('imageAspect');
      }
      if (shape.flipX || shape.flipY) features.add('node-reflection-v1');
      loc = {
        ...loc,
        ...shape,
        ...(cell.lane && { laneLayer: layerId }),
        rotated:
          origin.rotated || !!shape.rotation || !!shape.flipX || !!shape.flipY,
      };
      if (!cell.group || cell.label.text || attachments.has(cell.id)) {
        nodes.set(cell.id, {
          id: cell.native,
          kind,
          geometry: shape,
          layerId,
          content: { text: cell.label.text },
          metadata: {},
          assetIds: cell.image ? [cell.image.asset.id] : [],
          dataBindings: [],
          extensions: {
            ...(cell.image && { [ARTWORK_KEY]: { version: 1 } }),
            [ELEMENT_KEY]: {
              version: 1,
              style: style.nodeAppearance(
                kind,
                kind === 'text' || cell.group,
                !!cell.image,
              ),
            },
          },
        });
      }
    } else if (layer) {
      if (cell.geometry) style.losses.add('geometry');
      if (cell.label.richText) style.losses.add('html');
    }
    visiting.delete(cell.id);
    locations.set(cell.id, loc);
    return loc;
  }
  const objects = [...cells.values()].filter((c) => c !== root);
  for (const cell of objects) resolve(cell);
  requireInput(page.layers.length);
  const edgeLocation = laneConnections(page, locations, makeId);
  const rows: ReportRow[] = [];
  for (const cell of objects) {
    const node = nodes.get(cell.id);
    if (node) page.nodes.push(node);
    const edge = cell.edge
      ? addEdge(page, cell, edgeLocation(cell, locations.get(cell.id)!), nodes)
      : undefined;
    const owner = node ?? edge;
    if (
      node &&
      cell.lane &&
      node.kind === 'container' &&
      parents.has(cell.id) &&
      cell.label.text
    ) {
      // Pool titles belong above the child lanes, which cover the body.
      features.add(TEXT_REGIONS_FEATURE);
      if (cell.label.richText) features.add(ADVANCED_TEXT_REGIONS_FEATURE);
      node.content.text = '';
      node.extensions[TEXT_REGIONS_KEY] = {
        version: 1,
        type: 'container',
        title: cell.label.text,
        ...(cell.label.richText && {
          titleRichText: richTextJson(cell.label.richText),
        }),
      };
    } else if (owner && cell.label.richText)
      owner.extensions[RICH_TEXT_KEY] = richTextJson(cell.label.richText);
    rows.push({
      id: cell.id,
      properties: cell.style.finish(),
      formatted: !!owner && !!cell.label.richText,
      destination: cell.destination,
      node,
      device: cell.device,
      lane: cell.lane,
      fold: cell.fold,
      edge,
      captionOwner: cell.captionOwner,
    });
  }
  page.extensions[STACK_KEY] = {
    version: 1,
    ids: objects.filter((c) => c.edge || nodes.has(c.id)).map((c) => c.native),
  };
  for (const edge of page.connections) {
    features.add(CONNECTION_DECORATIONS_FEATURE);
    const data = edge.extensions[CONNECTION_KEY];
    if (!edge.sourceId || !edge.targetId || cellHasStartArrow(data))
      features.add(FLOATING_CONNECTIONS_FEATURE);
    if (hasConnectionPorts(data)) features.add(CONNECTION_PORTS_FEATURE);
    if (hasTriangleMarker(data)) features.add(TRIANGLE_MARKERS_FEATURE);
  }
  const camera = fitBounds(buildScene(page).bounds, {
    width: 920,
    height: 600,
  });
  page.viewport = { ...camera, zoom: Math.min(1, camera.zoom) };
  if (root.destination !== null)
    rows.push({ id: root.id, properties: [], destination: root.destination });
  const properties = ['background', 'backgroundImage'].filter((key) =>
    model.hasAttribute(key),
  );
  if (decimal(model.getAttribute('pageScale'), 1) !== 1)
    properties.push('pageScale');
  // Whitespace keeps the model report distinct from every valid cell ID.
  if (properties.length)
    rows.push({ id: '<mxGraphModel …>', properties, destination: null });
  return rows;
}

// Resolve forward and backward references only after all pages have fresh IDs.
// The index belongs to this file, even when appending to an existing document.
function finishReport(
  rows: ReportRow[],
  destinations: Map<string, { pageIndex: number; pageId: string }>,
  actions: Action[],
  makeId: () => string,
): DrawioReport {
  const report: DrawioReport = {
    total: rows.length,
    changes: [],
    pageLinks: [],
    skippedLinks: 0,
    formattedLabels: 0,
    embeddedImages: 0,
    skippedImages: 0,
  };
  for (const {
    id,
    properties,
    formatted,
    destination,
    node,
    device,
    lane,
    fold,
    edge,
    captionOwner,
  } of rows) {
    if (formatted) report.formattedLabels++;
    if (node?.extensions[ARTWORK_KEY]) report.embeddedImages++;
    if (properties.includes('image')) report.skippedImages++;
    if (destination !== null) {
      const target = destinations.get(destination);
      if (target && (node || edge)) {
        const { pageId, pageIndex } = target;
        if (edge)
          edge.extensions[LINK_KEY] = { version: 1, type: 'page', pageId };
        else if (node)
          actions.push({
            id: makeId(),
            targetId: node.id,
            trigger: 'click',
            operation: 'navigate',
            parameters: { pageId },
            extensions: {},
          });
        report.pageLinks.push({ id, pageIndex });
      } else {
        report.skippedLinks++;
        if (!properties.includes('link')) properties.push('link');
      }
    }
    if (properties.length) {
      const elementId = (node ?? edge)?.id ?? captionOwner;
      report.changes.push({
        id,
        properties,
        ...(elementId && { elementId }),
        ...(device && { device }),
        ...(lane && { lane }),
        ...(fold && { fold }),
      });
    }
  }
  return report;
}

function cellHasStartArrow(data: unknown) {
  return (
    !!data &&
    typeof data === 'object' &&
    'startArrow' in data &&
    data.startArrow === true
  );
}

export async function importDrawio(
  file: Blob,
  title: string,
  makeId: () => string,
  now: string,
  signal: AbortSignal,
  normalizeArtwork?: DrawioArtworkDecoder,
  deviceMode: DrawioDeviceMode = 'standard',
  lanes: LaneOptions = {},
): Promise<DrawioImport> {
  try {
    withinBudget(file.size <= drawioBytes && title.length <= 256);
    requireInput(title.trim());
    signal.throwIfAborted();
    const project = createProject(title, makeId, now);
    const features = new Set(project.manifest.requiredFeatures);
    const pages: Page[] = [];
    const destinations = new Map<
      string,
      { pageIndex: number; pageId: string }
    >();
    const rows: ReportRow[][] = [];
    let remaining = 4096;
    const budget = new DrawioBudget(signal);
    const images = new DrawioImages(budget, normalizeArtwork, project, makeId);
    for await (const source of drawioPages(
      new Uint8Array(await file.arrayBuffer()),
      title,
      budget,
    )) {
      withinBudget(source.title.length <= 256);
      const page = createProject(source.title, makeId, now).documents[0]
        .pages[0];
      if (source.id !== null)
        destinations.set(source.id, {
          pageIndex: pages.length,
          pageId: page.id,
        });
      rows.push(
        await convert(
          source.model,
          page,
          makeId,
          features,
          remaining,
          images,
          deviceMode,
          lanes,
        ),
      );
      budget.check();
      remaining -= source.model.children[0].children.length;
      pages.push(page);
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    budget.check();
    project.documents[0].pages = pages;
    const reports = rows.map((items) =>
      finishReport(items, destinations, project.documents[0].actions, makeId),
    );
    project.manifest.requiredFeatures = [...features];
    project.indexes = synchronizeIndexes(project).indexes;
    validateProject(project);
    // Exercise the same archive budgets as a real save before offering it.
    await exportProject(project);
    budget.check();
    return { project, reports };
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof DrawioError) throw error;
    throw new DrawioError();
  }
}
