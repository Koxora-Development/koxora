import { isSwimlaneKind, type Node, type Page } from '@koxora/project';
import { freehandContains, strokePosition } from './freehand';
import { type Bounds, type Point, snapPoint, intersects } from './viewport';
import {
  reflectPoint,
  rotatePoint,
  shapeCenter,
  type Geometry,
} from './shapes';
import {
  type Scene,
  type SceneConnection,
  type SceneNode,
  unionBounds,
  wrapLabelLines,
} from './scene';

export const MIN_SIZE = 8;
export const LINE_KEY = 'org.koxora.line';
export const isDrawing = (kind: string) => kind === 'line' || kind === 'arrow';
export type ResizeHandle = 'nw' | 'ne' | 'se' | 'sw';
export const resizeHandles: ResizeHandle[] = ['nw', 'ne', 'se', 'sw'];
export function handlePoint(g: Geometry, handle: ResizeHandle): Point {
  return rotatePoint(
    {
      x: g.x + (handle.endsWith('e') ? g.width : 0),
      y: g.y + (handle.startsWith('s') ? g.height : 0),
    },
    shapeCenter(g),
    g.rotation,
  );
}
/** Keep the opposite corner fixed in world space, including for rotated shapes. */
export function resizeGeometry(
  g: Geometry,
  handle: ResizeHandle,
  point: Point,
  aspect = false,
): Geometry {
  const opposite = { nw: 'se', ne: 'sw', se: 'nw', sw: 'ne' } as const;
  const fixed = handlePoint(g, opposite[handle]);
  const local = rotatePoint(point, fixed, -g.rotation);
  const sx = handle.endsWith('e') ? 1 : -1,
    sy = handle.startsWith('s') ? 1 : -1;
  let width = Math.max(MIN_SIZE, (local.x - fixed.x) * sx);
  let height = Math.max(MIN_SIZE, (local.y - fixed.y) * sy);
  if (aspect) {
    const scale = Math.max(
      width / g.width,
      height / g.height,
      MIN_SIZE / g.width,
      MIN_SIZE / g.height,
    );
    width = g.width * scale;
    height = g.height * scale;
  }
  const center = rotatePoint(
    { x: fixed.x + (sx * width) / 2, y: fixed.y + (sy * height) / 2 },
    fixed,
    g.rotation,
  );
  return {
    ...g,
    x: center.x - width / 2,
    y: center.y - height / 2,
    width,
    height,
  };
}
/** Lines are real drawing nodes in the existing node collection, never fake connector endpoints. */
export function lineGeometry(
  start: Point,
  end: Point,
  fixed: 'start' | 'end' = 'start',
): Geometry {
  const width = Math.max(
    MIN_SIZE,
    Math.hypot(end.x - start.x, end.y - start.y),
  );
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const center =
    fixed === 'start'
      ? {
          x: start.x + (Math.cos(angle) * width) / 2,
          y: start.y + (Math.sin(angle) * width) / 2,
        }
      : {
          x: end.x - (Math.cos(angle) * width) / 2,
          y: end.y - (Math.sin(angle) * width) / 2,
        };
  return {
    x: center.x - width / 2,
    y: center.y - 0.5,
    width,
    height: 1,
    rotation: (Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI,
  };
}
export function lineEndpoints(g: Geometry): [Point, Point] {
  const c = shapeCenter(g);
  return [
    rotatePoint(reflectPoint({ x: g.x, y: c.y }, g), c, g.rotation),
    rotatePoint(reflectPoint({ x: g.x + g.width, y: c.y }, g), c, g.rotation),
  ];
}
export function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const t = Math.max(
    0,
    Math.min(
      1,
      ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1),
    ),
  );
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

// Clip the segment's parameter interval against each axis of the selection.
function segmentInterval(a: Point, b: Point, box: Bounds) {
  let enter = 0,
    leave = 1;
  for (const axis of ['x', 'y'] as const) {
    const low = box[axis],
      high = low + (axis === 'x' ? box.width : box.height);
    const delta = b[axis] - a[axis];
    if (delta === 0) {
      if (a[axis] < low || a[axis] > high) return null;
      continue;
    }
    const s = (low - a[axis]) / delta,
      t = (high - a[axis]) / delta;
    enter = Math.max(enter, Math.min(s, t));
    leave = Math.min(leave, Math.max(s, t));
    if (enter > leave) return null;
  }
  return { enter, leave };
}

function crossesBox(a: Point, b: Point, box: Bounds): boolean {
  return segmentInterval(a, b, box) !== null;
}
export function clippedSegment(
  a: Point,
  b: Point,
  box: Bounds,
): [Point, Point] | null {
  const interval = segmentInterval(a, b, box);
  if (!interval) return null;
  const at = (t: number) => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  });
  return [at(interval.enter), at(interval.leave)];
}

const midpoint = (a: Point, b: Point) => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

// De Casteljau subdivision with hull rejection. Bound work for extreme imports.
function curveCrosses(
  a: Point,
  b: Point,
  c: Point,
  d: Point,
  box: Bounds,
  depth = 0,
): boolean {
  if (
    Math.max(a.x, b.x, c.x, d.x) < box.x ||
    Math.min(a.x, b.x, c.x, d.x) > box.x + box.width ||
    Math.max(a.y, b.y, c.y, d.y) < box.y ||
    Math.min(a.y, b.y, c.y, d.y) > box.y + box.height
  )
    return false;
  if (
    depth >= 14 ||
    (segmentDistance(b, a, d) <= 0.25 && segmentDistance(c, a, d) <= 0.25)
  )
    return crossesBox(a, d, box);
  const ab = midpoint(a, b),
    bc = midpoint(b, c),
    cd = midpoint(c, d);
  const left = midpoint(ab, bc),
    right = midpoint(bc, cd),
    mid = midpoint(left, right);
  return (
    curveCrosses(a, ab, left, mid, box, depth + 1) ||
    curveCrosses(mid, right, cd, d, box, depth + 1)
  );
}

type LabelHit = (id: string, box: Bounds) => boolean;
function strokeSelected(
  n: SceneNode | SceneConnection,
  box: Bounds,
  zoom: number,
  labelHit?: LabelHit,
) {
  // The painted line scales with the camera. The SVG hit stroke stays in CSS pixels.
  const pad = Math.max(
    n.style.strokeWidth / 2,
    Math.max(12, n.style.strokeWidth) / (2 * zoom),
  );
  const hit = {
    x: box.x - pad,
    y: box.y - pad,
    width: box.width + 2 * pad,
    height: box.height + 2 * pad,
  };
  if (!intersects(n.bounds, hit)) return false;
  const edge = 'points' in n;
  const points = edge ? n.points : lineEndpoints(n.geometry);
  if (n.label && labelHit?.(n.id, box)) return true;
  if (n.label && !labelHit) {
    // Headless callers have no font metrics. Approximate the wrapped lines.
    const center = edge ? n.labelPoint : shapeCenter(n.geometry);
    const { fontSize, align } = n.style;
    if (
      wrapLabelLines(n.label, 240, fontSize)
        .slice(0, 8)
        .some((line, i) => {
          const width = Math.min(240, line.length * fontSize * 0.62);
          return (
            width > 0 &&
            intersects(
              {
                x:
                  center.x -
                  (align === 'left'
                    ? 0
                    : align === 'right'
                      ? width
                      : width / 2),
                y:
                  center.y -
                  (n.richText ? 24 : 8 + fontSize) +
                  i * fontSize * 1.25,
                width,
                height: fontSize * 1.25,
              },
              box,
            )
          );
        })
    )
      return true;
  }
  if (!edge && n.strokePoints) {
    // A disconnected part can be entirely inside the selection or cross
    // an edge. Its bounding box alone would select erased space.
    const corners = [
      { x: box.x, y: box.y },
      { x: box.x + box.width, y: box.y },
      { x: box.x + box.width, y: box.y + box.height },
      { x: box.x, y: box.y + box.height },
    ];
    const samples = n.strokePoints;
    return (
      samples.some((p, i) => {
        if (i && !p.start) return false;
        const pos = strokePosition(p, n.geometry);
        return (
          pos.x >= box.x &&
          pos.y >= box.y &&
          pos.x <= box.x + box.width &&
          pos.y <= box.y + box.height
        );
      }) ||
      corners.some((corner, i) =>
        freehandContains(
          samples,
          n.geometry,
          corner,
          0,
          n.style.strokeWidth,
          corners[(i + 1) % 4],
        ),
      )
    );
  }
  if (edge && n.cubic)
    return curveCrosses(points[0], points[1], points[2], points[3], hit);
  return points.some((p, i) => i > 0 && crossesBox(points[i - 1], p, hit));
}

export function marqueeSelection(
  scene: Scene,
  box: Bounds,
  zoom = 1,
  labelHit?: LabelHit,
): string[] {
  return [...scene.nodes, ...scene.connections]
    .filter((n) => {
      if (!n.editable) return false;
      const b = n.bounds;
      if ('kind' in n && isSwimlaneKind(n.kind))
        return (
          b.x >= box.x &&
          b.y >= box.y &&
          b.x + b.width <= box.x + box.width &&
          b.y + b.height <= box.y + box.height
        );
      return 'kind' in n && !isDrawing(n.kind) && !n.strokePoints
        ? intersects(b, box)
        : strokeSelected(n, box, zoom, labelHit);
    })
    .map((n) => n.id);
}
export function toggleSelection(
  selected: readonly string[],
  id: string,
  additive: boolean,
): string[] {
  return additive
    ? selected.includes(id)
      ? selected.filter((n) => n !== id)
      : [...selected, id]
    : [id];
}
export function movedGeometries(
  nodes: Node[],
  delta: Point,
  spacing: number,
  snap: boolean,
): Record<string, Geometry> {
  if (!nodes.length) return {};
  const anchor = nodes[0].geometry;
  const target = snapPoint(
    { x: anchor.x + delta.x, y: anchor.y + delta.y },
    spacing,
    snap,
  );
  return Object.fromEntries(
    nodes.map((n) => [
      n.id,
      {
        ...n.geometry,
        x: n.geometry.x + target.x - anchor.x,
        y: n.geometry.y + target.y - anchor.y,
      },
    ]),
  );
}
export type Alignment =
  | 'left'
  | 'center'
  | 'right'
  | 'top'
  | 'middle'
  | 'bottom'
  | 'horizontal'
  | 'vertical';
export function alignedGeometries(
  scene: Scene,
  ids: readonly string[],
  mode: Alignment,
): Record<string, Geometry> {
  const nodes = scene.nodes.filter((n) => n.editable && ids.includes(n.id));
  const bounds = unionBounds(nodes.map((n) => n.bounds));
  if (!bounds || nodes.length < 2) return {};
  const horizontal = ['left', 'center', 'right', 'horizontal'].includes(mode);
  const axis = horizontal ? 'x' : 'y',
    dimension = horizontal ? 'width' : 'height';
  const distribute = mode === 'horizontal' || mode === 'vertical';
  if (distribute && nodes.length < 3) return {};
  nodes.sort((a, b) => a.bounds[axis] - b.bounds[axis]);
  const gap =
    (bounds[dimension] -
      nodes.reduce((sum, n) => sum + n.bounds[dimension], 0)) /
    (nodes.length - 1);
  let cursor = bounds[axis];
  return Object.fromEntries(
    nodes.map((n) => {
      const offset =
        mode === 'right' || mode === 'bottom'
          ? bounds[dimension] - n.bounds[dimension]
          : mode === 'center' || mode === 'middle'
            ? (bounds[dimension] - n.bounds[dimension]) / 2
            : 0;
      const target = distribute ? cursor : bounds[axis] + offset;
      cursor += n.bounds[dimension] + gap;
      return [
        n.id,
        { ...n.geometry, [axis]: n.geometry[axis] + target - n.bounds[axis] },
      ];
    }),
  );
}

/** A separate collision-free grid command; standard alignment deliberately retains its axis semantics. */
export function tidyGeometries(
  scene: Scene,
  ids: readonly string[],
  gap = 24,
): Record<string, Geometry> {
  const nodes = scene.nodes.filter((n) => n.editable && ids.includes(n.id));
  if (nodes.length < 2) return {};
  const bounds = unionBounds(nodes.map((n) => n.bounds))!;
  const obstacles = scene.nodes
    .filter((n) => !nodes.includes(n))
    .map((n) => n.bounds);
  const columns = Math.ceil(Math.sqrt(nodes.length));
  const width = Math.max(...nodes.map((n) => n.bounds.width)) + gap;
  const height = Math.max(...nodes.map((n) => n.bounds.height)) + gap;
  const result: Record<string, Geometry> = {};
  nodes.forEach((n, i) => {
    const box = {
      ...n.bounds,
      x: bounds.x + (i % columns) * width,
      y: bounds.y + Math.floor(i / columns) * height,
    };
    for (let attempt = 0; attempt <= obstacles.length; attempt++) {
      const hit = obstacles.find(
        (b) =>
          box.x < b.x + b.width + gap &&
          box.x + box.width + gap > b.x &&
          box.y < b.y + b.height + gap &&
          box.y + box.height + gap > b.y,
      );
      if (!hit) break;
      box.y = hit.y + hit.height + gap;
    }
    result[n.id] = {
      ...n.geometry,
      x: n.geometry.x + box.x - n.bounds.x,
      y: n.geometry.y + box.y - n.bounds.y,
    };
    obstacles.push(box);
  });
  return result;
}
/** A cheap immutable preview; validation and history happen only on pointer release. */
export function previewGeometry(
  page: Page,
  geometries: Record<string, Geometry>,
): Page {
  return {
    ...page,
    nodes: page.nodes.map((n) =>
      geometries[n.id] ? { ...n, geometry: geometries[n.id] } : n,
    ),
  };
}
