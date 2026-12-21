import {
  canonical,
  synchronizeIndexes,
  validateProject,
  type Page,
  type Project,
} from '@koxora/project';
import {
  diagramTextLimit,
  importDiagramText,
  parseDiagramText,
  type DiagramInput,
} from './diagram-text';
import { activePageId, selectPage } from './project-view';
import { layerStates, jsonObject } from './shapes';
import { pageLinks } from './links';
import { STACK_KEY } from './stacking';
import { WorkbookError } from './workbook';

export const DIAGRAM_SOURCE_KEY = 'org.koxora.diagram-source';
export interface DiagramSource {
  text: string;
  format: DiagramInput;
}
export interface DiagramChange {
  source: DiagramSource;
  remember: boolean;
  pageId: string;
  destination: 'current' | 'new';
  title: string;
}

export function diagramSource(page: Page): DiagramSource | null {
  const value = jsonObject(page.extensions[DIAGRAM_SOURCE_KEY]);
  if (!value || value.version !== 1 || Object.keys(value).length !== 3)
    return null;
  const { text, format } = value;
  return typeof text === 'string' &&
    text.length <= diagramTextLimit &&
    new TextEncoder().encode(text).length <= diagramTextLimit &&
    (format === 'mmd' || format === 'dot' || format === 'md')
    ? { text, format }
    : null;
}

// Keep the optional source on the page, never in the rendered diagram or structural exports.
export function compileDiagram(
  source: DiagramSource,
  remember: boolean,
  title: string,
  makeId: () => string,
  now: string,
): Project {
  const next = importDiagramText(
    source.text,
    source.format,
    title,
    makeId,
    now,
  );
  if (remember) {
    next.documents[0].pages[0].extensions[DIAGRAM_SOURCE_KEY] = {
      version: 1,
      format: source.format,
      text: source.text,
    };
    validateProject(next);
  }
  return next;
}

function contents(
  page: Page,
  layerId: string,
  nodes: string[],
  edges: string[],
) {
  const ids = new Map(page.nodes.map(({ id }, index) => [id, nodes[index]]));
  return {
    nodes: page.nodes.map((item, index) => ({
      ...item,
      id: nodes[index],
      layerId,
    })),
    connections: page.connections.map((item, index) => ({
      ...item,
      id: edges[index],
      layerId,
      sourceId: ids.get(item.sourceId!)!,
      targetId: ids.get(item.targetId!)!,
    })),
  };
}

// A source extension is an untrusted hint. Regenerate it, then compare every field,
// including geometry, formatting, layer membership and opaque element data.
export function canUpdateDiagram(project: Project, page: Page) {
  const layer = page.layers[0];
  if (
    page.layers.length !== 1 ||
    !layerStates(page.layers).get(layer.id)?.editable ||
    page.extensions[STACK_KEY] !== undefined ||
    page.relationships.length
  )
    return false;
  const source = diagramSource(page);
  if (!source)
    return (
      page.extensions[DIAGRAM_SOURCE_KEY] === undefined &&
      !page.nodes.length &&
      !page.connections.length
    );
  try {
    let count = 0;
    const original = importDiagramText(
      source.text,
      source.format,
      page.title,
      () => '00000000-0000-4000-8000-' + String(++count).padStart(12, '0'),
      project.manifest.updatedAt,
    ).documents[0].pages[0];
    const expected = contents(
      original,
      layer.id,
      page.nodes.map((n) => n.id),
      page.connections.map((e) => e.id),
    );
    if (
      canonical(expected.nodes) !== canonical(page.nodes) ||
      canonical(expected.connections) !== canonical(page.connections)
    )
      return false;
  } catch {
    return false;
  }
  const ids = new Set([...page.nodes, ...page.connections].map((n) => n.id));
  const pages = project.documents.flatMap((d) => d.pages);
  if (
    project.documents.some(
      (d) =>
        d.domainModels.some((m) => m.references.some((id) => ids.has(id))) ||
        d.actions.some(
          (a) =>
            ids.has(a.targetId) ||
            Object.values(a.parameters).some(
              (value) => typeof value === 'string' && ids.has(value),
            ),
        ) ||
        d.animations.some((a) => ids.has(a.targetId)) ||
        d.pages.some((p) =>
          p.relationships.some(
            (r) => ids.has(r.sourceId) || ids.has(r.targetId),
          ),
        ),
    )
  )
    return false;
  const links = pageLinks(project, {
    nodes: pages.flatMap((p) => p.nodes),
    connections: pages.flatMap((p) => p.connections),
  });
  return ![...links.values()].some(
    (link) =>
      link.state === 'ready' &&
      'elementId' in link.target &&
      link.target.elementId &&
      ids.has(link.target.elementId) &&
      link.target.pageId === page.id,
  );
}

// A node's explicit language identifier survives a label edit. For formats without
// identifiers, use source order within each group of indistinguishable elements.
function identities<T extends { id: string }>(
  old: T[],
  next: T[],
  key: (item: T) => string,
) {
  const available = new Map<string, string[]>();
  for (const item of old) {
    const value = key(item);
    const entries = available.get(value) ?? [];
    entries.push(item.id);
    available.set(value, entries);
  }
  return next.map((item) => available.get(key(item))?.shift() ?? item.id);
}
function nodeKeys(page: Page, source: DiagramSource | null) {
  const keys = new Map<string, string>();
  if (!source) return keys;
  const topics = parseDiagramText(source.text, source.format).topics;
  page.nodes.forEach((node, i) => {
    const topic = topics[i];
    keys.set(
      node.id,
      JSON.stringify([source.format, node.kind, topic.sourceId ?? topic.title]),
    );
  });
  return keys;
}

export function applyDiagramChange(
  project: Project,
  change: DiagramChange,
  makeId: () => string,
  now: string,
): Project {
  const doc = project.documents.find((d) =>
    d.pages.some((p) => p.id === change.pageId),
  );
  const page = doc?.pages.find((p) => p.id === change.pageId);
  if (!page || !doc || activePageId(project) !== page.id)
    throw new WorkbookError('invalid');
  const generated = compileDiagram(
    change.source,
    change.remember,
    change.title,
    makeId,
    now,
  );
  const added = generated.documents[0].pages[0];
  let target = added;
  if (change.destination === 'current') {
    if (!canUpdateDiagram(project, page)) throw new WorkbookError('references');
    const extensions = { ...page.extensions };
    delete extensions[DIAGRAM_SOURCE_KEY];
    const oldKeys = nodeKeys(page, diagramSource(page)),
      newKeys = nodeKeys(added, change.source);
    const elements = contents(
      added,
      page.layers[0].id,
      identities(
        page.nodes,
        added.nodes,
        (node) => oldKeys.get(node.id) ?? newKeys.get(node.id)!,
      ),
      added.connections.map((e) => e.id),
    );
    const edges = identities(page.connections, elements.connections, (edge) =>
      canonical([edge.sourceId, edge.targetId, edge.extensions]),
    );
    target = {
      ...page,
      ...elements,
      connections: elements.connections.map((e, i) => ({ ...e, id: edges[i] })),
      extensions: { ...extensions, ...added.extensions },
    };
  }
  const pages =
    target === added
      ? [...doc.pages, added]
      : doc.pages.map((p) => (p === page ? target : p));
  const next = selectPage(
    synchronizeIndexes({
      ...project,
      manifest: {
        ...project.manifest,
        updatedAt: new Date(
          Math.max(Date.parse(now), Date.parse(project.manifest.updatedAt)),
        ).toISOString(),
        requiredFeatures: [
          ...new Set([
            ...project.manifest.requiredFeatures,
            ...generated.manifest.requiredFeatures,
          ]),
        ],
      },
      documents: project.documents.map((d) =>
        d === doc ? { ...doc, pages } : d,
      ),
    }),
    doc.id,
    target.id,
  );
  if (activePageId(next) !== target.id) throw new WorkbookError('invalid');
  validateProject(next);
  return next;
}
