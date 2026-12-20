import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  exportProject,
  importProject,
  validateProject,
  TRIANGLE_MARKERS_FEATURE,
  TEXT_REGIONS_KEY,
} from '@koxora/project';
import {
  buildScene,
  readTextRegions,
  readConnection,
  importDiagramText,
  exportDiagramText,
  parseDiagramText,
  DiagramTextError,
  diagramTextLimit,
  applyEdit,
  DEFAULT_CONNECTION,
} from './index';

const uuid = () => crypto.randomUUID();
const now = '2026-03-26T14:00:00.000Z';
const create = (s: string, kind: 'md' | 'mmd' = 'mmd') =>
  importDiagramText(s, kind, 'Test', uuid, now);
const sample = readFileSync(
  new URL('../../../docs/examples/energy-campus.mmd', import.meta.url),
  'utf8',
);

describe('diagram text interchange', () => {
  it('creates a fully editable 57-class project and survives a portable file round trip', async () => {
    const project = create(sample);
    const page = (await importProject(await exportProject(project)))
      .documents[0].pages[0];
    const scene = buildScene(page);
    expect(scene.nodes).toHaveLength(57);
    expect(scene.connections).toHaveLength(56);
    expect(
      [...scene.nodes, ...scene.connections].every((item) => item.editable),
    ).toBe(true);
    expect(page.viewport.zoom).toBeGreaterThan(0.1);
    expect(readTextRegions(page.nodes[0])).toMatchObject({
      cells: [['Campus'], ['-String name'], ['+inspect()']],
    });
    for (const [i, n] of page.nodes.entries()) {
      const a = n.geometry;
      expect(n.kind).toBe('table');
      for (const m of page.nodes.slice(i + 1)) {
        const b = m.geometry;
        expect(
          a.x + a.width <= b.x ||
            b.x + b.width <= a.x ||
            a.y + a.height <= b.y ||
            b.y + b.height <= a.y,
        ).toBe(true);
      }
    }
    const restored = exportDiagramText(page, 'mmd');
    expect(parseDiagramText(restored, 'mmd')).toEqual(
      parseDiagramText(sample, 'mmd'),
    );
  });
  it('preserves both relationship directions, labels, disconnected classes and cycles', () => {
    for (const sign of [
      '<|--',
      '--|>',
      '*--',
      '--*',
      'o--',
      '--o',
      '-->',
      '<--',
      '..>',
      '<..',
      '<|..',
      '..|>',
      '--',
      '..',
    ]) {
      const text =
        'classDiagram\ndirection LR\nclass Solo\nA : +log(String s) void\nA ' +
        sign +
        ' B : uses\nB --> A';
      const p = create(text);
      const page = p.documents[0].pages[0];
      expect(
        new Set(page.nodes.map((n) => n.geometry.x + ',' + n.geometry.y)).size,
      ).toBe(3);
      expect(exportDiagramText(page, 'mmd')).toContain(
        'A ' + sign + ' B : uses',
      );
      expect(
        p.manifest.requiredFeatures.includes(TRIANGLE_MARKERS_FEATURE),
      ).toBe(sign.includes('|'));
      if (sign.includes('|')) {
        p.manifest.requiredFeatures = p.manifest.requiredFeatures.filter(
          (f) => f !== TRIANGLE_MARKERS_FEATURE,
        );
        expect(() => validateProject(p)).toThrow();
      }
    }
  });
  it('requires the triangle compatibility feature after manual editing too', () => {
    const p = create('classDiagram\nclass A\nclass B');
    const doc = p.documents[0],
      page = doc.pages[0];
    const next = applyEdit(
      p,
      doc.id,
      page.id,
      {
        type: 'connect',
        id: uuid(),
        layerId: page.layers[0].id,
        sourceId: page.nodes[0].id,
        targetId: page.nodes[1].id,
        options: { ...DEFAULT_CONNECTION, targetMarker: 'triangle' },
      },
      now,
    );
    expect(next.manifest.requiredFeatures).toContain(TRIANGLE_MARKERS_FEATURE);
    expect(
      readConnection(next.documents[0].pages[0].connections[0]).targetMarker,
    ).toBe('triangle');
    expect(p.manifest.requiredFeatures).not.toContain(TRIANGLE_MARKERS_FEATURE);
  });
  it('preserves a forest, rejects skipped levels and refuses cyclic or labelled outlines', () => {
    const md = '# Gerät\n## Übersicht\n### Strom\n## Temperatur\n# Standort\n';
    const page = create(md, 'md').documents[0].pages[0];
    expect(exportDiagramText(page, 'md')).toBe(md);
    expect(() => create('# Root\n### Skipped', 'md')).toThrowError(
      expect.objectContaining({ line: 2 }),
    );
    expect(() =>
      create('# Text\n![image](https://example.org)', 'md'),
    ).toThrow();
    expect(() =>
      exportDiagramText(
        create('classDiagram\nA --> B\nB --> A').documents[0].pages[0],
        'md',
      ),
    ).toThrow();
    page.connections.push({ ...page.connections[0], id: uuid() });
    expect(() => exportDiagramText(page, 'md')).toThrow();
    expect(() => exportDiagramText(page, 'mmd')).toThrow();
  });
  it('re-keys only visible graph data, quotes DOT and skips metadata and unrelated content', () => {
    const page = create('# Topic\n## Other\n### Private', 'md').documents[0]
      .pages[0];
    const hidden = uuid();
    page.layers.push({ ...page.layers[0], id: hidden, visible: false });
    page.nodes[2].layerId = hidden;
    page.nodes[0].metadata = { private: 'secret' };
    page.nodes[0].content.text = 'quote"\\N\n]}';
    const dot = exportDiagramText(page, 'dot');
    expect(dot).toContain('quote\\"\\\\N\\n]}');
    const json = exportDiagramText(page, 'json');
    expect(JSON.parse(json)).toMatchObject({
      version: 1,
      edges: [{ from: 0, to: 1 }],
    });
    for (const text of [json, dot]) {
      expect(text).not.toContain('Private');
      expect(text).not.toContain('secret');
      expect(text).not.toContain(page.nodes[0].id);
    }
    delete page.connections[0].targetId;
    expect(() => exportDiagramText(page, 'json')).toThrow();
  });
  it('refuses unsafe names and unsupported member edits before creating any file', () => {
    const page = create('classDiagram\nA --> B').documents[0].pages[0];
    const value = page.nodes[0].extensions[TEXT_REGIONS_KEY] as {
      cells: string[][];
    };
    for (const bad of [
      'B',
      '<b>',
      'A;click B',
      'A\nA',
      'note',
      'constructor',
      '__proto__',
    ]) {
      value.cells[0][0] = bad;
      expect(() => exportDiagramText(page, 'mmd')).toThrow('unsupported');
    }
    value.cells[0][0] = 'A';
    value.cells[1][0] = 'method()';
    expect(() => exportDiagramText(page, 'mmd')).toThrow('unsupported');
  });
  it.each([
    'click A href "https://example.org"',
    '%%{init: {}}%%',
    'class A\nclass A',
    'class __proto__',
    'class B {',
    'class X {\n<b>\n}',
    'A ..> A',
    'A -- B : <img>',
    'class A\nclass C\nstyle C fill:red',
    'class A {\n+x\n}\n---',
    'X : =1+1',
    'A o-- B : bad;click',
  ])('reports invalid input: %s', (s) => {
    expect(() => create('classDiagram\n' + s)).toThrow(DiagramTextError);
  });
  it('bounds total bytes, lines, members, elements and connections before layout', () => {
    const full =
      'classDiagram\n' +
      Array.from({ length: 250 }, (_, i) => 'class Item' + i).join('\n');
    expect(parseDiagramText(full, 'mmd').topics).toHaveLength(250);
    for (const s of [
      'é'.repeat(diagramTextLimit),
      'x'.repeat(513),
      '\n'.repeat(10000),
      full + '\nclass Last',
      'classDiagram\n' + 'A --> B\n'.repeat(501),
      'classDiagram\nclass X {\n' + 'field\n'.repeat(17) + '}',
    ]) {
      expect(() => parseDiagramText(s, 'mmd')).toThrow('size');
    }
  });
});
describe('editable Gantt, states, flow and DOT', () => {
  const pageOf = (text: string, format: 'mmd' | 'dot' = 'mmd') =>
    importDiagramText(text, format, 'Test', uuid, now).documents[0].pages[0];
  it('keeps date labels readable and separated at both ends of a schedule', () => {
    for (const duration of [1, 2, 7, 9, 10, 31, 365, 3660]) {
      const dates = pageOf(
        'gantt\nItem :2026-01-01, ' + duration + 'd',
      ).nodes.filter((n) =>
        /^\d{4}-\d{2}-\d{2}$/.test(n.content.text as string),
      );
      expect(dates.length).toBeGreaterThanOrEqual(2);
      dates.forEach((date, i) => {
        expect(date.kind).toBe('rounded-rectangle');
        if (i)
          expect(
            date.geometry.x - dates[i - 1].geometry.x,
          ).toBeGreaterThanOrEqual(date.geometry.width);
      });
    }
  });
  it('resolves calendar dependencies across leap days, sections and milestones', () => {
    const page = pageOf(
      'gantt\ndateFormat YYYY-MM-DD\nsection Setup\nFirst :done, a, 2028-02-28, 2d\nSecond :b, after a, 2028-03-03\nGate :milestone, after b, 0d',
    );
    const bars = page.nodes.filter(
      (n) => n.kind === 'rectangle' && !n.content.text,
    );
    expect(bars).toHaveLength(2);
    const [a, b] = bars.map((n) => n.geometry);
    expect(a.x + a.width).toBe(b.x);
    expect(a.width).toBe(b.width);
    expect(
      page.nodes.some(
        (n) => n.content.text === 'First\n2028-02-28 → 2028-03-01',
      ),
    ).toBe(true);
    const gate = page.nodes.find((n) => n.kind === 'diamond')!.geometry;
    expect(gate.x + gate.width / 2).toBe(b.x + b.width);
    expect(page.connections).toHaveLength(0);
    expect(buildScene(page).nodes.every((n) => n.editable)).toBe(true);
    expect(
      pageOf(
        readFileSync(
          new URL('../../../docs/examples/release-plan.mmd', import.meta.url),
          'utf8',
        ),
      ).nodes.length,
    ).toBeGreaterThan(20);
  });
  it('keeps state entry and exit distinct and uses real directed links for flow decisions', () => {
    const states = pageOf(
      'stateDiagram-v2\n[*] --> Idle\nIdle --> Working : start\nWorking --> [*]',
    );
    expect(states.nodes.map((n) => n.kind)).toEqual([
      'uml-initial',
      'uml-state',
      'uml-state',
      'uml-final',
    ]);
    expect(readConnection(states.connections[1]).label).toBe('start');
    const flow = pageOf(
      'flowchart LR\nA(Start) --> B{OK}\nB -->|Yes| C[Done]\nB -.-> A',
    );
    expect(flow.nodes.map((n) => n.kind)).toEqual([
      'rounded-rectangle',
      'diamond',
      'rectangle',
    ]);
    expect(readConnection(flow.connections[1]).label).toBe('Yes');
    expect(readConnection(flow.connections[2]).lineStyle).toBe('dashed');
    expect(flow.nodes[1].geometry.x).toBeGreaterThan(flow.nodes[0].geometry.x);
  });
  it('imports simple DOT and reads its own escaped labels and endpoint markers', () => {
    const dot =
      'digraph G { rankdir=LR; a [label="OK; {yes}", shape=diamond]; a -> b [label="1",style=dashed]; }';
    const page = pageOf(dot, 'dot');
    expect(page.nodes[0]).toMatchObject({
      kind: 'diamond',
      content: { text: 'OK; {yes}' },
    });
    expect(readConnection(page.connections[0])).toMatchObject({
      lineStyle: 'dashed',
      label: '1',
    });
    const uml = pageOf('classDiagram\nA <|-- B\nB *-- C');
    uml.nodes[1].content.text = 'quote"\\N\n]}';
    const saved = exportDiagramText(uml, 'dot');
    expect(exportDiagramText(pageOf(saved, 'dot'), 'dot')).toBe(saved);
  });
  it.each([
    'X :2026-02-29, 1d',
    'X :after missing, 1d',
    'X :2026-03-01, 2026-02-28',
    'X :2026-01-01, 0d',
    'X :2026-01-01, 3700d',
    'X :milestone, 2026-01-01, 4d',
    'excludes weekends',
  ])('rejects invalid schedules: %s', (s) =>
    expect(() => pageOf('gantt\n' + s)).toThrow(),
  );
  it.each([
    'node [image="file:///tmp/x"]',
    'a [label=<b>]',
    'a [URL="https://example.org"]',
    'a -> a',
    'a [label="x"]\nb [href="file"]',
    'a [label="unclosed]',
    'a [label="test",label="changed"]',
  ])('does not execute or silently drop unsupported DOT: %s', (s) =>
    expect(() => pageOf('digraph { ' + s + ' }', 'dot')).toThrow(),
  );
});
it('preserves sibling order, separates opposing labels and reads long DOT output', () => {
  const page = create('# Plan\n## First\n## Second', 'md').documents[0]
    .pages[0];
  expect(page.nodes[1].geometry.y).toBeLessThan(page.nodes[2].geometry.y);
  const cycle = create('classDiagram\nA <|-- B : first\nB --> A : second')
    .documents[0].pages[0];
  const [a, b] = buildScene(cycle).connections;
  expect(a.startArrow).toBe(true);
  expect(a.labelPoint).not.toEqual(b.labelPoint);
  page.nodes[1].content.text = 'A'.repeat(4096);
  const dot = exportDiagramText(page, 'dot');
  expect(
    exportDiagramText(
      importDiagramText(dot, 'dot', 'Test', uuid, now).documents[0].pages[0],
      'dot',
    ),
  ).toBe(dot);
});
