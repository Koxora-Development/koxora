import type { Brush } from '@koxora/project';
import {
  MAX_FREEHAND_POINTS,
  freehandContains,
  eraseInk,
  intersects,
  segmentDistance,
  strokePosition,
  worldToScreen,
  type Camera,
  type Point,
  type Scene,
  type SceneNode,
  type Size,
  type StrokeEdit,
  type StrokePoint,
} from '@koxora/editor-core';

export type InkTool =
  'pen' | Brush | 'highlighter' | 'eraser' | 'strokeEraser' | 'points';
export function isEraser(tool: InkTool | null) {
  return tool === 'eraser' || tool === 'strokeEraser';
}
export interface InkOptions {
  combine: boolean;
  toggle: () => void;
  separate: () => void;
  diameter: number;
  resize: (width: number) => void;
}
export type PointControls = {
  index: number;
  count: number;
  canInsert: boolean;
  pick: (index: number) => void;
  insert: () => void;
  remove: () => void;
};
export function brushFor(tool: InkTool) {
  return tool === 'pressure' || tool === 'tilt' ? tool : undefined;
}

type Sensor = Pick<
  PointerEvent,
  'pressure' | 'tiltX' | 'tiltY' | 'pointerType' | 'type'
>;
/** Pen-up reports zero pressure even when the last input sample was firm. */
export function sampleInk(
  tool: InkTool,
  point: Point,
  event: Sensor,
  last?: StrokePoint,
  elapsed = 16,
  zoom = 1,
): StrokePoint {
  if (!brushFor(tool)) return point;
  let width = 1;
  if (event.type === 'pointerup' && last?.width) width = last.width;
  else if (event.pointerType === 'pen') {
    if (
      tool === 'pressure' &&
      Number.isFinite(event.pressure) &&
      event.pressure > 0
    )
      width = 0.15 + 0.85 * Math.min(1, event.pressure);
    else if (
      tool === 'tilt' &&
      Number.isFinite(event.tiltX) &&
      Number.isFinite(event.tiltY)
    )
      width =
        0.25 + 0.75 * Math.min(1, Math.hypot(event.tiltX, event.tiltY) / 75);
  } else if (last) {
    // Screen speed simulates pressure. A fixed nib broadens vertical strokes.
    const dx = point.x - last.x,
      dy = point.y - last.y;
    const distance = Math.hypot(dx, dy);
    const speed = (distance * zoom) / Math.max(1, elapsed);
    width =
      distance === 0
        ? (last.width ?? 1)
        : tool === 'pressure'
          ? 0.18 + 0.82 / (1 + speed * 0.9)
          : 0.25 + (0.75 * Math.abs(dy)) / distance;
  }
  return { ...point, width: Math.round(width * 1000) / 1000 };
}

export function eraseSweep(
  scene: Scene,
  from: Point,
  to: Point,
  zoom: number,
  changes: Map<string, StrokePoint[]>,
  diameter: number,
  whole: boolean,
) {
  const r = diameter / (2 * zoom);
  const bounds = {
    x: Math.min(from.x, to.x) - r,
    y: Math.min(from.y, to.y) - r,
    width: Math.abs(to.x - from.x) + 2 * r,
    height: Math.abs(to.y - from.y) + 2 * r,
  };
  let changed = false;
  for (const node of scene.nodes) {
    if (
      !node.editable ||
      !node.strokePoints ||
      !intersects(bounds, node.bounds)
    )
      continue;
    const current = changes.get(node.id) ?? node.strokePoints;
    if (!current.length) continue;
    const result = eraseInk(
      current,
      node.geometry,
      from,
      to,
      r,
      node.style.strokeWidth,
      whole,
    );
    if (result === current) continue;
    if (result.length > MAX_FREEHAND_POINTS) throw new Error('Stroke limit');
    changes.set(node.id, result);
    changed = true;
  }
  return changed;
}

/** Prefer a visible handle over inserting a neighboring sample. */
export function strokeHit(
  scene: Scene,
  point: Point,
  zoom: number,
  selected?: string,
) {
  // The selected stroke's handles are painted on top, even at a crossing.
  const current = selected
    ? scene.nodes.find((node) => node.id === selected && node.editable)
    : undefined;
  if (current?.strokePoints) {
    let best = 8 / zoom;
    let hit = -1;
    for (const [index, sample] of current.strokePoints.entries()) {
      const q = strokePosition(sample, current.geometry);
      const distance = Math.hypot(point.x - q.x, point.y - q.y);
      if (distance <= best) {
        best = distance;
        hit = index;
      }
    }
    if (hit >= 0) return { id: current.id, index: hit, edit: undefined };
  }
  for (let n = scene.nodes.length - 1; n >= 0; n--) {
    const node = scene.nodes[n],
      samples = node.strokePoints;
    if (
      !node.editable ||
      !samples ||
      !freehandContains(
        samples,
        node.geometry,
        point,
        8 / zoom,
        node.style.strokeWidth,
      )
    )
      continue;
    let index = 0,
      distance = Infinity,
      segment = 0,
      edge = Infinity,
      previous: Point | undefined;
    for (const [i, p] of samples.entries()) {
      const q = strokePosition(p, node.geometry);
      const d = Math.hypot(q.x - point.x, q.y - point.y);
      if (d < distance) {
        index = i;
        distance = d;
      }
      if (previous && !p.start) {
        const e = segmentDistance(point, previous, q);
        if (e < edge) {
          segment = i - 1;
          edge = e;
        }
      }
      previous = q;
    }
    const insert =
      node.id === selected &&
      distance * zoom > 8 &&
      edge < distance &&
      samples.length > 1 &&
      samples.length < MAX_FREEHAND_POINTS;
    return {
      id: node.id,
      index: insert ? segment + 1 : index,
      edit: insert
        ? ({ type: 'insert', index: segment, point } as const)
        : undefined,
    };
  }
}
export function pointCommand(
  node: SceneNode,
  index: number,
  action: 'insert' | 'remove' | Point,
): StrokeEdit | undefined {
  const points = node.strokePoints;
  if (!node.editable || !points?.[index]) return;
  if (action === 'remove')
    return points.length > 1 ? { type: 'remove', index } : undefined;
  if (action === 'insert') {
    if (points.length < 2 || points.length >= MAX_FREEHAND_POINTS) return;
    const i = points[index + 1] && !points[index + 1].start ? index : index - 1;
    if (i < 0 || points[i + 1].start) return;
    const a = points[i],
      b = points[i + 1];
    return {
      type: 'insert',
      index: i,
      point: strokePosition(
        { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        node.geometry,
      ),
    };
  }
  const p = strokePosition(points[index], node.geometry);
  return {
    type: 'move',
    index,
    point: { x: p.x + action.x, y: p.y + action.y },
  };
}

export function paintDrawingOverlay(
  root: SVGGElement,
  tool: InkTool | null,
  node: SceneNode | undefined,
  index: number,
  cursor: Point | null,
  camera: Camera,
  size: Size,
  diameter: number,
) {
  if (root.childElementCount) root.replaceChildren();
  const circle = (p: Point, r: number, kind: string) => {
    const dot = document.createElementNS(
      'http://www.w3.org/2000/svg',
      'circle',
    );
    dot.setAttribute('class', kind);
    dot.setAttribute('cx', String(p.x));
    dot.setAttribute('cy', String(p.y));
    dot.setAttribute('r', String(r));
    root.append(dot);
  };
  if (isEraser(tool) && cursor) circle(cursor, diameter / 2, 'ink-eraser');
  if (tool !== 'points' || !node?.editable || !node.strokePoints) return;
  const screen = (p: Point) =>
    worldToScreen(strokePosition(p, node.geometry), camera, size);
  // One path for all handles, with a little space between dense pen samples.
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  let d = '',
    previous: Point | undefined;
  for (const sample of node.strokePoints) {
    const p = screen(sample);
    if (p.x < -6 || p.x > size.width + 6 || p.y < -6 || p.y > size.height + 6)
      continue;
    if (previous && Math.hypot(p.x - previous.x, p.y - previous.y) < 7)
      continue;
    previous = p;
    d += `M${p.x - 3} ${p.y - 3}h6v6h-6Z`;
  }
  path.setAttribute('d', d);
  root.append(path);
  const picked = node.strokePoints[index];
  if (picked) circle(screen(picked), 5.5, 'ink-current');
}
