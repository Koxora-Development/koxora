import { compileDiagram, type DiagramSource } from './diagram-source';
import { bounded, invalid, nodeLimit } from './diagram-model';
import { parseDiagramText } from './diagram-text';
import { ELEMENT_KEY, jsonObject, type Appearance } from './shapes';

type Paint = Partial<Pick<Appearance, 'fill' | 'stroke' | 'strokeWidth'>>;

// Model-generated Mermaid often includes a small number of node styles.
// Translate individual values to native data. Never forward a CSS string.
function nodePaint(declarations: string, line: number): Paint {
  const paint: Paint = {};
  for (const raw of declarations.split(',')) {
    const part = raw.trim();
    const color =
      /^(fill|stroke)\s*:\s*#([\da-fA-F]{3}(?:[\da-fA-F]{3})?)$/.exec(part);
    if (color) {
      const key = color[1] === 'fill' ? 'fill' : 'stroke';
      if (paint[key] !== undefined) invalid(line);
      const hex = color[2];
      paint[key] = '#' + (hex.length === 3 ? hex.replace(/./g, '$&$&') : hex);
    } else {
      const width = /^stroke-width\s*:\s*(\d{1,2})px$/.exec(part);
      if (!width || Number(width[1]) > 32 || paint.strokeWidth !== undefined)
        invalid(line);
      paint.strokeWidth = Number(width[1]);
    }
  }
  return paint;
}

export function compileAssistantPage(
  source: DiagramSource,
  title: string,
  makeId: () => string,
  now: string,
) {
  if (source.format !== 'mmd' || !/^[ \t]*style[ \t]+\w/m.test(source.text))
    return compileDiagram(source, true, title, makeId, now);
  const lines = source.text.split(/\r\n?|\n/);
  bounded(lines.length <= 10000 && lines.every((line) => line.length <= 512));
  const header = lines
    .map((s) => s.trim())
    .find((s) => s && !/^%%(?:\s|$)/.test(s));
  if (!header || !/^(?:graph|flowchart) /.test(header))
    return compileDiagram(source, true, title, makeId, now);
  const styles = new Map<string, Paint>();
  const graph = lines
    .filter((line, i) => {
      const match = /^style[ \t]+([A-Za-z_]\w{0,62})[ \t]+(.+)$/.exec(
        line.trim(),
      );
      if (!match) return true;
      if (styles.has(match[1])) invalid(i + 1);
      bounded(styles.size < nodeLimit);
      styles.set(match[1], nodePaint(match[2], i + 1));
      return false;
    })
    .join('\n');
  // Keep the remembered source editable by the normal graph parser. Its
  // topic order defines node order, even for repeated or duplicate labels.
  const { topics } = parseDiagramText(graph, 'mmd');
  const project = compileDiagram(
    { format: 'mmd', text: graph },
    true,
    title,
    makeId,
    now,
  );
  const page = project.documents[0].pages[0];
  for (const [index, { sourceId }] of topics.entries()) {
    if (!sourceId) continue;
    const paint = styles.get(sourceId);
    if (!paint) continue;
    const element = jsonObject(page.nodes[index].extensions[ELEMENT_KEY]);
    element.style = { ...jsonObject(element.style), ...paint };
    styles.delete(sourceId);
  }
  if (styles.size) invalid(0);
  return project;
}
