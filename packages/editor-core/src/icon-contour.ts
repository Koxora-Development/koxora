import type { Point } from './viewport';

export type Segment = [Point, Point];
type Path = { d: string; fill?: boolean | string; dash?: number[] };

// Only called on the build-time generator's absolute M/L/Q/C/Z commands in
// a 24-unit view box. Never parse markup or coordinates from a project here.
function trace({ d, dash, fill }: Path, segments: Segment[], aspect: number) {
  const unit = iconDashScale(aspect, 1);
  let start = { x: 0, y: 0 },
    current = start;
  let dashIndex = 0,
    remaining = 0;
  function line(next: Point) {
    if (!dash) {
      segments.push([current, next]);
    } else {
      const dx = next.x - current.x,
        dy = next.y - current.y,
        length = Math.hypot((dx * aspect) / unit, dy / unit);
      const at = (t: number) => ({
        x: current.x + (t * dx) / length,
        y: current.y + (t * dy) / length,
      });
      let offset = 0;
      while (offset < length) {
        const to = Math.min(length, offset + remaining);
        if (dashIndex % 2 === 0) segments.push([at(offset), at(to)]);
        remaining -= to - offset;
        if (remaining < 1e-8) {
          dashIndex = (dashIndex + 1) % dash.length;
          remaining = dash[dashIndex];
        }
        offset = to;
      }
    }
    current = next;
  }
  for (const match of d.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const [, cmd, values] = match;
    if (cmd === 'Z') {
      line(start);
      continue;
    }
    const [x, y, a, b, c, e] = values.split(' ').map(Number);
    if (cmd === 'M') {
      if (fill && current !== start) line(start);
      start = current = { x, y };
      dashIndex = 0;
      remaining = dash?.[0] ?? 0;
    } else if (cmd === 'L') line({ x, y });
    else {
      const origin = current;
      // Bound the deviation of the chord by max |B''| / (8 * steps²).
      const cubic = cmd === 'C';
      const acceleration =
        (cubic ? 6 : 2) *
        Math.max(
          Math.hypot(origin.x - 2 * x + a, origin.y - 2 * y + b),
          cubic ? Math.hypot(x - 2 * a + c, y - 2 * b + e) : 0,
        );
      const steps = Math.max(
        1,
        Math.ceil(Math.sqrt(acceleration / (8 * 0.015))),
      );
      for (let step = 1; step <= steps; step++) {
        const t = step / steps,
          u = 1 - t;
        const sample = (p0: number, p1: number, p2: number, p3: number) =>
          cubic
            ? u * u * u * p0 +
              3 * u * u * t * p1 +
              3 * u * t * t * p2 +
              t * t * t * p3
            : u * u * p0 + 2 * u * t * p1 + t * t * p2;
        line({ x: sample(origin.x, x, a, c), y: sample(origin.y, y, b, e) });
      }
    }
  }
  if (fill && current !== start) line(start);
}

// Keep the number of dash intervals bounded even for extreme aspect ratios.
export function iconDashScale(x: number, y: number) {
  return Math.max(Math.min(x, y), Math.max(x, y) / 8);
}
export function iconContour(paths: readonly Path[]) {
  const dashed = paths.some((p) => p.dash);
  let aspect = 0;
  let segments: Segment[] | undefined;
  return (toward: Point, width: number, height: number) => {
    const ratio = dashed ? width / height : 1;
    if (!segments || aspect !== ratio) {
      aspect = ratio;
      segments = [];
      for (const path of paths) trace(path, segments, aspect);
    }
    return segmentBoundary(segments, toward, width, height);
  };
}

// Shared by library icons and normalized custom artwork in a 24-unit square.
export function segmentBoundary(
  segments: readonly Segment[],
  toward: Point,
  width: number,
  height: number,
) {
  const dx = (toward.x * 24) / width - 12,
    dy = (toward.y * 24) / height - 12;
  const magnitude = Math.max(Math.abs(dx), Math.abs(dy));
  const vx = magnitude ? dx / magnitude : 1,
    vy = magnitude ? dy / magnitude : 0;
  const goalX = 12 + vx * 12,
    goalY = 12 + vy * 12;
  let best = -Infinity,
    distance = Infinity;
  let x = 12,
    y = 12;
  // Outermost intersection ignores holes. A ray can miss all paths, e.g.
  // between disconnected dots. In that case attach to the nearest drawn
  // segment instead of suspending an endpoint in empty space.
  for (const [a, b] of segments) {
    const sx = b.x - a.x,
      sy = b.y - a.y;
    const det = sx * vy - sy * vx;
    if (Math.abs(det) > 1e-9) {
      const t = ((12 - a.x) * vy - (12 - a.y) * vx) / det;
      if (t >= -1e-8 && t <= 1 + 1e-8) {
        const px = a.x + sx * t,
          py = a.y + sy * t;
        const projection = (px - 12) * vx + (py - 12) * vy;
        if (projection > 0.1 && projection > best) {
          x = px;
          y = py;
          best = projection;
        }
      }
    }
    if (best === -Infinity) {
      const along =
        ((goalX - a.x) * sx + (goalY - a.y) * sy) / (sx * sx + sy * sy || 1);
      const t = Math.min(1, Math.max(0, along));
      const px = a.x + t * sx,
        py = a.y + t * sy;
      const d = (goalX - px) ** 2 + (goalY - py) ** 2;
      if (d < distance) {
        x = px;
        y = py;
        distance = d;
      }
    }
  }
  return {
    x: (Math.min(24, Math.max(0, x)) * width) / 24,
    y: (Math.min(24, Math.max(0, y)) * height) / 24,
  };
}

const directions = [4, 8, 16, 32].flatMap((count) =>
  Array.from({ length: count }, (_, i) => i)
    .filter((i) => count === 4 || i % 2 === 1)
    .map((i) => {
      const angle = (i * 2 * Math.PI) / count;
      const dx = Math.sin(angle),
        dy = -Math.cos(angle);
      const k = 0.5 / Math.max(Math.abs(dx), Math.abs(dy));
      return {
        x: Math.round((0.5 + dx * k) * 1e6) / 1e6,
        y: Math.round((0.5 + dy * k) * 1e6) / 1e6,
      };
    }),
);

// Generate candidate directions independently of stored anchors. A narrow
// stroke can have just two ends. An X can have four diagonal tips. Larger
// drawings can offer more points without imposing a fixed cardinal layout.
export function iconPortDirections(
  boundary: ReturnType<typeof iconContour>,
  dashed = false,
) {
  let aspect = 0;
  let candidates: { anchor: Point; point: Point }[] | undefined;
  return (width: number, height: number) => {
    if (width <= 0 || height <= 0) return [];
    const ratio = dashed ? width / height : 1;
    if (!candidates || aspect !== ratio) {
      aspect = ratio;
      candidates = directions.map((anchor) => {
        const { x, y } = boundary(
          { x: anchor.x * aspect, y: anchor.y },
          aspect,
          1,
        );
        return { anchor, point: { x: x / aspect, y } };
      });
      // Prefer direct hits on the outer drawing before positions reached
      // via the nearest-segment fallback or near the center of the glyph.
      candidates.sort((a, b) => {
        const rank = ({ point, anchor }: typeof a) => {
          const dx = point.x - 0.5,
            dy = point.y - 0.5;
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 0.18) return 2;
          const deviation = dx * (anchor.y - 0.5) - dy * (anchor.x - 0.5);
          return Math.abs(deviation) < 0.001 ? 0 : 1;
        };
        return rank(a) - rank(b);
      });
    }
    const selected: typeof candidates = [];
    const separation = Math.max(
      22,
      Math.min(44, Math.min(width, height) * 0.38),
    );
    for (const candidate of candidates) {
      const { point: p } = candidate;
      if (selected.length && Math.hypot(p.x - 0.5, p.y - 0.5) < 0.12) continue;
      if (
        !selected.some(
          ({ point: q }) =>
            Math.hypot((q.x - p.x) * width, (q.y - p.y) * height) < separation,
        )
      )
        selected.push(candidate);
    }
    return selected.map(({ anchor }) => anchor);
  };
}
