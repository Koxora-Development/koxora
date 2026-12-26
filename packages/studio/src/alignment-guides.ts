import { unionBounds, type Bounds } from '@koxora/editor-core';

type Box = { id: string; bounds: Bounds };
type Guide = { x1: number; x2: number; y1: number; y2: number };
// Compare the group's rotated bounding box with visible neighbours. Guides
// are transient. Movement still follows the chosen grid and pointer position.
export function alignmentGuides(
  nodes: readonly Box[],
  moving: ReadonlySet<string>,
  zoom: number,
  all: readonly Box[] = nodes,
): Guide[] {
  const box = unionBounds(
    all.filter((n) => moving.has(n.id)).map((n) => n.bounds),
  );
  if (!box) return [];
  const result: Guide[] = [];
  for (const horizontal of [false, true]) {
    const axis = horizontal ? 'y' : 'x',
      extent = horizontal ? 'height' : 'width',
      other = horizontal ? 'x' : 'y',
      length = horizontal ? 'width' : 'height';
    let best: Guide | undefined;
    let distance = Infinity;
    for (const node of nodes) {
      if (moving.has(node.id)) continue;
      const b = node.bounds;
      for (const ratio of [0, 0.5, 1]) {
        const position = b[axis] + b[extent] * ratio;
        const delta = Math.abs(position - box[axis] - box[extent] * ratio);
        if (delta > 3 / zoom || delta >= distance) continue;
        distance = delta;
        const start = Math.min(box[other], b[other]);
        const end = Math.max(box[other] + box[length], b[other] + b[length]);
        best = horizontal
          ? { x1: start, x2: end, y1: position, y2: position }
          : { x1: position, x2: position, y1: start, y2: end };
      }
    }
    if (best) result.push(best);
  }
  return result;
}
