import { fromPlainText, type Node, type Page } from '@koxora/project';
import { clippedSegment } from './interaction';
import { RICH_TEXT_KEY, richTextJson } from './rich-text';
import { buildScene, type Scene, type SceneNode } from './scene';
import {
  ELEMENT_KEY,
  geometryBounds,
  jsonObject,
  resolveAppearance,
  supportsDeviceStyle,
  tablerDeviceKinds,
} from './shapes';
import { intersects, type Point } from './viewport';

const devices = new Set<string>([
  ...tablerDeviceKinds,
  'router',
  'wireless-router',
  'network-switch',
  'network-hub',
  'gateway',
  'access-point',
  'antenna',
  'load-balancer',
  'firewall',
  'patch-panel',
  'server',
  'server-rack',
  'blade-server',
  'cloud-server',
  'workstation',
  'monitor',
  'laptop',
  'printer',
  'tablet',
  'phone',
  'ip-phone',
  'camera',
  'video-camera',
  'nas',
  'storage-array',
]);

export function isNetworkDevice(kind: string) {
  return supportsDeviceStyle(kind) || devices.has(kind);
}

// Only called for new, validated assistant nodes. Never change defaults
// when opening archives, importing page code or inserting shapes by hand.
function caption(node: Node): Node {
  if (!isNetworkDevice(node.kind)) return node;
  const element = jsonObject(node.extensions[ELEMENT_KEY]);
  const style = {
    ...jsonObject(element.style),
    labelPosition: 'below',
    align: 'center',
  };
  const extensions: Node['extensions'] = {
    ...node.extensions,
    [ELEMENT_KEY]: { ...element, style },
  };
  const text = node.content.text;
  // Browser wrapping accounts for wide glyphs and long unbroken hostnames.
  // Uniform runs remain plain editable text in the page code.
  if (
    typeof text === 'string' &&
    !text.includes('\r') &&
    text.length * resolveAppearance(node).fontSize >
      Math.min(480, Math.max(120, geometryBounds(node.geometry).width))
  ) {
    extensions[RICH_TEXT_KEY] = richTextJson(fromPlainText(text));
  }
  return { ...node, extensions };
}

const visual = (n: SceneNode) => n.visualBounds ?? n.bounds;
const side = (a: Point, b: Point, p: Point) =>
  (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
export function cableCrossing(a: Point, b: Point, c: Point, d: Point) {
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

// Score actual routes and visual boxes, including the labels below devices.
// Shared endpoints are not crossings. A cable may leave through its own
// device's bounding box, never through an unrelated device or its caption.
export function networkDefects(scene: Scene, page: Page) {
  const edges = new Map(page.connections.map((e) => [e.id, e]));
  const boxes = scene.nodes.map(visual);
  let overlaps = 0,
    obstructions = 0,
    crossings = 0;
  for (const [i, box] of boxes.entries()) {
    for (let j = 0; j < i; j++) if (intersects(box, boxes[j])) overlaps++;
  }
  const lines: { a: Point; b: Point; id: string }[] = [];
  for (const edge of scene.connections) {
    const { sourceId, targetId } = edges.get(edge.id)!;
    for (let i = 1; i < edge.points.length; i++) {
      const a = edge.points[i - 1],
        b = edge.points[i];
      for (const [k, node] of scene.nodes.entries()) {
        const avoid =
          node.id === sourceId || node.id === targetId
            ? node.externalLabelBox
            : boxes[k];
        if (avoid && clippedSegment(a, b, avoid)) obstructions++;
      }
      for (const line of lines) {
        if (line.id !== edge.id && cableCrossing(a, b, line.a, line.b))
          crossings++;
      }
      lines.push({ a, b, id: edge.id });
    }
  }
  return [overlaps, obstructions + crossings, crossings];
}

interface Device {
  node: SceneNode;
  neighbours: Set<Device>;
  depth: number;
  order: number;
}

function priority(d: Device) {
  const kind = d.node.kind.replace(/^isometric-/, '');
  if (['cloud', 'cloud-network', 'modem'].includes(kind)) return 0;
  if (['router', 'gateway', 'wireless-router'].includes(kind)) return 1;
  if (kind === 'firewall') return 2;
  if (['switch', 'network-switch', 'network-hub'].includes(kind)) return 3;
  return 4;
}

// Use link adjacency, not arrow direction or randomly generated project IDs.
// Breadth-first order keeps devices on the same switch together in a tree.
function columns(scene: Scene, page: Page) {
  const devices = new Map<string, Device>(
    scene.nodes.map((node, order) => [
      node.id,
      { node, order, neighbours: new Set(), depth: -1 },
    ]),
  );
  for (const edge of page.connections) {
    const a = devices.get(edge.sourceId!),
      b = devices.get(edge.targetId!);
    if (!a || !b || a === b) continue;
    a.neighbours.add(b);
    b.neighbours.add(a);
  }
  const components: Device[][][] = [];
  const roots = [...devices.values()].sort(
    (a, b) =>
      priority(a) - priority(b) || b.neighbours.size - a.neighbours.size,
  );
  for (const root of roots) {
    if (root.depth >= 0) continue;
    const ranks: Device[][] = [];
    root.depth = 0;
    const queue = [root];
    for (const device of queue) {
      const rank = (ranks[device.depth] ??= []);
      device.order = rank.length;
      rank.push(device);
      const next = [...device.neighbours].filter((n) => n.depth === -1);
      next.sort(
        (a, b) => a.node.geometry.y - b.node.geometry.y || a.order - b.order,
      );
      for (const n of next) {
        n.depth = device.depth + 1;
        queue.push(n);
      }
    }
    components.push(ranks);
  }
  return components;
}

// For redundant links, order each column by its neighbours in the preceding
// or following column. Retain the previous order for ties and isolated leaves.
function sweep(ranks: Device[][], step: 1 | -1) {
  for (const rank of step === 1 ? ranks : [...ranks].reverse()) {
    const mean = new Map<Device, number>();
    for (const d of rank) {
      const links = [...d.neighbours].filter((n) => n.depth === d.depth - step);
      mean.set(
        d,
        links.length
          ? links.reduce((sum, n) => sum + n.order, 0) / links.length
          : d.order,
      );
    }
    rank.sort((a, b) => mean.get(a)! - mean.get(b)!);
    rank.forEach((d, i) => {
      d.order = i;
    });
  }
}

// Increase separation only where a steep link would leave through the
// upper device's caption. Auto anchors will still follow later manual moves.
function clearance(rank: Device[], centers: Map<Device, number>) {
  let distance = 0;
  for (const device of rank) {
    for (const other of device.neighbours) {
      if (other.depth !== device.depth - 1) continue;
      const delta = centers.get(device)! - centers.get(other)!;
      const upper = (delta > 0 ? other : device).node;
      const label = upper.externalLabelBox;
      if (!label) continue;
      const rise = label.y - upper.geometry.y - upper.geometry.height / 2;
      distance = Math.max(
        distance,
        (Math.abs(delta) * (label.width / 2 + 6)) / rise,
      );
    }
  }
  return Math.ceil(distance);
}

function place(
  page: Page,
  components: Device[][][],
  adaptive: boolean,
  gap: number,
) {
  const positions = new Map<string, Point>();
  let top = 0;
  for (const ranks of components) {
    const heights = ranks.map((rank) =>
      rank.reduce((h, d) => h + visual(d.node).height + 40, -40),
    );
    const height = Math.max(...heights);
    const centers = new Map<Device, number>();
    let x = 0,
      previousWidth = 0;
    for (const [i, rank] of ranks.entries()) {
      const width = Math.max(...rank.map((d) => visual(d.node).width));
      // Spread distribution switches across the height of their client
      // column. This shortens steep links without stretching single chains.
      const spread = (height - heights[i]) / rank.length;
      let y = top + spread / 2;
      for (const device of rank) {
        const { node } = device;
        const box = visual(node);
        centers.set(
          device,
          y + node.geometry.y - box.y + node.geometry.height / 2,
        );
        y += box.height + 40 + spread;
      }
      const minimum = (width + previousWidth) / 2 + gap;
      x +=
        i === 0
          ? width / 2
          : Math.max(
              minimum,
              adaptive ? Math.min(2 * height, clearance(rank, centers)) : 0,
            );
      previousWidth = width;
      for (const d of rank) {
        const g = d.node.geometry;
        positions.set(d.node.id, {
          x: Math.round(x - g.width / 2),
          y: Math.round(centers.get(d)! - g.height / 2),
        });
      }
    }
    top += height + 80;
  }
  return {
    ...page,
    nodes: page.nodes.map((node) => ({
      ...node,
      geometry: { ...node.geometry, ...positions.get(node.id) },
    })),
  };
}

export function arrangeAssistantNetwork(page: Page) {
  if (!page.nodes.some((n) => isNetworkDevice(n.kind))) return page;
  const labeled = { ...page, nodes: page.nodes.map(caption) };
  // Preserve floor plans, annotations and containers. Moving their contents
  // independently of their frames would change the meaning of the drawing.
  const linked = new Set(
    page.connections.flatMap((e) => [e.sourceId, e.targetId]),
  );
  if (
    page.nodes.some(
      (n) =>
        !isNetworkDevice(n.kind) &&
        !(
          linked.has(n.id) &&
          [
            'cloud',
            'cloud-network',
            'rectangle',
            'diamond',
            'database',
            'junction',
          ].includes(n.kind)
        ),
    )
  )
    return labeled;
  const scene = buildScene(labeled);
  let best = labeled;
  let score = networkDefects(scene, labeled);
  if (!score.some(Boolean)) return best;
  for (const candidate of networkCandidates(scene, labeled)) {
    const next = networkDefects(buildScene(candidate), candidate);
    if (!next.some(Boolean)) return candidate;
    const first = next.findIndex((value, i) => value !== score[i]);
    if (first >= 0 && next[first] < score[first]) {
      best = candidate;
      score = next;
    }
  }
  return best;
}

export function* networkCandidates(scene: Scene, labeled: Page, gap = 96) {
  const components = columns(scene, labeled);
  for (const [step, adaptive] of [
    [0, false],
    [0, true],
    [-1, true],
    [1, true],
  ] as const) {
    if (step) for (const ranks of components) sweep(ranks, step);
    yield place(labeled, components, adaptive, gap);
  }
}
