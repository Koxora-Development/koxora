import {
  MAX_TABLE_ROWS,
  type Node,
  type TableTextRegions,
} from '@koxora/project';
import { readTextRegions } from './text-regions';
import {
  bounded,
  edgeLimit,
  invalid,
  nodeLimit,
  unsupported,
  type Graph,
  type Link,
  type Topic,
} from './diagram-model';

// Keep the minimum as well as the maximum. A bare "n" in an editable
// schema is shorthand for zero or more, as in the Marketplace examples.
const cardinalities = [
  ['1', '||', '||'],
  ['0..1', '|o', 'o|'],
  ['1..n', '}|', '|{'],
  ['0..n', '}o', 'o{'],
] as const;
const identifier = (value: string) =>
  /^[A-Za-z][A-Za-z_0-9]{0,62}$/.test(value) &&
  !/^(?:erDiagram|direction|style|class|classDef|click|link|callback|end|constructor|prototype|href|PK|FK|UK)$/i.test(
    value,
  );
const typeName = (value: string) =>
  /^[A-Za-z][A-Za-z_0-9]{0,47}(?:\([0-9]{1,5}\)|\[\])?$/.test(value) &&
  identifier(value.split(/[[(]/)[0]);
const roleName = (value: string) =>
  value.length <= 64 &&
  value === value.trim() &&
  /^[\p{L}\p{M}\p{N} _.,/()-]*$/u.test(value);

function validKeys(keys: string[]) {
  return (
    new Set(keys).size === keys.length &&
    keys.every((k) => ['PK', 'FK', 'UK'].includes(k))
  );
}

export function readEntities(lines: string[]): Graph {
  const topics: Topic[] = [],
    links: Link[] = [];
  const names = new Map<string, number>(),
    definitions = new Set<string>();
  let block: Topic | undefined,
    header = false,
    horizontal = false,
    direction = false;
  const ensure = (name: string, line: number) => {
    if (!identifier(name)) invalid(line);
    if (!names.has(name)) {
      bounded(topics.length < nodeLimit);
      names.set(name, topics.length);
      topics.push({ title: name, fields: [], methods: [], entityRows: [] });
    }
    return names.get(name)!;
  };
  for (const [i, raw] of lines.entries()) {
    const s = raw.trim(),
      line = i + 1;
    if (!s || (/^%%(?:\s|$)/.test(s) && !s.includes('{'))) continue;
    if (!header) {
      if (s !== 'erDiagram') invalid(line);
      header = true;
      continue;
    }
    if (block) {
      if (s === '}') {
        block = undefined;
        continue;
      }
      const field =
        /^(\S+)\s+(\w+)(?:\s+((?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK)){0,2}))?$/.exec(
          s,
        );
      if (!field || !typeName(field[1]) || !identifier(field[2])) invalid(line);
      const keys = field[3]?.split(/\s*,\s*/) ?? [];
      const rows = block.entityRows!;
      if (
        !validKeys(keys) ||
        rows.some(([key]) => key.split(' ').at(-1) === field[2])
      )
        invalid(line);
      bounded(rows.length < MAX_TABLE_ROWS - 1);
      rows.push([[...keys, field[2]].join(' '), field[1]]);
      continue;
    }
    if (/^direction\s+(?:LR|TB)$/.test(s)) {
      if (direction || topics.length) invalid(line);
      horizontal = s.endsWith('LR');
      direction = true;
      continue;
    }
    const entity = /^(\w+)\s*(\{)?$/.exec(s);
    if (entity) {
      const name = entity[1];
      if (definitions.has(name)) invalid(line);
      definitions.add(name);
      const entry = topics[ensure(name, line)];
      if (entity[2]) block = entry;
      continue;
    }
    const edge =
      /^(\w+)\s*([|}][|o])(--|\.\.)([|o][|{])\s*(\w+)\s*:\s*(?:"([^"]*)"|([^"]+))$/.exec(
        s,
      );
    if (!edge || edge[1] === edge[5]) invalid(line);
    const left = cardinalities.find((c) => c[1] === edge[2]),
      right = cardinalities.find((c) => c[2] === edge[4]);
    const role = edge[6] ?? edge[7];
    if (!left || !right || !roleName(role)) invalid(line);
    bounded(links.length < edgeLimit);
    links.push({
      from: ensure(edge[1], line),
      to: ensure(edge[5], line),
      symbol: edge[3],
      label: left[0] + ' : ' + right[0] + (role ? ' · ' + role : ''),
    });
  }
  if (!topics.length || block) invalid(lines.length);
  return { topics, links, horizontal };
}

export function entityTable(
  title: string,
  fields: [string, string][],
): TableTextRegions {
  const columns = [0, 1].map((i) =>
    Math.min(
      390,
      Math.max(
        i === 0 ? 178 : 118,
        ...fields.map((row) => row[i].length * 10 + 32),
      ),
    ),
  );
  const headerLines = Math.ceil(
    (title.length * 11) / (columns[0] + columns[1] - 28),
  );
  return {
    version: 1,
    type: 'table',
    headerRow: true,
    cells: [[title, ''], ...fields],
    merges: [{ row: 0, column: 0, rowSpan: 1, columnSpan: 2 }],
    columnWidths: columns,
    rowHeights: [
      26 + headerLines * 22,
      ...fields.map(
        (row) =>
          20 +
          24 *
            Math.max(
              ...row.map((cell, i) =>
                Math.ceil((cell.length * 10) / (columns[i] - 28)),
              ),
            ),
      ),
    ],
  };
}

export function entityText(nodes: Node[], links: Link[]) {
  const rows = ['erDiagram'],
    seen = new Set<string>();
  for (const node of nodes) {
    const value = readTextRegions(node);
    if (
      value?.type !== 'table' ||
      !value.headerRow ||
      value.formulas ||
      value.cells[0].length !== 2
    )
      unsupported();
    const [[name, heading], ...fields] = value.cells;
    const merges = value.merges ?? [];
    const span = merges[0];
    // Only the title can span cells. Existing bilingual database templates
    // use an unmerged, explicit type heading.
    if (
      merges.length
        ? merges.length !== 1 ||
          span.row !== 0 ||
          span.column !== 0 ||
          span.rowSpan !== 1 ||
          span.columnSpan !== 2 ||
          heading !== ''
        : !['Type', 'Datentyp'].includes(heading)
    )
      unsupported();
    if (!identifier(name) || seen.has(name)) unsupported();
    seen.add(name);
    rows.push('  ' + name + (fields.length ? ' {' : ''));
    const attributes = new Set<string>();
    for (const [text, type] of fields) {
      const keys = text.split(' '),
        field = keys.pop()!;
      if (
        !validKeys(keys) ||
        !identifier(field) ||
        attributes.has(field) ||
        !typeName(type)
      )
        unsupported();
      attributes.add(field);
      rows.push(
        '    ' +
          type +
          ' ' +
          field +
          (keys.length ? ' ' + keys.join(', ') : ''),
      );
    }
    if (fields.length) rows.push('  }');
  }
  const names = [...seen];
  const end = (s: string) =>
    cardinalities.find((c) => c[0] === (s === 'n' ? '0..n' : s));
  for (const { from, to, label, symbol } of links) {
    const pair = /^(\S+)\s*:\s*(\S+)(?: · (.+))?$/.exec(label);
    if (!pair || from === to || !['--', '..'].includes(symbol)) unsupported();
    const left = end(pair[1]),
      right = end(pair[2]),
      role = pair[3] ?? '';
    if (!left || !right || !roleName(role)) unsupported();
    rows.push(
      '  ' +
        names[from] +
        ' ' +
        left[1] +
        symbol +
        right[2] +
        ' ' +
        names[to] +
        ' : "' +
        role +
        '"',
    );
  }
  return rows.join('\n') + '\n';
}
