import { canonical, type Page, type Project } from '@koxora/project';
import type { AssistantScope } from './assistant';
import { readConnection } from './connections';
import { buildScene } from './scene';

export function projectStyles(project: Project) {
  return [
    ...project.themes.flatMap((t) => t.styles),
    ...project.documents.flatMap((d) => d.styles),
  ];
}

// Ignore the fresh IDs of a validated copy, but require the same ordered
// geometry, content, layers and wiring. Repeated floor names are not keys.
function structure(page: Page) {
  const layers = page.layers.map((l) => l.id);
  const nodes = page.nodes.map((n) => n.id);
  return canonical({
    layers: page.layers.map((l) => [
      l.title,
      layers.indexOf(l.parentId ?? ''),
      l.visible,
      l.locked,
    ]),
    nodes: page.nodes.map((n) => [
      layers.indexOf(n.layerId),
      n.kind,
      n.geometry,
      n.content,
    ]),
    edges: page.connections.map((e) => [
      layers.indexOf(e.layerId),
      nodes.indexOf(e.sourceId ?? ''),
      nodes.indexOf(e.targetId ?? ''),
      readConnection(e),
      e.waypoints,
    ]),
  });
}

// A provider may echo the whole active network instead of returning color
// actions. Offer only the paint changes, never an automatic replacement.
export function reviewProjectColors(
  scope: AssistantScope,
  copy: Project,
  action: Record<string, unknown>,
) {
  const page = scope.activePage;
  const target = page && scope.targets.get(page);
  if (
    !target ||
    target.project.manifest.title !== copy.manifest.title ||
    copy.documents.length !== 1 ||
    copy.documents[0].pages.length !== 1
  )
    return null;
  const doc = copy.documents[0];
  const proposed = doc.pages[0];
  const original = target.page;
  if (
    target.project.documents.find((d) => d.id === target.documentId)?.title !==
      doc.title ||
    original.title !== proposed.title ||
    original.nodes.length !== proposed.nodes.length ||
    original.connections.length !== proposed.connections.length ||
    target.nodes.size !== original.nodes.length ||
    target.connections.size !== original.connections.length
  )
    return null;

  // The importer can omit a local override when it equals the default.
  // Read only explicitly requested paint from the already validated rows.
  const raw = (
    action.documents as {
      pages: {
        format: string;
        shapes: {
          x: number;
          y: number;
          style?: { fill?: string; stroke?: string };
        }[];
        connections: { style?: { stroke?: string } }[];
      }[];
    }[]
  )[0].pages[0];
  if (raw.format !== 'json') return null;
  const previous = structure(original);
  // A page made before automatic layout may still have the model's original
  // coordinates. Match one whole layout, never a mixture of the two.
  if (
    previous !== structure(proposed) &&
    previous !==
      structure({
        ...proposed,
        nodes: proposed.nodes.map((n, i) => ({
          ...n,
          geometry: { ...n.geometry, x: raw.shapes[i].x, y: raw.shapes[i].y },
        })),
      })
  )
    return null;
  const aliases = new Map(
    [...target.nodes, ...target.connections].map(([key, id]) => [id, key]),
  );
  const scene = buildScene(original, projectStyles(target.project));
  const visible = new Map(
    [...scene.nodes, ...scene.connections].map((item) => [item.id, item]),
  );
  const actions = [];
  let paintRequested = false;
  for (const [i, node] of raw.shapes.entries()) {
    const current = visible.get(original.nodes[i].id);
    if (!current?.editable) return null;
    const { fill, stroke } = node.style ?? {};
    if (!fill && !stroke) continue;
    paintRequested = true;
    if (
      (fill && current.style.fill !== fill) ||
      (stroke && current.style.stroke !== stroke)
    )
      actions.push({
        op: 'color',
        page,
        id: aliases.get(current.id),
        fill: fill ?? current.style.fill,
        ...(stroke && { stroke }),
      });
  }
  for (const [i, edge] of raw.connections.entries()) {
    const current = visible.get(original.connections[i].id);
    if (!current?.editable) return null;
    const stroke = edge.style?.stroke;
    if (!stroke) continue;
    paintRequested = true;
    if (current.style.stroke !== stroke)
      actions.push({ op: 'color', page, id: aliases.get(current.id), stroke });
  }
  return paintRequested ? actions : null;
}
