import { CONNECTION_KEY, jsonObject } from './shapes';
import { readFileSync } from 'node:fs';
import { it, expect } from 'vitest';
import { exportProject, importProject } from '@koxora/project';
import {
  importDiagramText,
  exportDiagramText,
  readConnection,
  parseDiagramText,
} from './index';
import { graphProjection } from './diagram-sync';
const sample = (name: string) =>
  readFileSync(
    new URL('../../../docs/examples/lab-' + name, import.meta.url),
    'utf8',
  );
const load = (text: string, format: 'dot' | 'mmd' = 'mmd') =>
  importDiagramText(
    text,
    format,
    'Lab',
    () => crypto.randomUUID(),
    '2026-03-26T14:00:00.000Z',
  );
it('models ordered messages, lifelines and actor labels with native endpoints', async () => {
  const p = await importProject(
    await exportProject(load(sample('reservation.mmd'))),
  );
  const page = p.documents[0].pages[0];
  expect(page.nodes).toHaveLength(13);
  expect(page.nodes.slice(0, 3).map((n) => n.kind)).toEqual([
    'uml-actor',
    'rectangle',
    'rectangle',
  ]);
  expect(page.connections).toHaveLength(15);
  const edges = page.connections.map((e) => readConnection(e));
  expect(edges[8]).toMatchObject({
    label: 'Room 12 is free',
    lineStyle: 'dashed',
    targetMarker: 'arrow',
  });
  expect(edges[11].targetMarker).toBe('open-arrow');
  const text = exportDiagramText(page, 'mmd');
  expect(text).toContain('P2-->>P1: Room 12 is free');
  expect(text).toContain('P1-)P2: Reserve room 12');
  expect(exportDiagramText(load(text).documents[0].pages[0], 'mmd')).toBe(text);
  page.nodes[4].geometry.y += 10;
  expect(() => exportDiagramText(page, 'mmd')).toThrow();
});
it('allows implicit participants but rejects ambiguity, active content and size overflow', () => {
  const line = 'A->>B: Ping';
  const parse = (s: string) => parseDiagramText('sequenceDiagram\n' + s, 'mmd');
  expect(parse(line + '\nB--)C: Ping').topics).toHaveLength(7);
  for (const s of [
    'actor A',
    'A->>A: self',
    'A->>B: <b>HTML</b>',
    'A->>B: https://example.com',
    'participant A\nactor A\n' + line,
    '%%{init: true}%%\n' + line,
    'alt condition\n' + line + '\nend',
    line + '\nactor C',
    Array(61).fill(line).join('\n'),
    Array.from({ length: 9 }, (_, i) => 'A->>B' + i + ': ping').join('\n'),
  ])
    expect(() => parse(s), s).toThrow();
});
for (const file of ['components.dot', 'activity.dot', 'use-cases.dot']) {
  it(
    'retains UML roles, labels and link decorations through ' + file,
    async () => {
      const text = sample(file);
      const page = (await importProject(await exportProject(load(text, 'dot'))))
        .documents[0].pages[0];
      const print = exportDiagramText(page, 'dot');
      const next = load(print, 'dot').documents[0].pages[0];
      expect(next.nodes.map((n) => [n.kind, n.content.text])).toEqual(
        page.nodes.map((n) => [n.kind, n.content.text]),
      );
      expect(next.connections.map((e) => readConnection(e))).toEqual(
        page.connections.map((e) => readConnection(e)),
      );
      expect(
        graphProjection(page, 'dot', { format: 'dot', text }),
      ).not.toBeNull();
    },
  );
}
it('rejects mismatched roles and shapes instead of guessing at UML behavior', () => {
  for (const item of [
    'shape=ellipse,uml=actor',
    'shape=box,uml=usecase',
    'shape=box,uml=other',
    'shape=circle,uml=initial,label="Hidden"',
    'shape=component,url="file"',
  ]) {
    expect(() => load('digraph { a [' + item + ']; }', 'dot')).toThrow();
  }
});
it('protects role labels and leaves room for horizontal dependencies', () => {
  const page = load(sample('use-cases.dot'), 'dot').documents[0].pages[0];
  expect(readConnection(page.connections[0]).sourceAnchor).toEqual({
    x: 1,
    y: 0.38,
  });
  expect(exportDiagramText(page, 'dot')).toContain('rankdir=LR');
  page.nodes[0].content.text = 'Academic supervisor';
  expect(() => exportDiagramText(page, 'dot')).toThrow();
  const component = load(
    sample('components.dot').replace('submit', 'submit registration'),
    'dot',
  ).documents[0].pages[0];
  const [first, second] = component.nodes.map((n) => n.geometry);
  expect(second.x - first.x - first.width).toBeGreaterThan(240);
});
it('refuses DOT connection labels that cannot round-trip as plain text', () => {
  for (const control of ['\t', '\u001b']) {
    const source = sample('use-cases.dot').replace(
      'include',
      'A' + control + 'B',
    );
    expect(() => load(source, 'dot')).toThrow();
  }
  const page = load(sample('use-cases.dot'), 'dot').documents[0].pages[0];
  jsonObject(page.connections[1].extensions[CONNECTION_KEY]).label = 'A\tB';
  expect(() => exportDiagramText(page, 'dot')).toThrow();
});
