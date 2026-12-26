import {
  createProject,
  validateProject,
  type Page,
  type Project,
  type Node,
  type TableTextRegions,
  MAX_TABLE_CELL_TEXT,
  FLOATING_CONNECTIONS_FEATURE,
  TABLE_CALCULATION_FEATURE,
  TEXT_REGIONS_KEY,
  TEXT_REGIONS_FEATURE,
  ADVANCED_TEXT_REGIONS_FEATURE,
  CONNECTION_DECORATIONS_FEATURE,
  CONNECTION_PORTS_FEATURE,
  TRIANGLE_MARKERS_FEATURE,
  hasTriangleMarker,
  type EndpointMarker,
} from '@koxora/project';
import { readConnection, type ConnectionOptions } from './connections';
import { buildScene, unionBounds, wrapLabelLines } from './scene';
import {
  shapeCenter,
  layerStates,
  CONNECTION_KEY,
  DEFAULT_APPEARANCE,
  ELEMENT_KEY,
  jsonObject,
} from './shapes';
import { readTextRegions, tableTextSummary } from './text-regions';
import { flowGeometries } from './flow-layout';
import { hierarchyGeometries } from './hierarchy-layout';
import { fitBounds } from './viewport';

export type DiagramInput = 'mmd' | 'md' | 'dot';
export type DiagramOutput = DiagramInput | 'json';
export const diagramTextLimit = 256 * 1024;
import {
  bounded,
  invalid,
  unsupported,
  edgeLimit,
  nodeLimit,
  dotMarkers,
  type Topic,
  type Graph,
  type Link,
} from './diagram-model';
import { readSequence, sequenceText } from './diagram-sequence';
import { readDot, readFlow, dotRole } from './diagram-graphs';
import { entityTable, entityText, readEntities } from './diagram-entities';
import { readGantt } from './diagram-gantt';
export { DiagramTextError } from './diagram-model';
// Markers are real connector ends. Never infer a relationship from the
// direction of a drawn line or from a shape that looks like an arrow.
type Ends = readonly [EndpointMarker, EndpointMarker, boolean];
const relationships = new Map<string, Ends>([
  ['--', ['none', 'none', false]],
  ['..', ['none', 'none', true]],
  ['-->', ['none', 'open-arrow', false]],
  ['<--', ['open-arrow', 'none', false]],
  ['..>', ['none', 'open-arrow', true]],
  ['<..', ['open-arrow', 'none', true]],
  ['*--', ['filled-diamond', 'none', false]],
  ['--*', ['none', 'filled-diamond', false]],
  ['o--', ['diamond', 'none', false]],
  ['--o', ['none', 'diamond', false]],
  ['<|--', ['triangle', 'none', false]],
  ['--|>', ['none', 'triangle', false]],
  ['<|..', ['triangle', 'none', true]],
  ['..|>', ['none', 'triangle', true]],
]);
function relation(
  source: EndpointMarker,
  target: EndpointMarker,
  style: string,
) {
  const arrow = (end: EndpointMarker) => (end === 'arrow' ? 'open-arrow' : end);
  if (style !== 'dotted')
    for (const [symbol, [a, b, dash]] of relationships)
      if (
        a === arrow(source) &&
        b === arrow(target) &&
        dash === (style === 'dashed')
      )
        return symbol;
  return unsupported();
}
// Deliberately small grammars: never evaluate directives, URLs, markup,
// scripts, external references or template expressions from a diagram.
const namePattern = /^[A-Za-z_][A-Za-z_0-9]{0,62}$/;
const reserved =
  /^(?:class|classDiagram|end|direction|namespace|note|for|style|classDef|cssClass|link|callback|click|hideEmptyMembersBox|constructor|prototype|__proto__|href|_self|_blank|_parent|_top|o)$/i;
const className = (s: string) => namePattern.test(s) && !reserved.test(s);
const relationLabel = (s: string) =>
  s.length <= 64 && s === s.trim() && /^[\p{L}\p{M}\p{N} _.,/()-]*$/u.test(s);
function member(s: string) {
  return (
    s.length <= 100 &&
    s === s.trim() &&
    /^[+#~-]?[\p{L}_][\p{L}\p{M}\p{N}_.,: ]*(?:\([\p{L}\p{M}\p{N}_.,: ]*\)[\p{L}\p{M}\p{N}_.,: ]*)?$/u.test(
      s,
    )
  );
}
function heading(s: string) {
  return (
    s.length > 0 &&
    s.length <= 160 &&
    s === s.trim() &&
    /^[\p{L}\p{M}\p{N} .,;!?()'’+&/–—-]+$/u.test(s)
  );
}
function readClasses(lines: string[]): Graph {
  const topics: Topic[] = [],
    links: Link[] = [];
  const names = new Map<string, number>(),
    declared = new Set<string>();
  let block: number | undefined,
    header = false,
    horizontal = false,
    hasDirection = false;
  function ensure(name: string, line: number) {
    if (!className(name)) invalid(line);
    if (!names.has(name)) {
      bounded(topics.length < nodeLimit);
      names.set(name, topics.length);
      topics.push({ title: name, fields: [], methods: [] });
    }
    return names.get(name)!;
  }
  function append(index: number, text: string, line: number) {
    if (!member(text)) invalid(line);
    const topic = topics[index];
    const group = text.includes('(') ? topic.methods : topic.fields;
    group.push(text);
    bounded(
      group.length <= 16 && group.join('\n').length <= MAX_TABLE_CELL_TEXT,
    );
  }
  for (const [i, raw] of lines.entries()) {
    const s = raw.trim(),
      line = i + 1;
    if (!s || (/^%%(?:\s|$)/.test(s) && !s.includes('{'))) continue;
    if (!header) {
      if (s !== 'classDiagram') invalid(line);
      header = true;
      continue;
    }
    if (block !== undefined) {
      if (s === '}') block = undefined;
      else append(block, s, line);
      continue;
    }
    if (/^direction\s+(?:LR|TB)$/.test(s)) {
      if (hasDirection || topics.length) invalid(line);
      horizontal = s.endsWith('LR');
      hasDirection = true;
      continue;
    }
    const definition = /^class\s+(\w+)\s*(\{)?$/.exec(s);
    if (definition) {
      const name = definition[1];
      if (declared.has(name)) invalid(line);
      declared.add(name);
      const index = ensure(name, line);
      if (definition[2]) block = index;
      continue;
    }
    const extension = /^(\w+)\s*:\s*(.+)$/.exec(s);
    if (extension) {
      append(ensure(extension[1], line), extension[2], line);
      continue;
    }
    const edge = /^(\w+)\s+(\S+)\s+(\w+)(?:\s*:\s*(.+))?$/.exec(s);
    if (
      !edge ||
      !relationships.has(edge[2]) ||
      edge[1] === edge[3] ||
      !relationLabel(edge[4] ?? '')
    )
      invalid(line);
    bounded(links.length < edgeLimit);
    links.push({
      from: ensure(edge[1], line),
      to: ensure(edge[3], line),
      symbol: edge[2],
      label: edge[4] ?? '',
    });
  }
  if (!topics.length || block !== undefined) invalid(lines.length);
  return { topics, links, horizontal };
}
function readHeadings(lines: string[]): Graph {
  const topics: Topic[] = [],
    links: Link[] = [],
    stack: number[] = [];
  for (const [i, raw] of lines.entries()) {
    if (!raw.trim() || /^\s*<!--(?:(?!--).)*-->\s*$/.test(raw)) continue;
    const match = /^(#{1,6})[ \t]+(.+)$/.exec(raw.trimEnd());
    if (!match || !heading(match[2])) invalid(i + 1);
    const depth = match[1].length - 1;
    if (depth > stack.length) invalid(i + 1);
    bounded(topics.length < nodeLimit);
    stack.length = depth;
    if (depth)
      links.push({
        from: stack[depth - 1],
        to: topics.length,
        symbol: '-->',
        label: '',
      });
    stack.push(topics.length);
    topics.push({ title: match[2], depth, fields: [], methods: [] });
  }
  if (!topics.length) invalid(1);
  return { topics, links, horizontal: true };
}
export function parseDiagramText(text: string, format: DiagramInput) {
  bounded(
    text.length <= diagramTextLimit &&
      new TextEncoder().encode(text).length <= diagramTextLimit,
  );
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  bounded(
    lines.length <= 10000 &&
      lines.every((line) => line.length <= (format === 'dot' ? 8448 : 512)),
  );
  if (format === 'md') return readHeadings(lines);
  if (format === 'dot') return readDot(lines);
  const header = lines
    .map((s) => s.trim())
    .find((s) => s && !/^%%(?:\s|$)/.test(s));
  if (header === 'sequenceDiagram') return readSequence(lines);
  if (header === 'erDiagram') return readEntities(lines);
  if (header === 'gantt') return readGantt(lines);
  if (
    header === 'stateDiagram-v2' ||
    header?.startsWith('flowchart ') ||
    header?.startsWith('graph ')
  )
    return readFlow(lines);
  return readClasses(lines);
}

const colors = [
  '#dbeafe',
  '#ccfbf1',
  '#ede9fe',
  '#fef3c7',
  '#fce7f3',
  '#dcfce7',
];
function makeNode(
  topic: Topic,
  id: string,
  layerId: string,
  index: number,
): Node {
  const { title, fields, methods, depth } = topic;
  const extensions: Node['extensions'] = {};
  let text = title,
    width = 230,
    height: number;
  const isTable = depth === undefined && !topic.kind;
  const { placement, kind } = topic;
  if (topic.entityRows) {
    const regions = entityTable(title, topic.entityRows);
    width = regions.columnWidths!.reduce((sum, value) => sum + value, 0);
    height = regions.rowHeights!.reduce((sum, value) => sum + value, 0);
    extensions[TEXT_REGIONS_KEY] = regions;
    text = tableTextSummary(regions);
  } else if (isTable) {
    width = Math.min(
      560,
      Math.max(
        232,
        ...[title, ...fields, ...methods].map((s) => s.length * 10 + 38),
      ),
    );
    const blockHeight = (group: string[]) =>
      Math.max(
        46,
        20 +
          group.reduce(
            (n, s) => n + Math.ceil((s.length * 10) / (width - 32)),
            0,
          ) *
            24,
      );
    const rowHeights = [
      title.length * 11 > width - 22 ? 72 : 46,
      blockHeight(fields),
      blockHeight(methods),
    ];
    height = rowHeights.reduce((n, row) => n + row, 0);
    const regions: TableTextRegions = {
      version: 1,
      type: 'table',
      headerRow: true,
      cells: [[title], [fields.join('\n')], [methods.join('\n')]],
      rowHeights,
    };
    extensions[TEXT_REGIONS_KEY] = regions;
    text = tableTextSummary(regions);
  } else height = Math.max(76, 28 + Math.ceil(title.length / 17) * 24);
  if (kind === 'uml-actor') {
    width = 150;
    height = 152;
  }
  if (kind === 'uml-use-case' || kind === 'uml-component') {
    width = 278;
    height = Math.max(132, height * 1.6);
  }
  if (kind === 'diamond') {
    width = 248;
    height = Math.max(138, height * 1.7);
  }
  if (kind === 'uml-initial' || kind === 'uml-final') {
    width = 40;
    height = 40;
  }
  extensions[ELEMENT_KEY] = {
    version: 1,
    style: {
      stroke: '#475569',
      ...(kind === 'uml-actor' && {
        labelPosition: placement ? 'above' : 'below',
      }),
      fill: placement?.fill ?? colors[(depth ?? index) % colors.length],
      fontSize: 15,
      align: isTable ? 'left' : 'center',
      textColor: 'auto',
    },
  };
  return {
    id,
    kind: kind ?? (isTable ? 'table' : 'rounded-rectangle'),
    layerId,
    geometry: {
      x: placement?.x ?? 0,
      y: placement?.y ?? 0,
      width: placement?.width ?? width,
      height: placement?.height ?? height,
      rotation: 0,
    },
    content: { text },
    extensions,
    metadata: {},
    assetIds: [],
    dataBindings: [],
  };
}

// Database relationships can point into a shared join table. For placement
// only, orient an undirected tree outwards from its most connected entity.
// The actual links, roles, keys and cardinalities always keep their ends.
function entityLayoutEdges(nodes: Node[], connections: Page['connections']) {
  const neighbors = new Map(nodes.map((n) => [n.id, new Set<string>()]));
  for (const { sourceId, targetId } of connections) {
    neighbors.get(sourceId!)!.add(targetId!);
    neighbors.get(targetId!)!.add(sourceId!);
  }
  const [root] = [...neighbors].sort((a, b) => b[1].size - a[1].size)[0];
  const depth = new Map([[root, 0]]);
  for (const [id, level] of depth)
    for (const other of neighbors.get(id)!)
      if (!depth.has(other)) depth.set(other, level + 1);
  const edges = new Map<string, Page['connections'][number]>();
  for (const edge of connections) {
    const { sourceId: a, targetId: b } = edge;
    const [sourceId, targetId] =
      depth.get(a!)! < depth.get(b!)! ? [a!, b!] : [b!, a!];
    edges.set(sourceId + '/' + targetId, { ...edge, sourceId, targetId });
  }
  return { connections: [...edges.values()] };
}

// Layout every connected component through the same tree/flow algorithms
// as Arrange. Independent islands are packed onto separate shelves.
function arrange(page: Page, graph: Graph) {
  const adjacent = graph.topics.map(() => new Set<number>());
  for (const { from, to } of graph.links) {
    adjacent[from].add(to);
    adjacent[to].add(from);
  }
  const seen = new Set<number>();
  const components: {
    nodes: Node[];
    bounds: NonNullable<ReturnType<typeof unionBounds>>;
  }[] = [];
  for (const [index] of page.nodes.entries()) {
    if (seen.has(index)) continue;
    const group = new Set([index]);
    for (const n of group) {
      seen.add(n);
      for (const other of adjacent[n]) group.add(other);
    }
    const nodes = page.nodes.filter((_, i) => group.has(i));
    if (nodes.length > 1) {
      const ids = nodes.map((n) => n.id),
        lookup = new Set(ids);
      const subset = {
        nodes,
        layers: page.layers,
        connections: page.connections.filter(
          (c) => c.sourceId && lookup.has(c.sourceId),
        ),
      };
      const scene = buildScene(subset);
      const direction = graph.horizontal ? 'left-right' : 'top-down';
      // Entity relationships carry both multiplicities and a role.
      const uml = nodes.some((n) => n.kind.startsWith('uml-'));
      const gap = uml
        ? graph.horizontal
          ? Math.max(
              130,
              ...subset.connections.map((c) =>
                Math.min(296, readConnection(c).label.length * 13 + 62),
              ),
            )
          : 164
        : graph.topics[index].entityRows
          ? graph.horizontal
            ? Math.max(
                130,
                ...subset.connections.map(
                  (c) => readConnection(c).label.length * 10 + 50,
                ),
              )
            : 120
          : undefined;
      const tree = hierarchyGeometries(
        scene,
        graph.topics[index].entityRows
          ? entityLayoutEdges(nodes, subset.connections)
          : subset,
        ids,
        direction,
        gap,
      );
      const result = tree.ok
        ? tree
        : flowGeometries(scene, subset, ids, direction, gap);
      if (!result.ok) unsupported();
      for (const n of nodes) n.geometry = result.geometries[n.id] ?? n.geometry;
    }
    components.push({
      nodes,
      bounds: unionBounds(nodes.map((n) => n.geometry))!,
    });
  }
  const span = Math.sqrt(
    components.reduce(
      (sum, { bounds: b }) => sum + (b.width + 90) * (b.height + 90),
      0,
    ) * 1.6,
  );
  let x = 0,
    y = 0,
    nextRow = 0;
  for (const { nodes, bounds } of components) {
    if (x && x + bounds.width > span) {
      x = 0;
      y = nextRow;
    }
    for (const n of nodes) {
      n.geometry.x += x - bounds.x;
      n.geometry.y += y - bounds.y;
    }
    x += bounds.width + 90;
    nextRow = Math.max(nextRow, y + bounds.height + 90);
  }
}
// Opposite directions and parallel labels should not share a center line.
function groupRelations(links: readonly Pick<Link, 'from' | 'to'>[]) {
  const pairs = new Map<string, number[]>();
  links.forEach(({ from, to }, i) => {
    const key = [Math.min(from, to), Math.max(from, to)].join('/');
    const ids = pairs.get(key) ?? [];
    bounded(ids.length < 8);
    ids.push(i);
    pairs.set(key, ids);
  });
  return pairs;
}
export function separateRelations(
  page: Page,
  graph: { links: Pick<Link, 'from' | 'to' | 'label'>[] },
) {
  for (const ids of groupRelations(graph.links).values()) {
    if (ids.length < 2) continue;
    // Reserve room for the longest rendered role in this group. A short
    // unlabelled pair still uses compact offsets in either direction.
    const size = DEFAULT_APPEARANCE.fontSize;
    const lines = ids.map((i) =>
      wrapLabelLines(graph.links[i].label, 240, size).slice(0, 8),
    );
    const width = Math.max(
      98,
      ...lines.flat().map((s) => Array.from(s).length * size * 0.7 + 24),
    );
    const height = Math.max(
      52,
      ...lines.map((l) => l.length * size * 1.25 + 24),
    );
    ids.forEach((index, i) => {
      const { from, to } = graph.links[index];
      const a = shapeCenter(page.nodes[from].geometry),
        b = shapeCenter(page.nodes[to].geometry);
      const dx = b.x - a.x,
        dy = b.y - a.y,
        d = Math.hypot(dx, dy) || 1;
      const offset =
        (i - (ids.length - 1) / 2) *
        (Math.abs(dy) > Math.abs(dx) ? width : height) *
        (from < to ? 1 : -1);
      page.connections[index].waypoints = [0.46, 0.54].map((t) => ({
        x: a.x + dx * t - (dy / d) * offset,
        y: a.y + dy * t + (dx / d) * offset,
      }));
    });
  }
}
function frame(page: Page) {
  const bounds = page.connections.some((edge) => edge.waypoints.length)
    ? buildScene(page).bounds
    : unionBounds(page.nodes.map((n) => n.geometry));
  const camera = fitBounds(bounds, {
    width: 930,
    height: 620,
  });
  page.viewport = { ...camera, zoom: Math.min(1, camera.zoom) };
}

/** Always build a new validated project; the source text never becomes executable data. */
export function importDiagramText(
  text: string,
  format: DiagramInput,
  title: string,
  makeId: () => string,
  now: string,
): Project {
  const graph = parseDiagramText(text, format);
  const project = createProject(title, makeId, now);
  const page = project.documents[0].pages[0],
    layerId = page.layers[0].id;
  page.nodes = graph.topics.map((n, i) => makeNode(n, makeId(), layerId, i));
  page.connections = graph.links.map(({ from, to, symbol, label, ends }) => {
    const [start, end, dashed] = relationships.get(symbol)!;
    const sourceMarker = ends?.sourceMarker ?? start,
      targetMarker = ends?.targetMarker ?? end;
    const arrow = (marker: EndpointMarker) =>
      ['arrow', 'triangle', 'open-arrow'].includes(marker);
    const options: ConnectionOptions = {
      sourceAnchor: 'auto',
      targetAnchor: 'auto',
      label,
      routing: format === 'md' ? 'curved' : 'straight',
      arrow: arrow(targetMarker),
      startArrow: arrow(sourceMarker),
      sourceMarker,
      targetMarker,
      lineStyle: ends?.lineStyle ?? (dashed ? 'dashed' : 'solid'),
    };
    return {
      id: makeId(),
      sourceId: page.nodes[from].id,
      targetId: page.nodes[to].id,
      layerId,
      relationType: 'connection',
      waypoints: [],
      extensions: {
        [CONNECTION_KEY]: {
          version: 1,
          ...options,
          style: { stroke: '#475569' },
        },
      },
    };
  });
  const required = new Set(project.manifest.requiredFeatures);
  if (page.nodes.some((n) => n.kind === 'table')) {
    required.add(TEXT_REGIONS_FEATURE);
    required.add(TABLE_CALCULATION_FEATURE);
  }
  if (page.connections.some((c) => readConnection(c).startArrow))
    required.add(FLOATING_CONNECTIONS_FEATURE);
  if (graph.topics.some((n) => n.entityRows))
    required.add(ADVANCED_TEXT_REGIONS_FEATURE);
  if (graph.links.length) required.add(CONNECTION_DECORATIONS_FEATURE);
  if (
    page.connections.some((c) =>
      hasTriangleMarker(c.extensions[CONNECTION_KEY]),
    )
  )
    required.add(TRIANGLE_MARKERS_FEATURE);
  project.manifest.requiredFeatures = [...required];
  if (!graph.topics[0].placement) {
    // Use source order as the initial sibling order, independent of random UUIDs.
    page.nodes.forEach(({ geometry }, i) => {
      geometry[graph.horizontal ? 'y' : 'x'] = i * 32768;
    });
    arrange(page, graph);
    separateRelations(page, graph);
  }
  if (format === 'dot') {
    const byId = new Map(page.nodes.map((n) => [n.id, n]));
    for (const edge of page.connections) {
      const ext = jsonObject(edge.extensions[CONNECTION_KEY]);
      for (const side of ['source', 'target'] as const) {
        const actor = byId.get(
          edge[side === 'source' ? 'sourceId' : 'targetId']!,
        )!;
        if (actor.kind !== 'uml-actor') continue;
        const other = byId.get(
          edge[side === 'source' ? 'targetId' : 'sourceId']!,
        )!;
        const point = shapeCenter(actor.geometry),
          end = shapeCenter(other.geometry);
        ext[side + 'Anchor'] =
          Math.abs(end.x - point.x) >= Math.abs(end.y - point.y)
            ? { x: end.x >= point.x ? 1 : 0, y: 0.38 }
            : end.y < point.y
              ? 'north'
              : { x: 0.94, y: 1 };
        required.add(CONNECTION_PORTS_FEATURE);
      }
    }
    project.manifest.requiredFeatures = [...required];
  }
  frame(page);
  validateProject(project);
  return project;
}

function classText(nodes: Node[], links: Link[]) {
  const names = new Set<string>();
  const rows = ['classDiagram'];
  for (const node of nodes) {
    const value = readTextRegions(node);
    if (
      value?.type !== 'table' ||
      value.formulas ||
      value.merges?.length ||
      value.cells.length !== 3 ||
      value.cells[0].length !== 1
    )
      unsupported();
    const [title, fields, methods] = value.cells.map((r) => r[0]);
    if (!className(title) || names.has(title)) unsupported();
    names.add(title);
    const entries = [fields, methods].flatMap((text, i) => {
      const list = text ? text.split('\n') : [];
      if (
        list.length > 16 ||
        list.some((s) => !member(s) || s.includes('(') !== Boolean(i))
      )
        unsupported();
      return list;
    });
    rows.push(
      '  class ' + title + (entries.length ? ' {' : ''),
      ...entries.map((s) => '    ' + s),
    );
    if (entries.length) rows.push('  }');
  }
  const ids = [...names];
  for (const { from, to, symbol, label } of links) {
    if (!relationLabel(label) || from === to) unsupported();
    rows.push(
      '  ' +
        ids[from] +
        ' ' +
        symbol +
        ' ' +
        ids[to] +
        (label ? ' : ' + label : ''),
    );
  }
  return rows.join('\n') + '\n';
}
function outlineText(labels: string[], links: Link[]) {
  const children = labels.map(() => [] as number[]),
    parents = new Set<number>();
  for (const { from, to, symbol, label } of links) {
    if (!['--', '-->'].includes(symbol) || parents.has(to) || label)
      unsupported();
    parents.add(to);
    children[from].push(to);
  }
  const rows: string[] = [];
  function append(n: number, depth: number) {
    if (depth > 6 || !heading(labels[n])) unsupported();
    rows.push('#'.repeat(depth) + ' ' + labels[n]);
    for (const other of children[n]) append(other, depth + 1);
  }
  labels.forEach((_, n) => {
    if (!parents.has(n)) append(n, 1);
  });
  if (rows.length !== labels.length) unsupported();
  return rows.join('\n') + '\n';
}
function dotQuote(s: string) {
  if (/\p{Cc}/u.test(s.replace(/[\r\n]/g, ''))) unsupported();
  return (
    '"' +
    s
      .replaceAll('\\', '\\\\')
      .replaceAll('"', '\\"')
      .replace(/\r\n?|\n/g, '\\n') +
    '"'
  );
}
function dotText(
  labels: string[],
  edges: ReturnType<typeof visibleGraph>['edges'],
  names = labels.map((_, i) => 'n' + i),
  kinds: string[] = [],
  horizontal = false,
) {
  bounded(labels.every((s) => s.length <= 4096));
  if (edges.some((e) => e.from === e.to)) unsupported();
  return [
    'digraph Koxora {',
    '  node [shape=box];',
    ...(horizontal ? ['  rankdir=LR;'] : []),
    ...labels.map(
      (s, i) =>
        '  ' +
        names[i] +
        ' [label=' +
        dotQuote(s) +
        dotRole(kinds[i], s) +
        '];',
    ),
    ...edges.map(
      ({ from, to, label, source, target, style }) =>
        '  ' +
        names[from] +
        ' -> ' +
        names[to] +
        ' [label=' +
        dotQuote(label) +
        ', dir=both, arrowtail=' +
        dotMarkers[source] +
        ', arrowhead=' +
        dotMarkers[target] +
        ', style=' +
        style +
        '];',
    ),
    '}',
    '',
  ].join('\n');
}
function visibleGraph(page: Page) {
  const layers = layerStates(page.layers);
  const nodes = page.nodes.filter((n) => layers.get(n.layerId)?.visible);
  bounded(nodes.length <= nodeLimit);
  if (!nodes.length) unsupported();
  const ids = new Map(nodes.map((n, i) => [n.id, i]));
  const edges = page.connections.flatMap((edge) => {
    if (!layers.get(edge.layerId)?.visible) return [];
    if (!edge.sourceId || !edge.targetId) unsupported();
    const from = ids.get(edge.sourceId),
      to = ids.get(edge.targetId);
    if (from === undefined || to === undefined) return [];
    const ext = jsonObject(edge.extensions[CONNECTION_KEY]);
    if (
      ext.version !== 1 ||
      (typeof ext.label === 'string' && ext.label.length > 4096)
    )
      unsupported();
    const c = readConnection(edge);
    return [
      {
        from,
        to,
        label: c.label,
        style: c.lineStyle ?? 'solid',
        source: c.sourceMarker ?? (c.startArrow ? 'arrow' : 'none'),
        target: c.targetMarker ?? (c.arrow ? 'arrow' : 'none'),
      },
    ];
  });
  bounded(edges.length <= edgeLimit);
  return { nodes, edges };
}
// Page-local source IDs are distinct from native project IDs. This projection
// is used only for the inspector. Public structural export still re-keys IDs.
export function editableGraphText(
  page: Page,
  format: DiagramInput,
  names: string[],
  horizontal: boolean,
) {
  if (format === 'md') return exportDiagramText(page, format);
  const { nodes, edges } = visibleGraph(page);
  if (
    nodes.length !== page.nodes.length ||
    edges.length !== page.connections.length
  )
    unsupported();
  const labels = nodes.map((n) => String(n.content.text ?? ''));
  if (format === 'dot')
    return dotText(
      labels,
      edges,
      names,
      nodes.map((n) => n.kind),
      horizontal,
    );
  const lines = [horizontal ? 'flowchart LR' : 'flowchart TD'];
  nodes.forEach((node, i) => {
    const pair =
      node.kind === 'diamond'
        ? '{}'
        : node.kind === 'rounded-rectangle'
          ? '()'
          : '[]';
    lines.push('  ' + names[i] + pair[0] + labels[i] + pair[1]);
  });
  for (const edge of edges) {
    const symbol = relation(edge.source, edge.target, edge.style);
    if (!['--', '-->', '..>'].includes(symbol)) unsupported();
    const arrow = symbol === '--' ? '---' : symbol === '..>' ? '-.->' : '-->';
    const label = edge.label ? '|' + edge.label + '|' : '';
    lines.push(
      '  ' + names[edge.from] + ' ' + arrow + label + ' ' + names[edge.to],
    );
  }
  return lines.join('\n') + '\n';
}

/** Export only explicitly requested, visible graph structure. Re-key the graph
 * locally; never serialize project IDs, links, datasets, assets or extensions. */
export function exportDiagramText(page: Page, format: DiagramOutput): string {
  const { nodes, edges } = visibleGraph(page);
  const labels = nodes.map((n) => {
    const regions = readTextRegions(n);
    if (regions?.type === 'table') {
      if (regions.formulas) unsupported();
      return regions.cells.map((row) => row.join(' ')).join('\n');
    }
    const text = typeof n.content.text === 'string' ? n.content.text : '';
    return regions?.type === 'container'
      ? [regions.title, text].filter(Boolean).join('\n')
      : text;
  });
  bounded(
    [...labels, ...edges.map((e) => e.label)].reduce(
      (sum, text) => sum + text.length,
      0,
    ) <= diagramTextLimit,
  );
  // Keep the text output within the same pair limit as native layout on reimport.
  if (format === 'mmd' || format === 'dot') groupRelations(edges);
  let out: string;
  if (format === 'dot')
    out = dotText(
      labels,
      edges,
      undefined,
      nodes.map((n) => n.kind),
      nodes.some((n) => n.kind.startsWith('uml-')) &&
        edges.reduce((total, e) => {
          const a = shapeCenter(nodes[e.from].geometry),
            b = shapeCenter(nodes[e.to].geometry);
          return total + Math.abs(b.x - a.x) - Math.abs(b.y - a.y);
        }, 0) > 0,
    );
  else if (format === 'mmd' && nodes.some((n) => n.kind === 'uml-activation'))
    out = sequenceText(nodes, labels, edges);
  else if (format === 'json')
    out =
      JSON.stringify(
        {
          version: 1,
          nodes: nodes.map((n, id) => ({
            id,
            kind: n.kind,
            label: labels[id],
          })),
          edges,
        },
        null,
        2,
      ) + '\n';
  else {
    const links = edges.map((e) => ({
      ...e,
      symbol: relation(e.source, e.target, e.style),
    }));
    const first = readTextRegions(nodes[0]);
    out =
      format === 'md'
        ? outlineText(labels, links)
        : first?.type === 'table' && first.cells[0].length === 2
          ? entityText(nodes, links)
          : classText(nodes, links);
  }
  bounded(new TextEncoder().encode(out).length <= diagramTextLimit);
  return out;
}
