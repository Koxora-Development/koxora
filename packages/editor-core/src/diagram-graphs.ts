import {
  bounded,
  invalid,
  unsupported,
  dotMarkers,
  nodeLimit,
  edgeLimit,
  type Graph,
  type Topic,
  type Link,
} from './diagram-model';
import type { ShapeKind } from './shapes';
import { isLineStyle, type EndpointMarker } from '@koxora/project';

function graphReader() {
  const topics: Topic[] = [],
    links: Link[] = [];
  const ids = new Map<string, number>(),
    explicit = new Set<string>();
  function node(
    id: string,
    line: number,
    title?: string,
    kind: ShapeKind = 'rectangle',
  ) {
    if (!ids.has(id)) {
      bounded(topics.length < nodeLimit);
      ids.set(id, topics.length);
      topics.push({ sourceId: id, title: id, fields: [], methods: [], kind });
    }
    const index = ids.get(id)!;
    if (title !== undefined) {
      if (title.length > 4096 || /[\p{Cc}]/u.test(title.replaceAll('\n', '')))
        invalid(line);
      const n = topics[index];
      if (explicit.has(id) && (n.title !== title || n.kind !== kind))
        invalid(line);
      n.title = title;
      n.kind = kind;
      explicit.add(id);
    }
    return index;
  }
  function link(
    from: number,
    to: number,
    symbol: string,
    label: string,
    line: number,
    ends?: Link['ends'],
  ) {
    if (
      from === to ||
      label.length > 4096 ||
      /\p{Cc}/u.test(label.replaceAll('\n', ''))
    )
      invalid(line);
    bounded(links.length < edgeLimit);
    links.push({ from, to, symbol, label, ...(ends ? { ends } : {}) });
  }
  return { topics, links, node, link };
}

export function readFlow(lines: string[]): Graph {
  const { topics, links, node, link } = graphReader();
  let horizontal = false,
    state = false,
    header = false;
  function endpoint(token: string, line: number, from: boolean) {
    if (state && token === '[*]')
      return from
        ? node('@initial', line, '', 'uml-initial')
        : node('@final', line, '', 'uml-final');
    if (state) {
      if (!/^[\p{L}_][\p{L}\p{M}\p{N}_]{0,62}$/u.test(token)) invalid(line);
      return node(token, line, token, 'uml-state');
    }
    const m =
      /^([A-Za-z_]\w{0,62})(?:\[([^[\]<>]*)\]|\(([^()<>]*)\)|\{([^{}<>]*)\})?$/.exec(
        token,
      );
    if (!m) invalid(line);
    const title = m[2] ?? m[3] ?? m[4];
    return node(
      m[1],
      line,
      title,
      m[3] !== undefined
        ? 'rounded-rectangle'
        : m[4] !== undefined
          ? 'diamond'
          : 'rectangle',
    );
  }
  for (const [i, raw] of lines.entries()) {
    const s = raw.trim(),
      line = i + 1;
    if (!s || /^%%(?:\s|$)/.test(s)) continue;
    if (!header) {
      state = s === 'stateDiagram-v2';
      if (!state && !/^(?:graph|flowchart) (?:TD|TB|LR)$/.test(s))
        invalid(line);
      horizontal = s.endsWith('LR');
      header = true;
      continue;
    }
    if (state) {
      const edge =
        /^([\p{L}\p{M}\p{N}_]+|\[\*\])\s*-->\s*([\p{L}\p{M}\p{N}_]+|\[\*\])(?:\s*:\s*([^<>]+))?$/u.exec(
          s,
        );
      if (!edge || (edge[1] === '[*]' && edge[2] === '[*]')) invalid(line);
      link(
        endpoint(edge[1], line, true),
        endpoint(edge[2], line, false),
        '-->',
        edge[3] ?? '',
        line,
      );
    } else {
      const edge = /^(.+?)\s*(-->|---|-\.->)(?:\|([^|<>]+)\|)?\s*(.+)$/.exec(s);
      if (edge)
        link(
          endpoint(edge[1], line, true),
          endpoint(edge[4], line, false),
          edge[2] === '---' ? '--' : edge[2] === '-.->' ? '..>' : '-->',
          edge[3] ?? '',
          line,
        );
      else endpoint(s, line, true);
    }
  }
  if (!topics.length) invalid(lines.length);
  return { topics, links, horizontal };
}

// One bounded scanner separates DOT statements outside quoted labels.
// Only generated graph attributes and plain quoted labels pass the grammar.
function statements(lines: string[]) {
  const result: { line: number; s: string }[] = [];
  for (const [i, raw] of lines.entries()) {
    let quoted = false,
      start = 0;
    const push = (end: number) => {
      const s = raw.slice(start, end).trim();
      if (s) result.push({ line: i + 1, s });
    };
    for (let n = 0; n < raw.length; n++) {
      const c = raw[n];
      if (quoted && c === '\\') {
        n++;
        continue;
      }
      if (c === '"') quoted = !quoted;
      if (quoted) continue;
      if (c === '/' && raw[n + 1] === '/') {
        push(n);
        start = raw.length;
        break;
      }
      if (c === ';' || c === '{' || c === '}') {
        push(n);
        if (c !== ';') result.push({ line: i + 1, s: c });
        start = n + 1;
      }
    }
    if (quoted) invalid(i + 1);
    push(raw.length);
  }
  return result;
}
function attributes(raw: string | undefined, line: number) {
  const values = new Map<string, string>();
  if (!raw) return values;
  let tail = raw.slice(1, -1).trim();
  while (tail) {
    const part =
      /^([a-z]+)\s*=\s*(?:"((?:[^"\\]|\\["\\n])*)"|([a-z]+))\s*(,|$)/.exec(
        tail,
      );
    if (!part || values.has(part[1])) invalid(line);
    const value =
      part[2]?.replace(/\\(["\\n])/g, (_, s: string) =>
        s === 'n' ? '\n' : s,
      ) ?? part[3];
    values.set(part[1], value);
    tail = tail.slice(part[0].length).trimStart();
  }
  return values;
}
function dotMarker(
  value: string | undefined,
  line: number,
  defaultMarker: EndpointMarker,
) {
  if (value === undefined) return defaultMarker;
  for (const [kind, name] of Object.entries(dotMarkers))
    if (value === name) return kind as EndpointMarker;
  return invalid(line);
}
// Graphviz accepts custom attributes. The fallback shape keeps the DOT
// file useful in other readers while the uml attribute preserves the role.
const roles = [
  ['actor', 'box', 'uml-actor'],
  ['usecase', 'ellipse', 'uml-use-case'],
  ['action', 'box', 'rounded-rectangle'],
  ['initial', 'circle', 'uml-initial'],
  ['final', 'doublecircle', 'uml-final'],
  ['component', 'component', 'uml-component'],
] as const;
function dotLabel(kind: string, title: string) {
  if (kind === 'uml-actor') return title.length <= 16 && !/[\r\n]/.test(title);
  if (kind === 'uml-initial' || kind === 'uml-final') return title === '';
  return true;
}
export function dotRole(kind: string, label: string) {
  if (!dotLabel(kind, label)) unsupported();

  const found = roles.find((role) => role[2] === kind);
  if (found) return ', shape=' + found[1] + ', uml=' + found[0];
  return kind === 'ellipse' || kind === 'diamond' ? ', shape=' + kind : '';
}
function dotKind(attrs: Map<string, string>, line: number): ShapeKind {
  const shape = attrs.get('shape') ?? 'box';
  const role = attrs.get('uml');
  if (role !== undefined) {
    const found = roles.find((r) => r[0] === role && r[1] === shape);
    if (!found) invalid(line);
    return found[2];
  }
  if (shape === 'component') return 'uml-component';
  if (shape === 'diamond' || shape === 'ellipse') return shape;
  if (shape !== 'box') invalid(line);
  return 'rectangle';
}
export function readDot(lines: string[]): Graph {
  const { topics, links, node, link } = graphReader();
  const tokens = statements(lines);
  if (
    !/^digraph(?:\s+[A-Za-z_]\w*)?$/.test(tokens[0]?.s ?? '') ||
    tokens[1]?.s !== '{'
  )
    invalid(tokens[0]?.line ?? 1);
  if (tokens.at(-1)?.s !== '}') invalid(lines.length);
  let horizontal = false;
  for (const { s, line } of tokens.slice(2, -1)) {
    if (s === 'node [shape=box]') continue;
    if (/^rankdir\s*=\s*(LR|TB)$/.test(s)) {
      horizontal = s.endsWith('LR');
      continue;
    }
    const statement =
      /^([A-Za-z_]\w{0,62})(?:\s*->\s*([A-Za-z_]\w{0,62}))?\s*(\[.*\])?$/.exec(
        s,
      );
    if (
      !statement ||
      /^(?:edge|node|graph|subgraph|digraph|strict)$/i.test(statement[1])
    )
      invalid(line);
    const [, a, b, raw] = statement;
    const attrs = attributes(raw, line);
    if (!b) {
      if (
        [...attrs.keys()].some(
          (k) => k !== 'label' && k !== 'shape' && k !== 'uml',
        )
      )
        invalid(line);
      const kind = dotKind(attrs, line);
      const title = attrs.get('label') ?? a;
      if (!dotLabel(kind, title)) invalid(line);
      node(a, line, title, kind);
    } else {
      if (
        [...attrs.keys()].some(
          (k) =>
            !['label', 'dir', 'arrowtail', 'arrowhead', 'style'].includes(k),
        )
      )
        invalid(line);
      const lineStyle = attrs.get('style') ?? 'solid';
      const dir = attrs.get('dir') ?? 'forward';
      if (
        !isLineStyle(lineStyle) ||
        !['both', 'forward', 'none', 'back'].includes(dir)
      )
        invalid(line);
      const sourceMarker = dotMarker(attrs.get('arrowtail'), line, 'arrow'),
        targetMarker = dotMarker(attrs.get('arrowhead'), line, 'arrow');
      link(
        node(a, line),
        node(b, line),
        '-->',
        attrs.get('label') ?? '',
        line,
        {
          lineStyle,
          sourceMarker:
            dir === 'back' || dir === 'both' ? sourceMarker : 'none',
          targetMarker:
            dir === 'forward' || dir === 'both' ? targetMarker : 'none',
        },
      );
    }
  }
  if (!topics.length) invalid(lines.length);
  return { topics, links, horizontal };
}
