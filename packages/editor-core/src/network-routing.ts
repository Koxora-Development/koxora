import {
  validConnectionPoint,
  type Connection,
  type Page,
} from '@koxora/project';
import { cableCrossing } from './assistant-network';
import { duplicatesNetworkPath } from './connection-identity';
import { connectionPath, readConnection } from './connections';
import { clippedSegment } from './interaction';
import {
  wrapLabelLines,
  type Scene,
  type SceneNode,
  type SceneConnection,
} from './scene';
import { CONNECTION_KEY, jsonObject, shapeCenter } from './shapes';
import { intersects, type Bounds, type Point } from './viewport';

// Account for space taken by cable text, including wrapped labels and
// non-centred text. Reserve the entire rich text box for styled captions.
function cableLabel({
  id,
  label,
  labelPoint,
  style,
  richText,
}: SceneConnection) {
  if (!label && !richText) return undefined;
  const size = style.fontSize;
  const lines = wrapLabelLines(label, 240, size);
  const w = richText
    ? 240
    : Math.min(
        240,
        Math.max(...lines.map((line) => Array.from(line).length)) * size * 0.82,
      );
  // Plain SVG text starts eight pixels above the line at its baseline.
  const height = richText ? 512 : lines.length * size * 1.25 + 12;
  return {
    id,
    x:
      labelPoint.x -
      (style.align === 'left' ? 0 : style.align === 'right' ? w : w / 2) -
      5,
    y: labelPoint.y - (richText ? 24 : size + 8),
    width: w + 10,
    height,
  };
}
export function cableLabels(scene: Scene) {
  return scene.connections.map(cableLabel).filter((box) => box !== undefined);
}

// Score a bounded approximation of a cubic Bézier, never its control
// polygon. The preview and committed connection retain their original curve.
export const curveSegments = 24;
export function sampledScene(original: Scene) {
  return {
    ...original,
    connections: original.connections.map((edge) => {
      if (!edge.cubic) return edge;
      const [a, b, c, d] = edge.points;
      const points = Array.from({ length: curveSegments + 1 }, (_, i) => {
        const t = i / curveSegments,
          u = 1 - t;
        const at = (k: 'x' | 'y') =>
          u ** 3 * a[k] +
          3 * u * u * t * b[k] +
          3 * u * t * t * c[k] +
          t ** 3 * d[k];
        return { x: at('x'), y: at('y') };
      });
      return { ...edge, points };
    }),
  };
}

function segments({ points }: SceneConnection) {
  return points.slice(1).map((b, i) => ({ a: points[i], b }));
}

export function labelObstructions(
  scene: Scene,
  labels: ReturnType<typeof cableLabels>,
) {
  let count = 0;
  for (const edge of scene.connections)
    for (const { a, b } of segments(edge))
      for (const label of labels)
        if (edge.id !== label.id && clippedSegment(a, b, label)) count++;
  return count;
}

const visual = (n: SceneNode) => n.visualBounds ?? n.bounds;
const margin = 24;
const tolerance = 1e-6;

// Try a single clear lane, or leave both devices on short perpendicular
// segments before joining the lane. The latter preserves facing fixed ports.
function* lanes(
  source: SceneNode,
  target: SceneNode,
  line: SceneConnection,
  edge: Connection,
  obstacles: Bounds[],
) {
  const options = readConnection(edge);
  const a =
    options.sourceAnchor === 'auto'
      ? shapeCenter(source.geometry)
      : line.points[0];
  const b =
    options.targetAnchor === 'auto'
      ? shapeCenter(target.geometry)
      : line.points.at(-1)!;
  for (const axis of ['y', 'x'] as const) {
    const along = axis === 'y' ? 'x' : 'y';
    const size = axis === 'y' ? 'height' : 'width';
    const width = axis === 'y' ? 'width' : 'height';
    const point = (u: number, v: number) =>
      axis === 'y' ? { x: u, y: v } : { x: v, y: u };
    const start = a[along],
      end = b[along];
    const stub = (
      node: SceneNode,
      anchor: Point,
      other: Point,
      outward = false,
    ) => {
      const offset = anchor[along] - shapeCenter(node.geometry)[along];
      const positive =
        Math.abs(offset) > tolerance
          ? offset > 0
          : other[along] > anchor[along] !== outward;
      const box = visual(node);
      return positive ? box[along] + box[width] + margin : box[along] - margin;
    };
    const first = stub(source, a, b),
      last = stub(target, b, a);
    // An automatic anchor can leave on the far side of the device.
    // This lets a cable pass outside a full column of other endpoints.
    const leads = [[first, last]];
    if (options.sourceAnchor === 'auto')
      leads.push([stub(source, a, b, true), last]);
    if (options.targetAnchor === 'auto')
      leads.push([first, stub(target, b, a, true)]);
    const gap =
      axis === 'y' && line.label ? margin + line.style.fontSize : margin;
    const middle = (a[axis] + b[axis]) / 2;
    const offsets = new Set([middle]);
    for (const box of obstacles) {
      if (
        box[along] > Math.max(start, end, first, last) ||
        box[along] + box[width] < Math.min(start, end, first, last)
      )
        continue;
      offsets.add(box[axis] - margin);
      offsets.add(box[axis] + box[size] + gap);
    }
    const distance = (v: number) => Math.abs(v - middle);
    for (const v of [...offsets]
      .sort((x, y) => distance(x) - distance(y))
      .slice(0, 12)) {
      yield [point(start, v), point(end, v)];
      for (const [from, to] of leads)
        yield [
          point(from, a[axis]),
          point(from, v),
          point(to, v),
          point(to, b[axis]),
        ];
    }
  }
}

function validExit(node: SceneNode, p: Point, next: Point) {
  const center = shapeCenter(node.geometry);
  return (
    node.kind === 'junction' ||
    (p.x - center.x) * (next.x - p.x) + (p.y - center.y) * (next.y - p.y) >
      tolerance
  );
}

// Shared ports may share a short lead. Never hide the main run under a
// different cable, even if its direction, markers or port IDs differ.
function sharesLane(a: Point, b: Point, c: Point, d: Point) {
  const horizontal = Math.abs(b.y - a.y) < tolerance;
  const along = horizontal ? 'x' : 'y';
  const across = horizontal ? 'y' : 'x';
  return (
    Math.abs(a[across] - c[across]) < tolerance &&
    Math.abs(a[across] - d[across]) < tolerance &&
    Math.min(Math.max(a[along], b[along]), Math.max(c[along], d[along])) -
      Math.max(Math.min(a[along], b[along]), Math.min(c[along], d[along])) >
      tolerance
  );
}

function findRoute(
  scene: Scene,
  source: SceneNode,
  target: SceneNode,
  edge: Connection,
  line: SceneConnection,
  textBoxes: ReturnType<typeof cableLabels>,
  search: boolean,
) {
  const others = scene.connections.filter((c) => c !== line);
  const lines = others.flatMap(segments);
  const boxes = scene.nodes
    .filter((n) => n !== source && n !== target)
    .map(visual);
  for (const node of [source, target])
    if (node.externalLabelBox) boxes.push(node.externalLabelBox);
  boxes.push(...textBoxes.filter((box) => box.id !== line.id));
  const labels = [...boxes, visual(source), visual(target)];
  const blocked = (path: SceneConnection) => {
    const text = cableLabel(path);
    return (
      segments(path).some(({ a, b }) =>
        boxes.some((box) => clippedSegment(a, b, box)),
      ) ||
      (!!text &&
        (labels.some((box) => intersects(box, text)) ||
          lines.some(({ a, b }) => clippedSegment(a, b, text))))
    );
  };
  const crossings = (path: SceneConnection) => {
    let count = 0;
    for (const { a, b } of segments(path))
      for (const other of lines)
        if (cableCrossing(a, b, other.a, other.b)) count++;
    return count;
  };
  const initial = crossings(line);
  const obstructed = blocked(line);
  if (!initial && !obstructed) return 'clear';
  if (!search) return;
  const options = { ...readConnection(edge), routing: 'orthogonal' as const };
  let best:
    | { bends: Point[]; path: SceneConnection; count: number; length: number }
    | undefined;
  for (const bends of lanes(source, target, line, edge, labels)) {
    if (!bends.every(validConnectionPoint)) continue;
    const path = {
      ...line,
      ...connectionPath(
        source,
        target,
        options,
        bends,
        source.style.cornerRadius,
        target.style.cornerRadius,
      ),
    };
    const { points } = path;
    if (
      !validExit(source, points[0], bends[0]) ||
      !validExit(target, points.at(-1)!, bends.at(-1)!)
    )
      continue;
    const parts = segments(path);
    if (
      parts.some(
        ({ a, b }, i) =>
          Math.min(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) > tolerance ||
          Math.hypot(a.x - b.x, a.y - b.y) < tolerance ||
          (i > 0 && clippedSegment(a, b, source.bounds)) ||
          (i < parts.length - 1 && clippedSegment(a, b, target.bounds)) ||
          (i === Math.floor(parts.length / 2) &&
            lines.some((other) => sharesLane(a, b, other.a, other.b))) ||
          parts
            .slice(i + 2)
            .some((other) => cableCrossing(a, b, other.a, other.b)),
      ) ||
      blocked(path)
    )
      continue;
    const count = crossings(path);
    if (count > initial || (count === initial && !obstructed)) continue;
    const length = parts.reduce(
      (sum, { a, b }) => sum + Math.hypot(a.x - b.x, a.y - b.y),
      0,
    );
    if (
      !best ||
      count < best.count ||
      (count === best.count && length < best.length)
    )
      best = { bends, path, count, length };
  }
  return best;
}

// Apply one safe route at a time to a private, sampled scene. Later cables
// must also clear the text of already rerouted cables. Never re-score the
// entire quadratic scene for each proposed path.
export function routeCables(
  page: Page,
  scene: Scene,
  selection: Set<string>,
  devices: Set<string>,
  budget: number,
) {
  const summary = { rerouted: 0, fixed: 0, unresolved: 0 };
  const nodes = new Map(scene.nodes.map((node) => [node.id, node]));
  const connections = page.connections.slice();
  let attempts = 0;
  const labels = new Map(cableLabels(scene).map((label) => [label.id, label]));
  for (const [index, edge] of page.connections.entries()) {
    const source = nodes.get(edge.sourceId ?? ''),
      target = nodes.get(edge.targetId ?? '');
    const i = scene.connections.findIndex((e) => e.id === edge.id);
    if (
      i < 0 ||
      !(devices.has(edge.sourceId ?? '') || devices.has(edge.targetId ?? '')) ||
      (selection.size &&
        !selection.has(edge.id) &&
        !(
          source &&
          target &&
          selection.has(source.id) &&
          selection.has(target.id)
        ))
    )
      continue;
    const line = scene.connections[i];
    const extension = jsonObject(edge.extensions[CONNECTION_KEY]);
    if (
      !source ||
      !target ||
      source === target ||
      !line.editable ||
      edge.waypoints.length ||
      (extension.routing !== undefined &&
        extension.routing !== 'straight' &&
        extension.routing !== 'orthogonal')
    ) {
      summary.fixed++;
      continue;
    }
    const route = findRoute(
      scene,
      source,
      target,
      edge,
      line,
      [...labels.values()],
      attempts < 48,
    );
    if (route === 'clear') continue;
    attempts++;
    if (!route || route.bends.length - 2 > budget) {
      summary.unresolved++;
      continue;
    }
    connections[index] = {
      ...edge,
      waypoints: route.bends.map(({ x, y }) => ({ x, y })),
      extensions: {
        ...edge.extensions,
        [CONNECTION_KEY]: { ...extension, version: 1, routing: 'orthogonal' },
      },
    };
    if (duplicatesNetworkPath(page, connections)) {
      connections[index] = edge;
      summary.unresolved++;
      continue;
    }
    budget -= route.bends.length - 2;
    summary.rerouted++;
    scene.connections[i] = route.path;
    const label = cableLabel(route.path);
    if (label) labels.set(edge.id, label);
  }
  return { next: summary.rerouted ? { ...page, connections } : page, summary };
}
