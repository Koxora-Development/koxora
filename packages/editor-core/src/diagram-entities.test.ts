import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ADVANCED_TEXT_REGIONS_FEATURE,
  TEXT_REGIONS_KEY,
  type TableTextRegions,
  exportProject,
  importProject,
} from '@koxora/project';
import {
  importDiagramText,
  exportDiagramText,
  buildScene,
  readConnection,
  parseDiagramText,
  DiagramTextError,
} from './index';

const read = (text: string) =>
  importDiagramText(
    text,
    'mmd',
    'Database',
    () => crypto.randomUUID(),
    '2026-12-20T12:00:00.000Z',
  );
const sample = readFileSync(
  new URL('../../../docs/examples/library.mmd', import.meta.url),
  'utf8',
);

it('round trips editable entities, keys, both cardinalities, dashed links and roles', async () => {
  const p = read(sample);
  expect(p.manifest.requiredFeatures).toContain(ADVANCED_TEXT_REGIONS_FEATURE);
  const page = (await importProject(await exportProject(p))).documents[0]
    .pages[0];
  const scene = buildScene(page);
  expect(scene.nodes.every((n) => n.editable && n.kind === 'table')).toBe(true);
  expect(scene.connections.every((e) => e.editable)).toBe(true);
  expect(scene.nodes[0].textRegions).toMatchObject({
    cells: [
      ['READER', ''],
      ['PK id', 'int'],
      ['UK email', 'string'],
      ['name', 'string'],
    ],
  });
  expect(readConnection(page.connections[1])).toMatchObject({
    lineStyle: 'dashed',
    label: '1 : 0..n · included',
  });
  expect(parseDiagramText(exportDiagramText(page, 'mmd'), 'mmd')).toEqual(
    parseDiagramText(sample, 'mmd'),
  );
  const rows = page.nodes[0].extensions[
    TEXT_REGIONS_KEY
  ] as unknown as TableTextRegions;
  rows.cells[2][0] = 'UK mailbox';
  expect(exportDiagramText(page, 'mmd')).toContain('string mailbox UK');
});
it('keeps all 16 multiplicity pairs, combined keys, standalone names and inferred entities', () => {
  for (const left of ['||', '|o', '}o', '}|'])
    for (const right of ['||', 'o|', 'o{', '|{']) {
      const arrow = left + '..' + right;
      const page = read(
        'erDiagram\n  direction LR\n  ROOT\n  A ' +
          arrow +
          ' B : "gehört zu"\n  B {\n int parent_id PK, FK\n varchar(12) tag\n  }',
      ).documents[0].pages[0];
      const text = exportDiagramText(page, 'mmd');
      expect(text).toContain('A ' + arrow + ' B : "gehört zu"');
      expect(text).toContain('int parent_id PK, FK');
      expect(text).toContain('  ROOT\n');
      expect(read(text).documents[0].pages[0].nodes).toHaveLength(3);
    }
});
it('recognizes two-column Marketplace tables with conventional 1 : n notation', () => {
  for (const heading of ['Type', 'Datentyp']) {
    const page = read('erDiagram\nA ||--o{ B : ""').documents[0].pages[0];
    for (const node of page.nodes) {
      const value = node.extensions[
        TEXT_REGIONS_KEY
      ] as unknown as TableTextRegions;
      delete value.merges;
      value.cells[0][1] = heading;
    }
    const edge = page.connections[0].extensions['org.koxora.connection'] as {
      label: string;
    };
    edge.label = '1 : n';
    expect(exportDiagramText(page, 'mmd')).toContain('A ||--o{ B : ""');
    edge.label = 'n : 1';
    expect(exportDiagramText(page, 'mmd')).toContain('A }o--|| B : ""');
    edge.label = 'nonsense';
    expect(() => exportDiagramText(page, 'mmd')).toThrow('unsupported');
  }
});
it('refuses ambiguous tables, executable directives, duplicate names, invalid keys and overlong entities', () => {
  for (const body of [
    'A\nA',
    'A ||--o{ A : cycle',
    'A ||--o{ B : <svg>',
    'A ||--o{ B : "redirect" href',
    'A\nclick A "https://example.org"',
    'A {\nint id\ntext id\n}',
    'A {\nint id PK, PK\n}',
    'A {\nint id XX\n}',
    'A {\nint id FK',
    'A {\n' +
      Array.from({ length: 20 }, (_, i) => 'int f' + i).join('\n') +
      '\n}',
  ]) {
    expect(() => read('erDiagram\n' + body)).toThrow(DiagramTextError);
  }
  for (const change of ['header', 'type', 'duplicate', 'formula', 'merge']) {
    const page = read(sample).documents[0].pages[0],
      value = page.nodes[0].extensions[
        TEXT_REGIONS_KEY
      ] as unknown as TableTextRegions;
    if (change === 'header') value.headerRow = false;
    if (change === 'type') value.cells[1][1] = 'int\n  click B';
    if (change === 'duplicate') value.cells[2][0] = 'id';
    if (change === 'formula') value.formulas = true;
    if (change === 'merge') value.merges = undefined;
    expect(() => exportDiagramText(page, 'mmd')).toThrow('unsupported');
  }
});

it('rejects nine parallel links in either direction before producing a non-importable file', () => {
  const text = 'erDiagram\nA ||--|{ B : has\nB ||--|{ A : held';
  const page = read(text).documents[0].pages[0];
  const first = page.connections.slice();
  page.connections = Array.from({ length: 8 }, (_, i) => ({
    ...first[i % 2],
    id: crypto.randomUUID(),
  }));
  expect(
    read(exportDiagramText(page, 'mmd')).documents[0].pages[0].connections,
  ).toHaveLength(8);
  page.connections.push(first[0]);
  for (const kind of ['mmd', 'dot'] as const)
    expect(() => exportDiagramText(page, kind)).toThrow('size');
  expect(JSON.parse(exportDiagramText(page, 'json')).edges).toHaveLength(9);
});
