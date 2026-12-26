import { duplicatesNetworkPath } from './connection-identity';
import {
  networkDevice,
  type Node,
  type Page,
  type Project,
} from '@koxora/project';
import {
  isNetworkDevice,
  networkCandidates,
  networkDefects,
} from './assistant-network';
import { intersects } from './viewport';
import { buildScene, unionBounds, wrapLabelLines, type Scene } from './scene';
import {
  CONNECTION_KEY,
  ELEMENT_KEY,
  jsonObject,
  supportsLabelPosition,
} from './shapes';
import { readConnection } from './connections';

export interface NetworkArrangement {
  type: 'networkLayout';
  base: Page;
  ids: string[];
  orthogonal: boolean;
}
function below(node: Node) {
  const element = jsonObject(node.extensions[ELEMENT_KEY]);
  const style = jsonObject(element.style);
  if (
    node.styleId !== undefined ||
    !supportsLabelPosition(node.kind) ||
    (element.style !== undefined && style !== element.style) ||
    style.labelPosition !== undefined
  )
    return node;
  return {
    ...node,
    extensions: {
      ...node.extensions,
      [ELEMENT_KEY]: {
        ...element,
        version: 1,
        style: { ...style, labelPosition: 'below' },
      },
    },
  };
}
// Account for space taken by cable text, including wrapped labels and
// non-centred text. Reserve the entire rich text box for styled captions.
function cableLabels(scene: Scene) {
  return scene.connections.flatMap(({ label, labelPoint, style, richText }) => {
    if (!label && !richText) return [];
    const size = style.fontSize;
    const lines = wrapLabelLines(label, 240, size);
    const w = richText
      ? 240
      : Math.min(
          240,
          Math.max(...lines.map((line) => Array.from(line).length)) *
            size *
            0.82,
        );
    const height = richText ? 512 : lines.length * size * 1.25 + 8;
    return [
      {
        x:
          labelPoint.x -
          (style.align === 'left' ? 0 : style.align === 'right' ? w : w / 2) -
          5,
        y: labelPoint.y - (richText ? 24 : height / 2),
        width: w + 10,
        height,
      },
    ];
  });
}
// Score a bounded approximation of a cubic Bézier, never its control
// polygon. The preview and committed connection retain their original curve.
const curveSegments = 24;
function score(original: Scene, page: Page) {
  const scene = {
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
  const [overlaps, combined, crossings] = networkDefects(scene, page);
  const boxes = scene.nodes.map((n) => n.visualBounds ?? n.bounds);
  let conflicts = 0;
  for (const label of cableLabels(scene)) {
    for (const box of boxes) if (intersects(label, box)) conflicts++;
    boxes.push(label);
  }
  let length = 0;
  for (const { points } of scene.connections) {
    for (let i = 1; i < points.length; i++) {
      length += Math.hypot(
        points[i].x - points[i - 1].x,
        points[i].y - points[i - 1].y,
      );
    }
  }
  return {
    overlaps: overlaps + conflicts,
    obstructions: combined - crossings,
    crossings,
    length: Math.round(length),
  };
}
type Score = ReturnType<typeof score>;
function wins(current: Score, candidate: Score) {
  if (
    candidate.overlaps > current.overlaps ||
    candidate.crossings > current.crossings ||
    candidate.obstructions > current.obstructions
  )
    return false;
  return (
    candidate.overlaps < current.overlaps ||
    candidate.crossings < current.crossings ||
    candidate.obstructions < current.obstructions ||
    (candidate.crossings + candidate.obstructions + candidate.overlaps > 0 &&
      candidate.length < current.length)
  );
}

export function hasNetworkFrames(page: Page) {
  return page.nodes.some((n) =>
    ['container', 'swimlane-horizontal', 'swimlane-vertical'].includes(n.kind),
  );
}
// A device imported as an ordinary shape can acquire a network profile later.
function isDevice(node: Node) {
  return isNetworkDevice(node.kind) || networkDevice(node) !== undefined;
}
export function previewNetwork(
  project: Project,
  page: Page,
  { ids, orthogonal }: Pick<NetworkArrangement, 'ids' | 'orthogonal'>,
) {
  // Segment comparisons are quadratic. Bound work before constructing a scene.
  if (
    hasNetworkFrames(page) ||
    page.nodes.length > 192 ||
    page.connections.length > 384 ||
    page.connections.reduce(
      (n, e) =>
        n +
        Math.max(
          readConnection(e).routing === 'curved' ? curveSegments : 3,
          1 + e.waypoints.length,
        ),
      0,
    ) > 1200
  )
    return null;
  const styles = [
    ...project.themes.flatMap((t) => t.styles),
    ...project.documents.flatMap((d) => d.styles),
  ];
  const render = (p: Page) => buildScene(p, styles, project.datasets, project);
  const scene = render(page);
  const editable = new Set(
    scene.nodes.filter((n) => n.editable).map((n) => n.id),
  );
  const links = new Set(
    scene.connections.filter((c) => c.editable).map((c) => c.id),
  );
  const selection = new Set(ids);
  const fixed = new Set<string>();
  for (const edge of page.connections) {
    if (
      edge.waypoints.length ||
      !links.has(edge.id) ||
      !edge.sourceId ||
      !edge.targetId
    ) {
      if (edge.sourceId) fixed.add(edge.sourceId);
      if (edge.targetId) fixed.add(edge.targetId);
    }
  }
  const moving = new Set(
    page.nodes
      .filter(
        (n) =>
          editable.has(n.id) &&
          !fixed.has(n.id) &&
          (!ids.length || selection.has(n.id)) &&
          !networkDevice(n)?.pinned &&
          n.metadata.pinned !== true &&
          n.geometry.pinned !== true &&
          (isDevice(n) ||
            ['cloud', 'cloud-network', 'database', 'junction'].includes(
              n.kind,
            )),
      )
      .map((n) => n.id),
  );
  const candidates = page.nodes.filter((n) => moving.has(n.id));
  if (!candidates.some(isDevice)) return null;
  const routes = new Set(
    page.connections
      .filter(
        (e) =>
          !!e.sourceId &&
          !!e.targetId &&
          moving.has(e.sourceId) &&
          moving.has(e.targetId) &&
          e.sourceId !== e.targetId &&
          links.has(e.id) &&
          !e.waypoints.length &&
          readConnection(e).routing === 'straight' &&
          (jsonObject(e.extensions[CONNECTION_KEY]).routing ?? 'straight') ===
            'straight',
      )
      .map((e) => e.id),
  );
  const initial = score(scene, page);
  let best = page,
    result = initial;
  let bends = 0;
  function consider(next: Page, prefer = false, count = 0) {
    const rendered = render(next);
    if (
      rendered.nodes.length !== scene.nodes.length ||
      rendered.connections.length !== scene.connections.length
    )
      return;
    const metric = score(rendered, next);
    const same =
      metric.crossings === result.crossings &&
      metric.obstructions === result.obstructions &&
      metric.overlaps === result.overlaps;
    if (wins(result, metric) || (prefer && same)) {
      best = next;
      result = metric;
      bends = count;
    }
  }
  const labeled = {
    ...page,
    nodes: page.nodes.map((n) =>
      moving.has(n.id) && isNetworkDevice(n.kind) ? below(n) : n,
    ),
  };
  if (labeled.nodes.some((n, i) => n !== page.nodes[i])) consider(labeled);
  function reroute(candidate: Page, prefer = false) {
    if (!orthogonal || !routes.size) return;
    const connections = candidate.connections.map((e) =>
      routes.has(e.id)
        ? {
            ...e,
            extensions: {
              ...e.extensions,
              [CONNECTION_KEY]: {
                ...jsonObject(e.extensions[CONNECTION_KEY]),
                version: 1,
                routing: 'orthogonal',
              },
            },
          }
        : e,
    );
    if (!duplicatesNetworkPath(page, connections))
      consider({ ...candidate, connections }, prefer, routes.size);
  }
  reroute(best, true);
  if (result.overlaps || result.obstructions || result.crossings) {
    const subset = {
      ...best,
      nodes: best.nodes.filter((n) => moving.has(n.id)),
      connections: best.connections.filter(
        (e) => moving.has(e.sourceId ?? '') && moving.has(e.targetId ?? ''),
      ),
    };
    const original = unionBounds(candidates.map((n) => n.geometry))!;
    const diagram = render(subset);
    const gap = Math.max(
      96,
      ...cableLabels(diagram).map((box) => box.width + 48),
    );
    for (const trial of networkCandidates(diagram, subset, gap)) {
      const bounds = unionBounds(trial.nodes.map((n) => n.geometry))!;
      const dx = original.x - bounds.x,
        dy = original.y - bounds.y;
      const moved = new Map(
        trial.nodes.map((n) => [
          n.id,
          {
            ...n,
            geometry: {
              ...n.geometry,
              x: n.geometry.x + dx,
              y: n.geometry.y + dy,
            },
          },
        ]),
      );
      const next = {
        ...page,
        nodes: page.nodes.map((n) => moved.get(n.id) ?? n),
      };
      consider(next);
      reroute(next, best === next);
    }
  }
  const changed =
    best.nodes.some((n, i) => n !== page.nodes[i]) ||
    best.connections !== page.connections;
  return {
    page: best,
    scene: render(best),
    before: initial,
    after: result,
    changed,
    bends,
    count: moving.size,
  };
}
