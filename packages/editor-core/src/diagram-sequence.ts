import type { Node } from '@koxora/project';
import {
  bounded,
  invalid,
  unsupported,
  type Graph,
  type Topic,
  type Link,
} from './diagram-model';

const names = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
const reserved =
  /^(?:end|actor|participant|activate|deactivate|alt|opt|par|break|critical|box|loop|rect|note|links?|autonumber|else|and|create|destroy|accTitle|accDescr|title|sequenceDiagram|constructor|prototype)$/i;
function plain(label: string, limit: number) {
  return (
    label === label.trim() &&
    label.length > 0 &&
    label.length <= limit &&
    !/[\p{Cc}\p{Cs}\p{Bidi_Control}<>;#{}\u2028\u2029]/u.test(label) &&
    !/%%|https?:|javascript:|data:|\bend\b/i.test(label)
  );
}

// Use ordinary actors, participants and activation boxes. Sender and
// receiver are separate nodes, so every message can be edited and routed.
export function readSequence(lines: string[]): Graph {
  const topics: Topic[] = [],
    links: Link[] = [];
  const people = new Map<string, number>(),
    last: number[] = [];
  let header = false;
  const messages: RegExpExecArray[] = [];
  function person(id: string, line: number, kind?: string, label = id) {
    const found = people.get(id);
    if (found !== undefined && !kind) return found;
    if (
      found !== undefined ||
      !names.test(id) ||
      reserved.test(id) ||
      !plain(label, 22) ||
      (kind && messages.length)
    )
      invalid(line);
    bounded(people.size < 8);
    const index = people.size,
      actor = kind === 'actor';
    const width = actor ? 124 : 232;
    if (actor && !plain(label, 12)) invalid(line);
    people.set(id, index);
    last.push(index);
    topics.push({
      sourceId: id,
      kind: actor ? 'uml-actor' : 'rectangle',
      title: label,
      fields: [],
      methods: [],
      placement: {
        x: index * 340 - width / 2,
        y: actor ? 0 : 26,
        width,
        height: actor ? 112 : 64,
        fill: actor ? '#ccfbf1' : '#dbeafe',
      },
    });
    return index;
  }
  for (const [i, input] of lines.entries()) {
    const s = input.trim(),
      line = i + 1;
    if (!s || /^%%(?:\s|$)/.test(s)) continue;
    if (!header) {
      if (s !== 'sequenceDiagram') invalid(line);
      header = true;
      continue;
    }
    const who = /^(participant|actor)\s+(\w+)(?:\s+as\s+(.+))?$/.exec(s);
    if (who) {
      person(who[2], line, who[1], who[3]);
      continue;
    }
    const msg = /^(\w+)\s*(--?>>|--?\))\s*(\w+)\s*:\s*(.+)$/.exec(s);
    if (!msg || msg[1] === msg[3] || !plain(msg[4], 48)) invalid(line);
    // Resolve implicit participants before placing any messages.
    for (const id of [msg[1], msg[3]]) if (!people.has(id)) person(id, line);
    bounded(messages.push(msg) <= 60);
  }
  if (!header || !messages.length || people.size < 2) invalid(lines.length);
  for (const [index, message] of messages.entries()) {
    const [, sender, arrow, receiver, label] = message;
    const points = [sender, receiver].map((id) => {
      const column = people.get(id)!;
      const at = topics.length;
      topics.push({
        kind: 'uml-activation',
        sourceId: id + '@' + index,
        title: '',
        fields: [],
        methods: [],
        placement: {
          x: column * 340 - 10,
          y: 194 + index * 136,
          width: 20,
          height: 46,
          fill: '#e0e7ff',
        },
      });
      links.push({ from: last[column], to: at, symbol: '..', label: '' });
      last[column] = at;
      return at;
    });
    links.push({
      from: points[0],
      to: points[1],
      symbol: '-->',
      label,
      ends: {
        sourceMarker: 'none',
        targetMarker: arrow.endsWith(')') ? 'open-arrow' : 'arrow',
        lineStyle: arrow.startsWith('--') ? 'dashed' : 'solid',
      },
    });
  }
  return { topics, links, horizontal: true };
}

interface Edge {
  from: number;
  to: number;
  source: string;
  target: string;
  style: string;
  label: string;
}
export function sequenceText(nodes: Node[], labels: string[], edges: Edge[]) {
  const columns = nodes.findIndex((node) => node.kind === 'uml-activation');
  if (
    columns < 2 ||
    columns > 8 ||
    edges.length % 3 ||
    edges.length > 180 ||
    nodes.length !== columns + (2 * edges.length) / 3
  )
    unsupported();
  const last = Array.from({ length: columns }, (_, i) => i);
  const output = ['sequenceDiagram'];
  const centre = (n: Node) => n.geometry.x + n.geometry.width / 2;
  const headings = nodes.slice(0, columns);
  for (const [i, node] of headings.entries()) {
    const actor = node.kind === 'uml-actor';
    if (
      (!actor && node.kind !== 'rectangle') ||
      !plain(labels[i], actor ? 12 : 22) ||
      node.geometry.rotation ||
      (i > 0 && centre(node) <= centre(headings[i - 1]))
    )
      unsupported();
    output.push(
      '  ' + (actor ? 'actor' : 'participant') + ' P' + i + ' as ' + labels[i],
    );
  }
  let bottom = Math.max(
    ...headings.map((n) => n.geometry.y + n.geometry.height),
  );
  for (let step = 0; step < edges.length / 3; step++) {
    const k = step * 3,
      start = columns + 2 * step,
      edge = edges[k + 2];
    const pair = [0, 1].map((offset) => {
      const node = nodes[start + offset],
        life = edges[k + offset];
      const column = last.indexOf(life.from);
      if (
        node.kind !== 'uml-activation' ||
        labels[start + offset] ||
        column < 0 ||
        life.to !== start + offset ||
        life.source !== 'none' ||
        life.target !== 'none' ||
        life.style !== 'dashed' ||
        life.label ||
        node.geometry.y <= bottom ||
        node.geometry.rotation ||
        Math.abs(centre(node) - centre(headings[column])) > 0.01
      )
        unsupported();
      last[column] = life.to;
      return column;
    });
    const a = nodes[start].geometry,
      b = nodes[start + 1].geometry;
    if (
      a.y !== b.y ||
      a.height !== b.height ||
      pair[0] === pair[1] ||
      edge.from !== start ||
      edge.to !== start + 1 ||
      edge.source !== 'none' ||
      !['arrow', 'open-arrow'].includes(edge.target) ||
      !['solid', 'dashed'].includes(edge.style) ||
      !plain(edge.label, 48)
    )
      unsupported();
    bottom = a.y + a.height;
    output.push(
      '  P' +
        pair[0] +
        (edge.style === 'dashed' ? '--' : '-') +
        (edge.target === 'arrow' ? '>>' : ')') +
        'P' +
        pair[1] +
        ': ' +
        edge.label,
    );
  }
  return output.join('\n') + '\n';
}
