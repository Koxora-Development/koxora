import {
  canonical,
  type Node,
  type Connection,
  type Page,
} from '@koxora/project';
import { readConnection } from './connections';
import { type Graph, unsupported } from './diagram-model';
import type { DiagramSource } from './diagram-source';
import {
  editableGraphText,
  parseDiagramText,
  type DiagramInput,
} from './diagram-text';
import { assertEditableElement } from './editing';
import { codeText, readCodeText } from './page-code-text';
import { CONNECTION_KEY, jsonObject, layerStates } from './shapes';
import { RICH_TEXT_KEY, richTextJson } from './rich-text';

// The source describes labels and topology. Native placement, extensions,
// styles, ports and links remain owned by the page throughout a graph edit.
function projectable(page: Page, format: DiagramInput) {
  const layers = layerStates(page.layers);
  for (const item of [...page.nodes, ...page.connections]) {
    if (!layers.get(item.layerId)?.editable || 'richText' in codeText(item))
      unsupported();
    assertEditableElement(item);
  }
  for (const node of page.nodes) {
    if (
      ![
        'rectangle',
        'rounded-rectangle',
        'diamond',
        'ellipse',
        'text',
        ...(format === 'dot'
          ? [
              'uml-component',
              'uml-initial',
              'uml-final',
              'uml-actor',
              'uml-use-case',
            ]
          : []),
      ].includes(node.kind) ||
      node.dataBindings.length ||
      node.assetIds.length
    )
      unsupported();
  }
}

function comments({ format, text }: DiagramSource) {
  const rows: string[] = [];
  for (const line of text.split(/\r\n?|\n/)) {
    if (format === 'md') {
      if (line.trimStart().startsWith('<!--')) rows.push(line);
    } else if (format === 'mmd') {
      if (/^\s*%%(?:\s|$)/.test(line)) rows.push(line);
    } else {
      // DOT also allows line comments after a quoted label containing "//".
      for (const token of line.matchAll(/"(?:[^"\\]|\\.)*"|\/\/.*/g)) {
        if (token[0].startsWith('//')) rows.push(token[0]);
      }
    }
  }
  return rows.length ? rows.join('\n') + '\n' : '';
}

function projectGraph(
  page: Page,
  format: DiagramInput,
  old?: { source: DiagramSource; page: Page; graph: Graph },
) {
  projectable(page, format);
  const known = new Map(
    old?.page.nodes.map((node, i) => [node.id, old.graph.topics[i]?.sourceId]),
  );
  const used = new Set(known.values());
  let n = 0;
  const names = page.nodes.map((node) => {
    const found = known.get(node.id);
    if (found) return found;
    while (used.has('n' + n)) n++;
    return 'n' + n++;
  });
  const text =
    (old ? comments(old.source) : '') +
    editableGraphText(page, format, names, old?.graph.horizontal ?? true);
  // Markdown serializes in tree order. Never silently reassign a label or
  // connector when the page order differs, or if text changed the grammar.
  const graph = parseDiagramText(text, format);
  if (
    graph.topics.length !== page.nodes.length ||
    graph.links.length !== page.connections.length
  )
    unsupported();
  graph.topics.forEach((topic, i) => {
    if (
      topic.title !== (page.nodes[i].content.text ?? '') ||
      (format !== 'md' && topic.sourceId !== names[i])
    )
      unsupported();
  });
  graph.links.forEach((link, i) => {
    const edge = page.connections[i];
    if (
      page.nodes[link.from].id !== edge.sourceId ||
      page.nodes[link.to].id !== edge.targetId ||
      link.label !== readConnection(edge).label
    )
      unsupported();
  });
  return { text, graph };
}

// Only use a stored source after a second, bounded parse agrees with the
// native graph. This also covers older files with stale source extensions.
export function graphProjection(
  page: Page,
  format: DiagramInput,
  source?: DiagramSource,
) {
  try {
    if (source && source.format !== format) return null;
    const graph = source && parseDiagramText(source.text, format);
    const projection = projectGraph(
      page,
      format,
      source && graph ? { page, source, graph } : undefined,
    );
    if (graph && canonical(projection.graph) !== canonical(graph)) return null;
    return { text: source?.text ?? projection.text, graph: projection.graph };
  } catch {
    return null;
  }
}

export function rewriteGraph(before: Page, after: Page, source: DiagramSource) {
  const original = graphProjection(before, source.format, source);
  if (!original) return null;
  try {
    const generated = projectGraph(after, source.format, {
      source,
      page: before,
      graph: original.graph,
    });
    return canonical(original.graph) === canonical(generated.graph)
      ? null
      : generated.text;
  } catch {
    // Keep the original document source available for an explicit new page.
    return null;
  }
}

function rename(item: Node | Connection, value: string) {
  const field = 'kind' in item ? 'text' : 'label';
  const { richText } = readCodeText(item, { [field]: value }, field, field);
  return richText
    ? { ...item.extensions, [RICH_TEXT_KEY]: richTextJson(richText) }
    : item.extensions;
}

// IDs and endpoint order must agree. Never interpret a transient, valid
// prefix typed into the field as permission to delete or retarget objects.
export function patchGraph(
  page: Page,
  added: Page,
  initial: Graph,
  source: DiagramSource,
) {
  const next = parseDiagramText(source.text, source.format);
  if (
    initial.horizontal !== next.horizontal ||
    initial.topics.length > next.topics.length ||
    initial.links.length > next.links.length
  )
    unsupported();
  const layers = layerStates(page.layers);
  const layerId = page.layers.find((l) => layers.get(l.id)?.editable)?.id;
  if (!layerId) unsupported();
  const oldNames = new Set(initial.topics.map((t) => t.sourceId ?? t.title));
  const nextNames = new Set(next.topics.map((t) => t.sourceId ?? t.title));
  const nodes = added.nodes.map((node, i) => {
    const old = page.nodes[i];
    if (!old) return { ...node, layerId };
    const topic = next.topics[i],
      previous = initial.topics[i];
    const oldName = previous.sourceId ?? previous.title;
    const newName = topic.sourceId ?? topic.title;
    // A bare identifier doubles as its label. Allow a fresh name, but never
    // attach an existing element's links to a different source identity.
    if (
      newName !== oldName &&
      (oldNames.has(newName) ||
        nextNames.has(oldName) ||
        (previous.sourceId !== undefined &&
          (previous.sourceId !== previous.title ||
            topic.sourceId !== topic.title)))
    )
      unsupported();
    if (
      previous.kind !== topic.kind ||
      previous.depth !== topic.depth ||
      topic.placement ||
      topic.entityRows
    )
      unsupported();
    if (topic.title === previous.title) return old;
    return {
      ...old,
      content: { ...old.content, text: topic.title },
      extensions: rename(old, topic.title),
    };
  });
  const connections = added.connections.map((edge, i) => {
    const old = page.connections[i],
      link = next.links[i];
    if (!old)
      return {
        ...edge,
        layerId,
        sourceId: nodes[link.from].id,
        targetId: nodes[link.to].id,
      };
    const previous = initial.links[i];
    if (previous.from !== link.from || previous.to !== link.to) unsupported();
    const decorated =
      canonical({ ...previous, label: link.label }) !== canonical(link);
    if (!decorated && link.label === previous.label) return old;
    const style = readConnection(edge);
    return {
      ...old,
      extensions: {
        ...rename(old, link.label),
        [CONNECTION_KEY]: {
          ...jsonObject(old.extensions[CONNECTION_KEY]),
          ...(decorated
            ? {
                arrow: style.arrow,
                startArrow: style.startArrow,
                sourceMarker: style.sourceMarker!,
                targetMarker: style.targetMarker!,
                lineStyle: style.lineStyle!,
              }
            : {}),
          label: link.label,
        },
      },
    };
  });
  const target = {
    ...page,
    nodes,
    connections,
    extensions: { ...page.extensions, ...added.extensions },
  };
  if (!graphProjection(target, source.format, source)) unsupported();
  return target;
}
