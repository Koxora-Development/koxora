import {
  BRUSH_KEY,
  PARTS_KEY,
  validParts,
  FREEHAND_KEY,
  MAX_FREEHAND_POINTS,
  strokeCoordinates,
  validBrush,
  type Brush,
  type Json,
  type Node,
} from '@koxora/project';
export { FREEHAND_KEY, MAX_FREEHAND_POINTS } from '@koxora/project';
import {
  reflectPoint,
  rotatePoint,
  shapeCenter,
  type Geometry,
} from './shapes';
import { segmentDistance } from './interaction';
import type { Point } from './viewport';

export type StrokePoint = Point & { width?: number; start?: true };
export function readFreehand(
  node: Pick<Node, 'extensions'>,
): StrokePoint[] | undefined {
  const values = strokeCoordinates(node.extensions[FREEHAND_KEY]);
  if (!values) return;
  const profile = node.extensions[BRUSH_KEY];
  const parts = node.extensions[PARTS_KEY];
  if (parts !== undefined && !validParts(parts, values.length)) return;
  if (profile !== undefined && !validBrush(profile, values.length)) return;
  const points: StrokePoint[] = values.map(([x, y], i) =>
    profile ? { x, y, width: profile.widths[i] } : { x, y },
  );
  for (const start of parts?.starts ?? []) points[start].start = true;
  return points;
}
export function strokeParts(points: StrokePoint[]): StrokePoint[][] {
  const parts: StrokePoint[][] = [];
  for (const p of points) {
    if (!parts.length || p.start) parts.push([]);
    parts[parts.length - 1].push(p);
  }
  return parts;
}
function partsExtension(points: StrokePoint[]): Record<string, Json> {
  const starts = points.flatMap((p, i) => (i && p.start ? [i] : []));
  return starts.length ? { [PARTS_KEY]: { version: 1, starts } } : {};
}
export function brushExtension(
  points: StrokePoint[],
  brush?: Brush,
): Record<string, Json> {
  const parts = partsExtension(points);
  if (!brush) return parts;
  const profile = {
    version: 1,
    brush,
    widths: points.map((point) => point.width ?? 1),
  };
  if (!validBrush(profile, points.length)) throw new Error('Invalid brush');
  return { ...parts, [BRUSH_KEY]: profile };
}
/** Store bounded coordinates relative to the node so move/resize/copy remain ordinary node operations. */
export function freehandGeometry(points: Point[]): {
  geometry: Geometry;
  extension: Json;
} {
  if (
    !points.length ||
    points.length > MAX_FREEHAND_POINTS ||
    points.some(
      (p) =>
        ![p.x, p.y].every((n) => Number.isFinite(n) && Math.abs(n) <= 1e12),
    )
  )
    throw new Error('Invalid stroke');
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const p of points) {
    left = Math.min(left, p.x);
    top = Math.min(top, p.y);
    right = Math.max(right, p.x);
    bottom = Math.max(bottom, p.y);
  }
  const width = Math.max(8, right - left),
    height = Math.max(8, bottom - top);
  const x = left - (width - (right - left)) / 2,
    y = top - (height - (bottom - top)) / 2;
  const unit = (value: number) => Math.min(1, Math.max(0, value));
  return {
    geometry: { x, y, width, height, rotation: 0 },
    extension: {
      version: 1,
      points: points.map((p) => [
        unit((p.x - x) / width),
        unit((p.y - y) / height),
      ]),
    },
  };
}
export function freehandPath(
  points: StrokePoint[],
  geometry: Geometry,
): string {
  return strokeParts(points)
    .map((part) => partPath(part, geometry))
    .join(' ');
}
function partPath(points: Point[], geometry: Geometry): string {
  return (
    points
      .map(
        (p, i) =>
          `${i ? 'L' : 'M'} ${p.x * geometry.width} ${p.y * geometry.height}`,
      )
      .join(' ') + (points.length === 1 ? ' l 0.001 0' : '')
  );
}
/** A single nonzero fill keeps opacity uniform across overlapping segments.
 * Join the common tangents of consecutive disks with round outer caps. */
export function brushPath(points: StrokePoint[], g: Geometry, width: number) {
  return strokeParts(points)
    .map((part) => brushPart(part, g, width))
    .join('');
}
function brushPart(points: StrokePoint[], g: Geometry, width: number) {
  const n = (value: number) => Math.round(value * 1000) / 1000;
  const disk = (p: StrokePoint) => ({
    x: p.x * g.width,
    y: p.y * g.height,
    r: ((p.width ?? 1) * width) / 2,
  });
  const result = [];
  let a = disk(points[0]);
  for (let i = 1; i < Math.max(2, points.length); i++) {
    const b = disk(points[i] ?? points[0]);
    const dx = b.x - a.x,
      dy = b.y - a.y,
      d = Math.hypot(dx, dy);
    if (d <= Math.abs(a.r - b.r)) {
      const { x, y, r } = a.r >= b.r ? a : b;
      result.push(
        `M${n(x + r)} ${n(y)}A${n(r)} ${n(r)} 0 1 1 ${n(x - r)} ${n(y)}A${n(r)} ${n(r)} 0 1 1 ${n(x + r)} ${n(y)}Z`,
      );
    } else {
      const axis = Math.atan2(dy, dx),
        half = Math.acos((a.r - b.r) / d);
      const edge = (c: typeof a, angle: number) =>
        `${n(c.x + Math.cos(angle) * c.r)} ${n(c.y + Math.sin(angle) * c.r)}`;
      const arc = (c: typeof a, large: boolean) =>
        `A${n(c.r)} ${n(c.r)} 0 ${Number(large)} 1 `;
      const first = edge(a, axis - half);
      result.push(
        `M${first}L${edge(b, axis - half)}${arc(b, b.r > a.r)}${edge(b, axis + half)}L${edge(a, axis + half)}${arc(a, a.r > b.r)}${first}Z`,
      );
    }
    a = b;
  }
  return result.join('');
}

export function strokePosition(p: Point, g: Geometry): Point {
  return rotatePoint(
    reflectPoint({ x: g.x + p.x * g.width, y: g.y + p.y * g.height }, g),
    shapeCenter(g),
    g.rotation,
  );
}
function untransform(p: Point, g: Geometry) {
  return reflectPoint(rotatePoint(p, shapeCenter(g), -g.rotation), g);
}
export type StrokeEdit =
  | { type: 'move' | 'insert'; index: number; point: Point }
  | { type: 'remove'; index: number };

/** Refit in the original axes, then transform the new center about the old pivot.
 * This keeps all untouched samples fixed even when the bounds change. */
export function editStroke(node: Node, edit: StrokeEdit): Node {
  const samples = readFreehand(node);
  const i = edit.index;
  if (
    node.kind !== 'freehand' ||
    !samples ||
    !Number.isInteger(i) ||
    i < 0 ||
    i >= samples.length
  )
    throw new Error('Invalid point');
  const g = node.geometry;
  const points = samples.map((p) => ({
    ...p,
    x: g.x + p.x * g.width,
    y: g.y + p.y * g.height,
  }));
  if (edit.type === 'remove') {
    if (points.length === 1) throw new Error('Empty stroke');
    if (points[i].start && points[i + 1]) points[i + 1].start = true;
    points.splice(i, 1);
  } else {
    const point = untransform(edit.point, g);
    if (edit.type === 'move') Object.assign(points[i], point);
    else if (
      edit.type === 'insert' &&
      i + 1 < points.length &&
      !points[i + 1].start
    ) {
      const a = points[i],
        b = points[i + 1];
      const dx = b.x - a.x,
        dy = b.y - a.y;
      const lengthSquared = dx * dx + dy * dy;
      const t =
        lengthSquared === 0
          ? 0.5
          : Math.min(
              1,
              Math.max(
                0,
                ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared,
              ),
            );
      const width = (a.width ?? 1) * (1 - t) + (b.width ?? 1) * t;
      points.splice(i + 1, 0, { ...point, width });
    } else throw new Error('Invalid segment');
  }
  return refitStroke(node, points, samples.length);
}

/** Append in the original axes. Keep all styles, identity and external references. */
export function appendStroke(node: Node, samples: StrokePoint[]): Node {
  const old = readFreehand(node);
  if (node.kind !== 'freehand' || !old || !samples.length)
    throw new Error('Invalid stroke');
  const g = node.geometry;
  return refitStroke(
    node,
    [
      ...old.map((p) => ({
        ...p,
        x: g.x + p.x * g.width,
        y: g.y + p.y * g.height,
      })),
      ...samples.map((p, i) => ({
        ...p,
        ...untransform(p, g),
        ...(i === 0 ? { start: true as const } : {}),
      })),
    ],
    old.length,
  );
}

/** Erasing works in the original normalized frame until the gesture commits. */
export function trimStroke(node: Node, remaining: StrokePoint[]): Node {
  const old = readFreehand(node);
  if (
    node.kind !== 'freehand' ||
    !old ||
    remaining.some((p) => p.x < 0 || p.y < 0 || p.x > 1 || p.y > 1)
  )
    throw new Error('Invalid stroke');
  const g = node.geometry;
  return refitStroke(
    node,
    remaining.map((p) => ({
      ...p,
      x: g.x + p.x * g.width,
      y: g.y + p.y * g.height,
    })),
    old.length,
  );
}

function refitStroke(
  node: Node,
  points: StrokePoint[],
  previousCount: number,
): Node {
  const g = node.geometry;
  const fitted = freehandGeometry(points);
  const box = fitted.geometry;
  const center = rotatePoint(
    reflectPoint(shapeCenter(box), g),
    shapeCenter(g),
    g.rotation,
  );
  const geometry = {
    ...g,
    x: center.x - box.width / 2,
    y: center.y - box.height / 2,
    width: box.width,
    height: box.height,
  };
  const profile = node.extensions[BRUSH_KEY];
  const brush = validBrush(profile, previousCount) ? profile.brush : undefined;
  const extensions = { ...node.extensions };
  delete extensions[PARTS_KEY];
  return {
    ...node,
    geometry,
    extensions: {
      ...extensions,
      [FREEHAND_KEY]: fitted.extension,
      ...brushExtension(points, brush),
    },
  };
}

/** Test a whole eraser sweep, including crossings between sparse pointer events. */
export function freehandContains(
  points: StrokePoint[],
  geometry: Geometry,
  point: Point,
  tolerance: number,
  strokeWidth = 0,
  end: Point = point,
): boolean {
  const start = untransform(point, geometry),
    finish = end === point ? start : untransform(end, geometry);
  const scaled = (q: StrokePoint) => ({
    x: geometry.x + q.x * geometry.width,
    y: geometry.y + q.y * geometry.height,
    r: tolerance + ((q.width ?? 1) * strokeWidth) / 2,
  });
  if (!points.length) return false;
  let a = scaled(points[0]);
  if (segmentDistance(a, start, finish) <= a.r) return true;
  for (let i = 1; i < points.length; i++) {
    const b = scaled(points[i]);
    if (segmentDistance(b, start, finish) <= b.r) return true;
    if (points[i].start) {
      a = b;
      continue;
    }
    const dx = b.x - a.x,
      dy = b.y - a.y,
      dr = b.r - a.r;
    const length = dx * dx + dy * dy - dr * dr;
    // Minimize squared distance minus squared interpolated radius.
    const inside = (p: Point) => {
      const x = p.x - a.x,
        y = p.y - a.y;
      const t = (dx * x + dy * y + a.r * dr) / length;
      return (
        length > 0 &&
        t > 0 &&
        t < 1 &&
        (x - t * dx) ** 2 + (y - t * dy) ** 2 <= (a.r + t * dr) ** 2
      );
    };
    if (inside(start)) return true;
    if (finish !== start) {
      if (inside(finish)) return true;
      const ex = finish.x - start.x,
        ey = finish.y - start.y;
      const det = dx * ey - dy * ex;
      if (det !== 0) {
        const x = start.x - a.x,
          y = start.y - a.y;
        const t = (x * ey - y * ex) / det,
          u = (x * dy - y * dx) / det;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return true;
      }
    }
    a = b;
  }
  return false;
}
