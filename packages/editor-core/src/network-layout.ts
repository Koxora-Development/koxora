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
import { buildScene, unionBounds, type Scene } from './scene';
import {
  CONNECTION_KEY,
  ELEMENT_KEY,
  jsonObject,
  supportsLabelPosition,
} from './shapes';
import { readConnection } from './connections';
import {
  cableLabels,
  curveSegments,
  sampledScene,
  routeCables,
  labelObstructions,
} from './network-routing';

export interface NetworkArrangement {
  type: 'networkLayout';
  base: Page;
  ids: string[];
  orthogonal: boolean;
  routeOnly?: boolean;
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
// Completely transparent objects still belong to the editable scene.
// Keep them out of the route search and its visible-page counters.
function visibleInk(scene: Scene) {
  return {
    ...scene,
    nodes: scene.nodes.filter((n) => n.style.opacity > 0),
    connections: scene.connections.filter((c) => c.style.opacity > 0),
  };
}
function score(original: Scene, page: Page, checkCableText = false) {
  const scene = sampledScene(original);
  const [overlaps, combined, crossings] = networkDefects(scene, page);
  const boxes = scene.nodes.map((n) => n.visualBounds ?? n.bounds);
  let conflicts = 0;
  const labels = cableLabels(scene);
  for (const label of labels) {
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
    obstructions:
      combined -
      crossings +
      (checkCableText ? labelObstructions(scene, labels) : 0),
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
  {
    ids,
    orthogonal,
    routeOnly,
  }: Pick<NetworkArrangement, 'ids' | 'orthogonal' | 'routeOnly'>,
) {
  // Segment comparisons are quadratic. Bound work before constructing a scene.
  if (
    hasNetworkFrames(page) ||
    page.nodes.length > 192 ||
    page.connections.length > 384
  )
    return null;
  const budget =
    1200 -
    page.connections.reduce(
      (n, e) =>
        n +
        Math.max(
          readConnection(e).routing === 'curved' ? curveSegments : 3,
          1 + e.waypoints.length,
        ),
      0,
    );
  if (budget < 0) return null;
  const styles = [
    ...project.themes.flatMap((t) => t.styles),
    ...project.documents.flatMap((d) => d.styles),
  ];
  const render = (p: Page) => buildScene(p, styles, project.datasets, project);
  const scene = render(page);
  if (routeOnly) {
    const visible = visibleInk(scene);
    const before = score(visible, page, true);
    const devices = new Set(page.nodes.filter(isDevice).map((n) => n.id));
    const { next, summary } = routeCables(
      page,
      sampledScene(visible),
      new Set(ids),
      devices,
      budget,
    );
    const proposed = next === page ? scene : render(next);
    const after =
      next === page ? before : score(visibleInk(proposed), next, true);
    return {
      page: next,
      scene: proposed,
      before,
      after,
      changed: next !== page,
      bends: summary.rerouted,
      count: 0,
      summary,
    };
  }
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
