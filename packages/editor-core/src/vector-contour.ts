import {
  vectorCoordinates,
  visitVectorPath,
  type VectorArtwork,
  type VectorPart,
} from '@koxora/project';
import {
  iconPortDirections,
  segmentBoundary,
  type Segment,
} from './icon-contour';
import type { Point } from './viewport';

// Keep curve subdivision bounded independently of the size and coordinates
// of the imported file. Units match the library icon intersection routine.
const MAX_POINTS = 8192;
const TOLERANCE = 0.015;
type Plot = (point: Point) => void;

function painted(color: string) {
  if (/^(none|transparent|#[\da-f]{3}0|#[\da-f]{6}00)$/i.test(color))
    return false;
  const components = color.match(/[\d.]+%?/g);
  return (
    !/^rgba?/i.test(color) ||
    components?.length !== 4 ||
    parseFloat(components[3]) > 0
  );
}

// Clip to the nested SVG viewport. A filled polygon gains a new edge along
// the clipping plane. Disconnected stroke segments must stay disconnected.
function clip(points: Point[], filled: boolean, segments: Segment[]) {
  if (points.length < 2) return;
  if (!filled) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      let start = 0,
        end = 1;
      for (const axis of ['x', 'y'] as const) {
        const d = b[axis] - a[axis];
        if (!d) {
          if (a[axis] < 0 || a[axis] > 24) end = -1;
        } else {
          const t = -a[axis] / d,
            u = (24 - a[axis]) / d;
          start = Math.max(start, Math.min(t, u));
          end = Math.min(end, Math.max(t, u));
        }
      }
      const at = (t: number) => ({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      });
      if (end > start) segments.push([at(start), at(end)]);
    }
    return;
  }
  for (const axis of ['x', 'y'] as const) {
    for (const limit of [0, 24]) {
      const inside = (p: Point) =>
        limit ? p[axis] <= limit : p[axis] >= limit;
      if (!points.length) return;
      if (points.every(inside)) continue;
      const clipped: Point[] = [];
      let prev = points[points.length - 1];
      for (const next of points) {
        if (inside(prev) !== inside(next)) {
          const t = (limit - prev[axis]) / (next[axis] - prev[axis]);
          clipped.push({
            x: prev.x + (next.x - prev.x) * t,
            y: prev.y + (next.y - prev.y) * t,
            [axis]: limit,
          });
        }
        if (inside(next)) clipped.push(next);
        prev = next;
      }
      points = clipped;
    }
  }
  if (points.length < 3) return;
  for (let i = 0; i < points.length; i++)
    segments.push([points[i], points[(i + 1) % points.length]]);
}

// A clipped concave path or a cutout can traverse the same line twice.
// Resolve overlapping axis-aligned spans across all subpaths of this fill
// before intersecting rays, so no artificial line bridges an empty gap.
function appendFill(edges: Segment[], evenOdd: boolean, segments: Segment[]) {
  const horizontal = new Map<number, [number, number][]>();
  const vertical = new Map<number, [number, number][]>();
  for (const [a, b] of edges) {
    const upright = a.x === b.x;
    if (!upright && a.y !== b.y) {
      segments.push([a, b]);
      continue;
    }
    const groups = upright ? vertical : horizontal;
    const at = upright ? a.x : a.y;
    const events = groups.get(at) ?? [];
    events.push([upright ? a.y : a.x, 1], [upright ? b.y : b.x, -1]);
    groups.set(at, events);
  }
  for (const groups of [horizontal, vertical]) {
    for (const [at, events] of groups) {
      events.sort((a, b) => a[0] - b[0]);
      const point = (v: number) =>
        groups === vertical ? { x: at, y: v } : { x: v, y: at };
      let winding = 0,
        previous = 0;
      for (const [value, delta] of events) {
        if (value > previous && (evenOdd ? winding % 2 : winding))
          segments.push([point(previous), point(value)]);
        previous = value;
        winding += delta;
      }
    }
  }
}

// SVG endpoint-to-center conversion. Work in a unit circle before applying
// the ellipse radii, x-axis rotation and the artwork's affine transform.
type Steps = (rx: number, ry: number, angle: number) => number;
function arc(
  from: Point,
  to: Point,
  args: readonly number[],
  line: Plot,
  subdivide: Steps,
) {
  const [radiusX, radiusY, degrees, large, sweep] = args;
  if (!radiusX || !radiusY || (from.x === to.x && from.y === to.y))
    return line(to);
  const radians = ((degrees % 360) * Math.PI) / 180;
  const c = Math.cos(radians),
    s = Math.sin(radians);
  const dx = (from.x - to.x) / 2,
    dy = (from.y - to.y) / 2;
  const x = (c * dx + s * dy) / radiusX,
    y = (-s * dx + c * dy) / radiusY;
  const length = Math.hypot(x, y);
  if (!length || !Number.isFinite(length)) return line(to);
  const scale = Math.max(1, length);
  const rx = radiusX * scale,
    ry = radiusY * scale;
  const k =
    (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, 1 - length * length));
  const cx = (k * y) / length,
    cy = (-k * x) / length;
  const start = Math.atan2(y / scale - cy, x / scale - cx);
  let angle = Math.atan2(-y / scale - cy, -x / scale - cx) - start;
  if (sweep && angle < 0) angle += 2 * Math.PI;
  if (!sweep && angle > 0) angle -= 2 * Math.PI;
  const steps = subdivide(rx, ry, angle);
  for (let i = 1; i < steps; i++) {
    const theta = start + (angle * i) / steps;
    const px = rx * (cx + Math.cos(theta)),
      py = ry * (cy + Math.sin(theta));
    line({
      x: (from.x + to.x) / 2 + c * px - s * py,
      y: (from.y + to.y) / 2 + s * px + c * py,
    });
  }
  line(to);
}

function trace(art: VectorArtwork, recolor: boolean) {
  const segments: Segment[] = [];
  const [left, top, width, height] = art.viewBox;
  let remaining = MAX_POINTS;
  function part({ tag, attributes: a }: VectorPart) {
    const fill =
      tag !== 'line' &&
      Number(a['fill-opacity'] ?? 1) > 0 &&
      ((recolor && a.fill !== 'none') || painted(a.fill ?? '#000'));
    const stroke =
      Number(a['stroke-opacity'] ?? 1) > 0 &&
      Number(a['stroke-width'] ?? 1) > 0 &&
      painted(a.stroke ?? 'none');
    if (!Number(a.opacity ?? 1) || (!fill && !stroke)) return;
    const [xx, yx, xy, yy, tx, ty] = a.transform
      ? vectorCoordinates(a.transform)
      : [1, 0, 0, 1, 0, 0];
    const transform = ({ x, y }: Point) => ({
      x: (24 * (xx * x + xy * y + tx - left)) / width,
      y: (24 * (yx * x + yy * y + ty - top)) / height,
    });
    // Bound the second derivative in the transformed viewport. A small
    // sweep on a stretched ellipse can have a large visible sagitta.
    const scale =
      24 * Math.hypot(xx / width, xy / width, yx / height, yy / height);
    const subdivide: Steps = (rx, ry, angle) => {
      const n =
        Math.abs(angle) *
        Math.sqrt((scale * Math.max(rx, ry)) / (8 * TOLERANCE));
      return Math.min(256, Math.max(4, 4 * Math.ceil(n / 4)));
    };
    const filledEdges: Segment[] = [];
    let points: Point[] = [];
    function flush() {
      if (points.length >= 2) {
        const [p, q] = points;
        const area =
          fill &&
          points.some(
            (r) =>
              Math.abs((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)) >
              1e-12,
          );
        if (area) clip(points, true, filledEdges);
        if (stroke) clip(points, false, segments);
      }
      points = [];
    }
    let current = { x: 0, y: 0 },
      start = current;
    function plot(point: Point) {
      const prev = points.at(-1);
      if (prev && prev.x === point.x && prev.y === point.y) return;
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y))
        remaining = -1;
      if (--remaining >= 0) points.push(point);
    }
    function line(p: Point) {
      current = p;
      plot(transform(p));
    }
    function move(p: Point) {
      flush();
      start = p;
      line(p);
    }
    // Approximate in the normalized viewport so stretched and sheared
    // curves get the same tolerance as paths in library icons.
    function curve(control: Point, end: Point, second?: Point) {
      const p = transform(current),
        q = transform(control),
        r = transform(second ?? end),
        t = transform(end);
      const bend = (a: Point, b: Point, c: Point) =>
        Math.hypot(a.x - 2 * b.x + c.x, a.y - 2 * b.y + c.y);
      const acceleration = second
        ? 6 * Math.max(bend(p, q, r), bend(q, r, t))
        : 2 * bend(p, q, r);
      const steps = Math.min(
        256,
        Math.ceil(Math.sqrt(acceleration / (8 * TOLERANCE))),
      );
      for (let i = 1; i < steps && remaining >= 0; i++) {
        const v = i / steps,
          u = 1 - v;
        const sample = (k: 'x' | 'y') =>
          second
            ? u * u * u * p[k] +
              3 * u * u * v * q[k] +
              3 * u * v * v * r[k] +
              v * v * v * t[k]
            : u * u * p[k] + 2 * u * v * q[k] + v * v * t[k];
        plot({ x: sample('x'), y: sample('y') });
      }
      line(end);
    }
    if (tag === 'path') {
      let cubic: Point | undefined, quadratic: Point | undefined;
      visitVectorPath(a.d, (command, values) => {
        if (remaining < 0) return;
        const type = command.toUpperCase();
        const relative = command !== type;
        const origin = relative ? current : { x: 0, y: 0 };
        const point = (i: number) => ({
          x: origin.x + values[i],
          y: origin.y + values[i + 1],
        });
        const reflect = (p: Point = current) => ({
          x: 2 * current.x - p.x,
          y: 2 * current.y - p.y,
        });
        const previousCubic = cubic,
          previousQuadratic = quadratic;
        cubic = quadratic = undefined;
        switch (type) {
          case 'M':
            move(point(0));
            break;
          case 'Z':
            line(start);
            break;
          case 'L':
            line(point(0));
            break;
          case 'H':
            line({ x: origin.x + values[0], y: current.y });
            break;
          case 'V':
            line({ x: current.x, y: origin.y + values[0] });
            break;
          case 'A':
            arc(current, point(5), values, line, subdivide);
            break;
          case 'C':
          case 'S':
            cubic = point(values.length - 4);
            curve(
              type === 'S' ? reflect(previousCubic) : point(0),
              point(values.length - 2),
              cubic,
            );
            break;
          case 'Q':
          case 'T':
            quadratic = type === 'T' ? reflect(previousQuadratic) : point(0);
            curve(quadratic, point(values.length - 2));
            break;
        }
      });
    } else if (tag === 'line') {
      move({ x: Number(a.x1 ?? 0), y: Number(a.y1 ?? 0) });
      line({ x: Number(a.x2 ?? 0), y: Number(a.y2 ?? 0) });
    } else if (tag === 'polygon' || tag === 'polyline') {
      const coords = vectorCoordinates(a.points);
      for (let i = 0; i < coords.length; i += 2)
        line({ x: coords[i], y: coords[i + 1] });
      if (tag === 'polygon') line({ x: coords[0], y: coords[1] });
    } else if (tag === 'rect') {
      const x = Number(a.x ?? 0),
        y = Number(a.y ?? 0),
        w = Number(a.width),
        h = Number(a.height);
      const rx = Math.min(w / 2, Number(a.rx ?? a.ry ?? 0)),
        ry = Math.min(h / 2, Number(a.ry ?? a.rx ?? 0));
      const corner = (x: number, y: number) =>
        arc(current, { x, y }, [rx, ry, 0, 0, 1], line, subdivide);
      move({ x: x + rx, y });
      line({ x: x + w - rx, y });
      corner(x + w, y + ry);
      line({ x: x + w, y: y + h - ry });
      corner(x + w - rx, y + h);
      line({ x: x + rx, y: y + h });
      corner(x, y + h - ry);
      line({ x, y: y + ry });
      corner(x + rx, y);
    } else {
      const x = Number(a.cx ?? 0),
        y = Number(a.cy ?? 0);
      const rx = Number(a.r ?? a.rx),
        ry = Number(a.r ?? a.ry);
      const steps = subdivide(rx, ry, 2 * Math.PI);
      for (let i = 0; i <= steps; i++) {
        const theta = (i * 2 * Math.PI) / steps;
        line({ x: x + rx * Math.cos(theta), y: y + ry * Math.sin(theta) });
      }
    }
    flush();
    if (filledEdges.length)
      appendFill(filledEdges, a['fill-rule'] === 'evenodd', segments);
  }
  for (const p of art.parts) {
    part(p);
    if (remaining < 0 || segments.length > MAX_POINTS) return [];
  }
  return segments;
}

// Keep at most one bounded batch of flattened drawings across the editor.
// The independent direction cache below survives eviction. Recomputing a
// path on demand never changes a saved endpoint or its fallback behavior.
let batch = new WeakMap<object, Segment[]>();
let count = 0;
function segmentsFor(key: object, art: VectorArtwork, recolor: boolean) {
  const cached = batch.get(key);
  if (cached) return cached;
  const segments = trace(art, recolor);
  if (count + segments.length > 65536) {
    batch = new WeakMap();
    count = 0;
  }
  batch.set(key, segments);
  count += segments.length;
  return segments;
}
function prepare(art: VectorArtwork, recolor: boolean) {
  const hits = new Map<string, Point>();
  if (!segmentsFor(hits, art, recolor).length) return;
  const rayBoundary = (toward: Point, width: number, height: number) => {
    const x = toward.x / width - 0.5,
      y = toward.y / height - 0.5;
    const k = Math.max(Math.abs(x), Math.abs(y)) || 1;
    const key = Math.round((x / k) * 1e9) + ',' + Math.round((y / k) * 1e9);
    let point = hits.get(key);
    if (!point) {
      point = segmentBoundary(
        segmentsFor(hits, art, recolor),
        { x: x + 0.5, y: y + 0.5 },
        1,
        1,
      );
      if (hits.size >= 64) hits.delete(hits.keys().next().value!);
      hits.set(key, point);
    }
    return { x: point.x * width, y: point.y * height };
  };
  return { rayBoundary, portDirections: iconPortDirections(rayBoundary) };
}

// A project can reference the same immutable drawing from many placements.
// Compute only when a user connects it, and release it with its source bytes.
const contours = [false, true].map(
  () => new WeakMap<VectorArtwork, ReturnType<typeof prepare>>(),
);
export function vectorContour(art: VectorArtwork, recolor: boolean) {
  const cache = contours[Number(recolor)];
  if (!cache.has(art)) cache.set(art, prepare(art, recolor));
  return cache.get(art);
}
