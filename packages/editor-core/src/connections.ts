import {
  validConnectionPoint,
  isLineStyle,
  isEndpointMarker,
  isConnectionAnchor,
  type Json,
  type LineStyle,
  type EndpointMarker,
  type Connection,
} from '@koxora/project';
export {
  CONNECTION_PORTS_FEATURE,
  LEGACY_CONNECTION_ANCHORS,
  hasConnectionPorts,
  isConnectionAnchor,
  isNormalizedConnectionAnchor,
  type ConnectionAnchor,
  type LegacyConnectionAnchor,
  type NormalizedConnectionAnchor,
} from '@koxora/project';
export {
  FLOATING_CONNECTIONS_FEATURE,
  validConnectionPoint,
} from '@koxora/project';
export {
  CONNECTION_DECORATIONS_FEATURE,
  LINE_STYLES,
  ENDPOINT_MARKERS,
  hasConnectionDecorations,
  TRIANGLE_MARKERS_FEATURE,
  hasTriangleMarker,
  validConnectionDecorations,
  isLineStyle,
  isEndpointMarker,
  type LineStyle,
  type EndpointMarker,
} from '@koxora/project';
import {
  anchorPoint,
  CONNECTION_KEY,
  jsonObject,
  MAX_TEXT,
  shapeCenter,
  type Anchor,
  type ConnectionShape,
} from './shapes';
import type { Point, Bounds } from './viewport';
export type Routing = 'straight' | 'orthogonal' | 'curved';
export interface ConnectionOptions {
  routing: Routing;
  arrow: boolean;
  startArrow?: boolean;
  lineStyle?: LineStyle;
  sourceMarker?: EndpointMarker;
  targetMarker?: EndpointMarker;
  label: string;
  sourceAnchor: Anchor;
  targetAnchor: Anchor;
}
export const DEFAULT_CONNECTION: ConnectionOptions = {
  routing: 'straight',
  arrow: true,
  startArrow: false,
  label: '',
  sourceAnchor: 'auto',
  targetAnchor: 'auto',
};
type PathOptions = ConnectionOptions & { cubicControls?: true };
export function readConnection(edge: Connection): PathOptions {
  const v = jsonObject(edge.extensions[CONNECTION_KEY]);
  const anchor = (value: unknown): Anchor =>
    isConnectionAnchor(value) ? structuredClone(value) : 'auto';
  return {
    ...(v.version === 1 && v.cubicControls === true
      ? { cubicControls: true }
      : {}),
    ...(v.version === 1 && isLineStyle(v.lineStyle)
      ? { lineStyle: v.lineStyle }
      : {}),
    ...(v.version === 1 && isEndpointMarker(v.sourceMarker)
      ? { sourceMarker: v.sourceMarker }
      : {}),
    ...(v.version === 1 && isEndpointMarker(v.targetMarker)
      ? { targetMarker: v.targetMarker }
      : {}),
    routing:
      v.version === 1 &&
      typeof v.routing === 'string' &&
      ['straight', 'orthogonal', 'curved'].includes(v.routing)
        ? (v.routing as Routing)
        : 'straight',
    arrow: v.version === 1 && v.arrow === true,
    startArrow: v.version === 1 && v.startArrow === true,
    label:
      v.version === 1 && typeof v.label === 'string'
        ? v.label.slice(0, MAX_TEXT)
        : '',
    sourceAnchor: v.version === 1 ? anchor(v.sourceAnchor) : 'auto',
    targetAnchor: v.version === 1 ? anchor(v.targetAnchor) : 'auto',
  };
}
export type ConnectionEndpoint = { nodeId: string } | { point: Point };

/** A missing node reference is explicit, never a synthetic hidden element. */
export function readConnectionEndpoints(edge: Connection): {
  source: ConnectionEndpoint;
  target: ConnectionEndpoint;
} | null {
  const endpoint = (side: 'source' | 'target'): ConnectionEndpoint | null => {
    const id = edge[`${side}Id`];
    const point = edge[`${side}Point`];
    if (id !== undefined)
      return typeof id === 'string' && point === undefined
        ? { nodeId: id }
        : null;
    return validConnectionPoint(point)
      ? { point: { x: point.x, y: point.y } }
      : null;
  };
  const source = endpoint('source'),
    target = endpoint('target');
  return source && target ? { source, target } : null;
}
export function pointsBounds(points: Point[], padding = 0): Bounds {
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const p of points) {
    x = Math.min(x, p.x);
    y = Math.min(y, p.y);
    right = Math.max(right, p.x);
    bottom = Math.max(bottom, p.y);
  }
  return {
    x: x - padding,
    y: y - padding,
    width: right - x + 2 * padding,
    height: bottom - y + 2 * padding,
  };
}
export function editableBendCount(routing: Routing, count: number) {
  return count === 2 || (routing === 'orthogonal' && count === 4);
}
// Imported polyline data can contain extra fields or unsupported waypoint
// counts. Offer handles only when an edit preserves all stored information.
export function canBendConnection(edge: Connection): boolean {
  if (!edge.waypoints.length) return true;
  const options = readConnection(edge);
  return (
    editableBendCount(options.routing, edge.waypoints.length) &&
    (options.routing !== 'curved' || options.cubicControls === true) &&
    edge.waypoints.every(
      (p) =>
        validConnectionPoint(p) &&
        Object.keys(p).every((k) => k === 'x' || k === 'y'),
    )
  );
}

export function withBends(edge: Connection, points: Point[]): Connection {
  const next: Record<string, Json | undefined> = {
    ...jsonObject(edge.extensions[CONNECTION_KEY]),
    version: 1,
  };
  if (points.length && readConnection(edge).routing === 'curved')
    next.cubicControls = true;
  else delete next.cubicControls;
  return {
    ...edge,
    waypoints: points.map(({ x, y }) => ({ x, y })),
    extensions: { ...edge.extensions, [CONNECTION_KEY]: next },
  };
}

export interface ConnectionPath {
  cubic?: true;
  path: string;
  points: Point[];
  bounds: Bounds;
  labelPoint: Point;
  angle: number;
}
type PathNode = ConnectionShape & { id: string };
export function connectionPath(
  source: PathNode | Point,
  target: PathNode | Point,
  options: PathOptions,
  waypoints: Point[] = [],
  sourceRadius = 16,
  targetRadius = 16,
): ConnectionPath {
  const isNode = (value: PathNode | Point): value is PathNode =>
    typeof (value as PathNode).id === 'string' &&
    typeof (value as PathNode).kind === 'string' &&
    !!(value as PathNode).geometry;
  const sourceNode = isNode(source) ? source : null;
  const targetNode = isNode(target) ? target : null;
  const a = sourceNode ? shapeCenter(sourceNode.geometry) : (source as Point),
    b = targetNode ? shapeCenter(targetNode.geometry) : (target as Point);
  const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const sourceToward =
    options.routing === 'orthogonal'
      ? { x: horizontal ? b.x : a.x, y: horizontal ? a.y : b.y }
      : b;
  const targetToward =
    options.routing === 'orthogonal'
      ? { x: horizontal ? a.x : b.x, y: horizontal ? b.y : a.y }
      : a;
  const start = sourceNode
    ? anchorPoint(
        sourceNode,
        waypoints[0] ?? sourceToward,
        options.sourceAnchor,
        sourceRadius,
      )
    : { ...a };
  const end = targetNode
    ? anchorPoint(
        targetNode,
        waypoints.at(-1) ?? targetToward,
        options.targetAnchor,
        targetRadius,
      )
    : { ...b };
  let points = [start, ...waypoints, end];
  if (!waypoints.length && options.routing !== 'straight') {
    const x = (start.x + end.x) / 2,
      y = (start.y + end.y) / 2;
    points = horizontal
      ? [start, { x, y: start.y }, { x, y: end.y }, end]
      : [start, { x: start.x, y }, { x: end.x, y }, end];
  }
  const curved =
    options.routing === 'curved' &&
    (!waypoints.length || (options.cubicControls && waypoints.length === 2));
  const path = curved
    ? `M ${start.x} ${start.y} C ${points[1].x} ${points[1].y} ${points[2].x} ${points[2].y} ${end.x} ${end.y}`
    : points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' ');
  const previous =
    [...points]
      .reverse()
      .find((p) => Math.hypot(p.x - end.x, p.y - end.y) > 1e-8) ?? start;
  let labelPoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  if (curved) {
    // At t = 1/2 the Bernstein weights are 1, 3, 3, 1 over 8.
    labelPoint = {
      x: (start.x + 3 * points[1].x + 3 * points[2].x + end.x) / 8,
      y: (start.y + 3 * points[1].y + 3 * points[2].y + end.y) / 8,
    };
  } else {
    const lengths = points
      .slice(1)
      .map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
    let remaining = lengths.reduce((a, b) => a + b, 0) / 2;
    for (let i = 0; i < lengths.length; i++) {
      if (remaining <= lengths[i] && lengths[i] > 0) {
        const t = remaining / lengths[i];
        labelPoint = {
          x: points[i].x + (points[i + 1].x - points[i].x) * t,
          y: points[i].y + (points[i + 1].y - points[i].y) * t,
        };
        break;
      }
      remaining -= lengths[i];
    }
  }
  return {
    path,
    ...(curved ? { cubic: true as const } : {}),
    points,
    bounds: pointsBounds(points, 16),
    labelPoint,
    angle: (Math.atan2(end.y - previous.y, end.x - previous.x) * 180) / Math.PI,
  };
}

/** Give straight or aligned routes two distinct initial grips. */
export function connectionGrips(path: ConnectionPath, manual = false): Point[] {
  const { points } = path;
  if (manual) return points.slice(1, -1);
  const a = points[0],
    b = points.at(-1)!;
  if (
    points.length === 4 &&
    (points[1].x !== points[2].x || points[1].y !== points[2].y)
  )
    return points.slice(1, 3);
  return [1 / 3, 2 / 3].map((t) => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  }));
}
