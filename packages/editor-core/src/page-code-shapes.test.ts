import { describe, expect, it } from 'vitest';
import {
  createProject,
  exportProject,
  fromPlainText,
  importProject,
  validateProject,
  type Json,
  type Project,
  type RichText,
  type TableTextRegions,
} from '@koxora/project';
import { applyEdit, type EditCommand } from './editing';
import { readFreehand, strokePosition, type StrokePoint } from './freehand';
import { applyShapeCode, shapeCode } from './page-code-shapes';
import { readRichText } from './rich-text';
import { ELEMENT_KEY, jsonObject } from './shapes';
import { TEXT_REGIONS_KEY } from './text-regions';

const now = '2026-12-21T11:00:00.000Z';
const id = () => crypto.randomUUID();
const blank = () => createProject('Code', id, now);
const page = (p: Project) => p.documents[0].pages[0];
const code = (p: Project) => shapeCode(page(p)) as Record<string, Json>[];
const edit = (p: Project, command: EditCommand) =>
  applyEdit(p, p.documents[0].id, page(p).id, command, now);
const apply = (p: Project, rows: unknown[]) =>
  applyShapeCode(p, p.documents[0].id, page(p).id, rows, now);
function shape(p: Project, kind = 'rectangle') {
  return {
    id: id(),
    layer: page(p).layers[0].id,
    kind,
    x: 40,
    y: 20,
    width: 160,
    height: 80,
  };
}

describe('live page shapes', () => {
  it('keeps canvas edits, native IDs and opaque data through code edits and an archive round trip', async () => {
    const empty = blank();
    const item = { ...shape(empty, 'isometric-laptop'), text: 'Laptop' };
    const p = edit(apply(empty, [item]), {
      type: 'transform',
      geometries: {
        [item.id]: {
          x: 10,
          y: -100,
          width: 190,
          height: 120,
          rotation: 30,
          flipX: true,
        },
      },
    });
    const node = page(p).nodes[0];
    node.geometry.future = 'extension';
    node.content.description = 'extra';
    node.metadata.tag = 'IT';
    jsonObject(node.extensions[ELEMENT_KEY]).future = { value: 17 };
    node.extensions['org.example.future'] = { private: true };
    const [row] = code(p);
    expect(row).toMatchObject({
      id: item.id,
      x: 10,
      y: -100,
      rotation: 30,
      flipX: true,
      text: 'Laptop',
    });
    expect(row).not.toHaveProperty('future');
    expect(apply(p, [row])).toBe(p);
    const changed = apply(p, [
      {
        ...row,
        x: 135,
        text: 'Client',
        style: { labelPosition: 'below', deviceStyle: 'outline', fontSize: 24 },
      },
    ]);
    expect(page(p).nodes[0]).toBe(node);
    expect(page(p).nodes[0].content.text).toBe('Laptop');
    const reopened = await importProject(await exportProject(changed));
    expect(code(reopened)[0]).toMatchObject({
      id: item.id,
      x: 135,
      y: -100,
      flipX: true,
      text: 'Client',
      style: { labelPosition: 'below', deviceStyle: 'outline', fontSize: 24 },
    });
    expect(page(reopened).nodes[0]).toMatchObject({
      geometry: { future: 'extension' },
      content: { description: 'extra' },
      metadata: { tag: 'IT' },
      extensions: {
        [ELEMENT_KEY]: { future: { value: 17 } },
        'org.example.future': { private: true },
      },
    });
  });

  it('represents multipart handwriting with individual sample widths and edits points without losing the label', () => {
    const p = blank();
    const drawing = edit(p, {
      type: 'freehand',
      id: id(),
      layerId: page(p).layers[0].id,
      brush: 'tilt',
      stroke: '#0000FF',
      strokeWidth: 6,
      points: [
        { x: 10, y: 15, width: 0.1 },
        { x: 30, y: 55, width: 0.6 },
        { x: 50, y: 15, width: 1, start: true },
      ],
    });
    const [row] = code(drawing);
    const points = row.points as unknown as StrokePoint[];
    expect(row).toMatchObject({
      kind: 'freehand',
      brush: 'tilt',
      x: 10,
      y: 15,
      width: 40,
      height: 40,
      style: { stroke: '#0000FF', strokeWidth: 6 },
    });
    expect(points).toEqual([
      { x: 0, y: 0, width: 0.1 },
      { x: 0.5, y: 1, width: 0.6 },
      { x: 1, y: 0, width: 1, start: true },
    ]);
    points[1].x = 0.25;
    expect(readFreehand(page(drawing).nodes[0])![1].x).toBe(0.5);
    const written = apply(drawing, [
      { ...row, x: 180, width: 120, text: 'Letters' },
    ]);
    expect(code(written)[0]).toMatchObject({
      id: row.id,
      x: 180,
      width: 120,
      text: 'Letters',
      brush: 'tilt',
      points,
    });
    expect(apply(written, code(written))).toBe(written);
    for (const patch of [
      { points: [] },
      { points: [{ x: 1, y: 0 }] },
      { brush: 'pressure' },
      { points: [{ x: 0, y: 0, width: 2 }] },
      { points: [{ x: 0.1, y: -1, width: 1 }] },
    ]) {
      expect(() => apply(written, [{ ...code(written)[0], ...patch }])).toThrow(
        'shapes[0]',
      );
    }
  });

  it('positions new pen strokes in the supplied local coordinate frame', () => {
    const p = blank();
    const item = {
      ...shape(p, 'freehand'),
      points: [
        { x: 0.25, y: 0.75 },
        { x: 0.5, y: 0.5 },
      ],
    };
    const next = apply(p, [item]);
    const [node] = page(next).nodes;
    expect(
      readFreehand(node)!.map((point) => strokePosition(point, node.geometry)),
    ).toEqual([
      { x: 80, y: 80 },
      { x: 120, y: 60 },
    ]);
  });

  it('keeps mixed runs explicit and retains uniform formatting when changing plain labels', () => {
    const empty = blank(),
      mixed = fromPlainText('Left', 'right'),
      styled = fromPlainText('Title', 'left');
    mixed.paragraphs[0].runs.push({
      text: 'Right',
      style: { fontWeight: 700 },
    });
    styled.paragraphs[0].runs[0].style = { fontSize: 22 };
    const p = apply(empty, [
      { ...shape(empty), richText: mixed },
      { ...shape(empty, 'text'), richText: styled },
    ]);
    const [first, second] = code(p);
    expect(first.richText).toEqual(mixed);
    expect(first).not.toHaveProperty('text');
    expect(second.text).toBe('Title');
    const flat = { ...first, text: 'Replacement' };
    Reflect.deleteProperty(flat, 'richText');
    expect(() => apply(p, [flat, second])).toThrow('shapes[0].richText');
    (first.richText as RichText).paragraphs[0].runs[0].text = 'Top';
    const changed = apply(p, [first, { ...second, text: 'Heading\nText' }]);
    expect(readRichText(page(p).nodes[0])).toEqual(mixed);
    expect(page(changed).nodes[0].content.text).toBe('TopRight');
    expect(readRichText(page(changed).nodes[1])!.paragraphs).toEqual(
      ['Heading', 'Text'].map((text) => ({
        align: 'left',
        runs: [{ text, style: { fontSize: 22 } }],
      })),
    );
  });

  it('edits individual table cells and container titles without dropping extension data or whole rows', () => {
    const empty = blank();
    const p = apply(empty, [
      shape(empty, 'table'),
      { ...shape(empty, 'container'), text: 'Body' },
    ]);
    jsonObject(page(p).nodes[0].extensions[TEXT_REGIONS_KEY]).future = 1;
    const [table, container] = code(p);
    expect(table).not.toHaveProperty('text');
    const regions = table.regions as TableTextRegions;
    regions.cells[0][0] = 'Name';
    regions.cells[1][0] = 'Student';
    const next = apply(p, [
      table,
      {
        ...container,
        regions: { ...jsonObject(container.regions), title: 'Title' },
      },
    ]);
    expect(page(next).nodes[0].extensions[TEXT_REGIONS_KEY]).toMatchObject({
      future: 1,
      cells: regions.cells,
    });
    expect(page(p).nodes[0].content.text).toBe('');
    expect(page(next).nodes[0].content.text).toContain('Student');
    expect(code(next)[1]).toMatchObject({
      text: 'Body',
      regions: { title: 'Title' },
    });
    regions.cells.pop();
    expect(() => apply(next, [table, container])).toThrow(
      'shapes[0].regions.cells',
    );
  });

  it('preserves line and arrow drawings separately from connectors', () => {
    const empty = blank();
    const p = apply(empty, [
      { ...shape(empty, 'line'), height: 1, startArrow: true },
      shape(empty, 'arrow'),
    ]);
    const [line, arrow] = code(p);
    expect(line).toMatchObject({
      startArrow: true,
      endArrow: false,
      height: 1,
    });
    expect(arrow).toMatchObject({ startArrow: false, endArrow: true });
    const next = apply(p, [
      line,
      { ...arrow, startArrow: true, endArrow: false },
    ]);
    expect(code(next)[1]).toMatchObject({
      kind: 'arrow',
      startArrow: true,
      endArrow: false,
    });
    expect(page(next).connections).toHaveLength(0);
  });

  it('accepts subsequent edits to shorthand rows while protecting non-default fields', () => {
    const empty = blank();
    const rows = [
      ...['line', 'arrow', 'junction', 'uml-actor', 'table', 'container'].map(
        (kind) => shape(empty, kind),
      ),
      {
        ...shape(empty, 'freehand'),
        points: [
          { x: 0, y: 0 },
          { x: 1, y: 1 },
        ],
      },
    ];
    const inserted = apply(empty, rows);
    expect(apply(inserted, rows)).toBe(inserted);
    const moved = apply(
      inserted,
      rows.map((row) => ({ ...row, x: 75 })),
    );
    expect(code(moved).every((row) => row.x === 75)).toBe(true);
    expect(code(moved)[6].style).toMatchObject({ strokeWidth: 2 });
    const changed = code(inserted);
    changed[0].startArrow = true;
    changed[2].style = { fill: '#112233' };
    changed[3].style = { labelPosition: 'above' };
    (changed[4].regions as TableTextRegions).cells[1][1] = 'Keep';
    changed[6].style = { ...jsonObject(changed[6].style), strokeWidth: 9 };
    const saved = apply(inserted, changed);
    for (const index of [0, 2, 3, 4, 6]) {
      const partial = code(saved);
      partial[index] = rows[index];
      expect(() => apply(saved, partial)).toThrow('shapes[' + index + ']');
    }
    // These are palette actions, not persisted shape types.
    for (const kind of ['uml-class', 'uml-object'])
      expect(() => apply(empty, [shape(empty, kind)])).toThrow(
        'shapes[0].kind',
      );
  });

  it('protects existing IDs, order, local overrides and restricted objects atomically', () => {
    const empty = blank();
    const p = apply(empty, [
      shape(empty),
      { ...shape(empty), style: { fill: '#000000' } },
    ]);
    const [a, b] = code(p);
    for (const rows of [
      [a],
      [b, a],
      [a, b, b],
      [a, { ...b, id: id() }],
      [a, { ...b, layer: id() }],
      [a, { ...b, kind: 'text' }],
      [a, { ...b, style: {} }],
      [a, { ...b, style: { fill: 'url(example)' } }],
      [a, { ...b, unknown: true }],
      [a, { ...b, height: 0 }],
      [a, { ...b, text: 42 }],
      [a, { ...b, rotation: null }],
    ]) {
      expect(() => apply(p, rows)).toThrow('shapes');
    }
    page(p).nodes[1].kind = 'future-widget';
    validateProject(p);
    const [first, opaque] = code(p);
    expect(() =>
      apply(p, [
        { ...first, x: 10 },
        { ...opaque, x: 10 },
      ]),
    ).toThrow('shapes[1]');
    expect(code(p)[0].x).toBe(40);
    expect(page(apply(p, [{ ...first, x: 10 }, opaque])).nodes[1]).toBe(
      page(p).nodes[1],
    );
    for (const state of [
      { locked: true, visible: true },
      { locked: false, visible: false },
    ]) {
      Object.assign(page(p).layers[0], state);
      expect(apply(p, code(p))).toBe(p);
      expect(() => apply(p, [{ ...first, x: 10 }, opaque])).toThrow(
        'shapes[0].layer',
      );
    }
  });

  it('counts edits rather than unchanged rows against the per-transaction limit', () => {
    const empty = blank();
    const p = apply(empty, [shape(empty)]);
    const [node] = page(p).nodes;
    for (let i = 1; i < 65; i++)
      page(p).nodes.push({ ...structuredClone(node), id: id() });
    const rows = code(p);
    expect(apply(p, rows)).toBe(p);
    const changed = rows.map((row) => ({ ...row, rotation: 90 }));
    expect(() => apply(p, changed)).toThrow('shapes[64]');
    changed[0].rotation = 0;
    expect(code(apply(p, changed))[64].rotation).toBe(90);
  });

  it('does not replace unknown paint values or accept fields for the wrong region kind', () => {
    const empty = blank();
    const p = apply(empty, [shape(empty), shape(empty, 'container')]);
    const element = jsonObject(page(p).nodes[0].extensions[ELEMENT_KEY]);
    element.style = { fill: { type: 'future-gradient' } };
    const [item, container] = code(p);
    expect(item.style).not.toHaveProperty('fill');
    expect(() =>
      apply(p, [{ ...item, style: { fill: '#ABCDEF' } }, container]),
    ).toThrow('shapes[0].style');
    expect(() =>
      apply(p, [
        item,
        {
          ...container,
          regions: { ...jsonObject(container.regions), cells: [['x']] },
        },
      ]),
    ).toThrow('shapes[1].regions');
    const next = apply(p, [
      { ...item, style: { stroke: '#ABCDEF' } },
      container,
    ]);
    expect(page(next).nodes[0].extensions[ELEMENT_KEY]).toMatchObject({
      style: { fill: { type: 'future-gradient' }, stroke: '#ABCDEF' },
    });
  });
});
