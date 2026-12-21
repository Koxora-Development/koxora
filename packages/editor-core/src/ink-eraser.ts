import {
  freehandContains,
  strokeParts,
  strokePosition,
  type StrokePoint,
} from './freehand';
import { segmentDistance } from './interaction';
import type { Geometry } from './shapes';
import type { Point } from './viewport';

// A pen sample sweeps a disk of linearly varying radius. The distance from
// its centre to the eraser segment minus that radius is convex. Find an
// interior witness at an end, a cap minimum or the line crossing, then
// bisect both boundaries. This also handles a tap between sparse samples.
function cutInterval(
  a: Point,
  b: Point,
  from: Point,
  to: Point,
  r: number,
  s: number,
) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    dr = s - r;
  const inside = (t: number) =>
    segmentDistance({ x: a.x + t * dx, y: a.y + t * dy }, from, to) <
    r + t * dr - 1e-8;
  const left = inside(0),
    right = inside(1);
  if (left && right) return [0, 1];
  let hit = left ? 0 : right ? 1 : undefined;
  const denominator = dx * dx + dy * dy - dr * dr;
  if (hit === undefined && denominator > 0) {
    for (const cap of [from, to]) {
      const t =
        ((cap.x - a.x) * dx + (cap.y - a.y) * dy + r * dr) / denominator;
      if (t > 0 && t < 1 && inside(t)) {
        hit = t;
        break;
      }
    }
    const ex = to.x - from.x,
      ey = to.y - from.y;
    const det = dx * ey - dy * ex;
    if (hit === undefined && det !== 0) {
      const t = ((from.x - a.x) * ey - (from.y - a.y) * ex) / det;
      if (t > 0 && t < 1 && inside(t)) hit = t;
    }
  }
  if (hit === undefined) return;
  function boundary(outside: number, within: number) {
    for (let i = 0; i < 38; i++) {
      const t = (outside + within) / 2;
      if (inside(t)) within = t;
      else outside = t;
    }
    return outside;
  }
  return [left ? 0 : boundary(0, hit), right ? 1 : boundary(1, hit)];
}
function interpolate(a: StrokePoint, b: StrokePoint, t: number): StrokePoint {
  const mix = (v: number, w: number) => v + (w - v) * t;
  return {
    x: mix(a.x, b.x),
    y: mix(a.y, b.y),
    ...(a.width === undefined ? {} : { width: mix(a.width, b.width ?? 1) }),
  };
}

/** Return the original array on a miss. Keep piece boundaries and widths
 * in the original normalized frame throughout the gesture. */
export function eraseInk(
  points: StrokePoint[],
  geometry: Geometry,
  from: Point,
  to: Point,
  radius: number,
  strokeWidth: number,
  whole = false,
): StrokePoint[] {
  const result: StrokePoint[] = [];
  let changed = false;
  const size = (p: StrokePoint) => radius + (strokeWidth * (p.width ?? 1)) / 2;
  for (const part of strokeParts(points)) {
    if (!freehandContains(part, geometry, from, radius, strokeWidth, to)) {
      result.push(...part);
      continue;
    }
    if (whole || part.length === 1) {
      changed = true;
      continue;
    }
    let current = strokePosition(part[0], geometry);
    let restart = true;
    for (let i = 1; i < part.length; i++) {
      const a = part[i - 1],
        b = part[i];
      const next = strokePosition(b, geometry);
      const cut = cutInterval(current, next, from, to, size(a), size(b));
      current = next;
      if (restart && (!cut || cut[0] > 0)) {
        result.push(result.length ? { ...a, start: true } : a);
        restart = false;
      }
      if (!cut) {
        result.push(b);
        continue;
      }
      changed = true;
      if (cut[0] > 0) result.push(interpolate(a, b, cut[0]));
      restart = true;
      if (cut[1] < 1) {
        const edge = interpolate(a, b, cut[1]);
        result.push(result.length ? { ...edge, start: true } : edge, b);
        restart = false;
      }
    }
  }
  if (!changed) return points;
  if (result[0]?.start) {
    result[0] = { ...result[0] };
    delete result[0].start;
  }
  return result;
}
