import { describe, expect, it } from 'vitest';
import {
  createProject,
  exportProject,
  importProject,
  validateProject,
  BRUSH_KEY,
  PARTS_KEY,
  PARTS_FEATURE,
  BRUSH_FEATURE,
  type Project,
  type Brush,
} from '@koxora/project';
import {
  applyEdit,
  buildScene,
  brushPath,
  eraseInk,
  freehandPath,
  marqueeSelection,
  editStroke,
  freehandContains,
  readFreehand,
  strokePosition,
  StudioHistory,
  type EditCommand,
  type StrokePoint,
} from './index';

const now = '2026-12-19T13:00:00.000Z';
const id = () => crypto.randomUUID();
const page = (p: Project) => p.documents[0].pages[0];
function edit(p: Project, command: EditCommand) {
  return applyEdit(p, p.documents[0].id, page(p).id, command, now);
}
function draw(
  brush?: Brush,
  points: StrokePoint[] = [
    { x: 0, y: 0, width: 0.2 },
    { x: 40, y: 20, width: 0.6 },
    { x: 100, y: 0, width: 1 },
  ],
) {
  const project = createProject('Drawing', id, now);
  return edit(project, {
    type: 'freehand',
    id: id(),
    layerId: page(project).layers[0].id,
    points,
    stroke: '#be123c',
    strokeWidth: 20,
    brush,
  });
}

describe('portable brush strokes', () => {
  it.each(['pressure', 'tilt'] as const)(
    'round trips %s including widths and rejects undeclared, malformed and future data',
    async (brush) => {
      const project = draw(brush),
        stroke = page(project).nodes[0];
      expect(project.manifest.requiredFeatures).toContain(BRUSH_FEATURE);
      const copy = edit(project, {
        type: 'duplicate',
        ids: [stroke.id],
        idMap: { [stroke.id]: id() },
        offset: { x: 10, y: 15 },
      });
      const loaded = await importProject(await exportProject(copy));
      expect(loaded.documents).toEqual(copy.documents);
      expect(readFreehand(page(loaded).nodes[1])?.map((p) => p.width)).toEqual([
        0.2, 0.6, 1,
      ]);
      expect(() =>
        validateProject({
          ...project,
          manifest: {
            ...project.manifest,
            requiredFeatures: project.manifest.requiredFeatures.filter(
              (key) => key !== BRUSH_FEATURE,
            ),
          },
        }),
      ).toThrow();
      for (const bad of [
        { version: 1, brush, widths: [1, 1] },
        { version: 1, brush, widths: [1, 0, 1] },
        { version: 1, brush, widths: [1, 2, 1] },
        { version: 2, brush, widths: [1, 1, 1] },
        { version: 1, brush, widths: [1, 1, 1], future: 0 },
      ]) {
        stroke.extensions[BRUSH_KEY] = bad;
        expect(() => validateProject(project)).toThrow();
        expect(readFreehand(stroke)).toBeUndefined();
        expect(buildScene(page(project)).nodes[0].editable).toBe(false);
        expect(() =>
          edit(project, {
            type: 'strokePoint',
            id: stroke.id,
            edit: { type: 'remove', index: 0 },
          }),
        ).toThrow();
      }
    },
  );
  it('keeps ordinary pens compatible and refuses invalid sample widths', () => {
    const project = draw();
    expect(project.manifest.requiredFeatures).not.toContain(BRUSH_FEATURE);
    expect(page(project).nodes[0].extensions[BRUSH_KEY]).toBeUndefined();
    for (const width of [-1, 0, NaN, Infinity, 1.1])
      expect(() => draw('tilt', [{ x: 10, y: 50, width }])).toThrow();
  });
  it('paints round dots and tapered strokes, hits their real widths and sparse crossings', () => {
    const node = page(
      draw('pressure', [
        { x: 0, y: 0, width: 0.1 },
        { x: 100, y: 0, width: 1 },
      ]),
    ).nodes[0];
    const g = node.geometry,
      samples = readFreehand(node)!;
    expect(freehandContains(samples, g, { x: 1, y: 5 }, 0, 20)).toBe(false);
    expect(freehandContains(samples, g, { x: 99, y: 5 }, 0, 20)).toBe(true);
    expect(
      freehandContains(samples, g, { x: 50, y: -40 }, 0, 20, { x: 50, y: 40 }),
    ).toBe(true);
    expect(
      freehandContains(samples, g, { x: 50, y: -40 }, 0, 20, { x: 55, y: -20 }),
    ).toBe(false);
    for (const list of [
      samples,
      [samples[0]],
      [samples[0], { ...samples[0], width: 1 }],
    ]) {
      const path = brushPath(list, g, 20);
      expect(path).toMatch(/^M.*A.*Z$/);
      expect(path).not.toMatch(/NaN|Infinity|undefined/);
    }
  });
  it('moves a point in world coordinates after rotation and reflection, retaining the remaining samples and text', () => {
    const project = draw('tilt'),
      original = page(project).nodes[0];
    const stroke: typeof original = {
      ...original,
      geometry: {
        ...original.geometry,
        rotation: 63,
        flipX: true,
        flipY: true,
      },
      content: { text: 'Sketch' },
      extensions: { ...original.extensions, 'org.example.note': { value: 1 } },
    };
    const before = readFreehand(stroke)!.map((p) =>
      strokePosition(p, stroke.geometry),
    );
    const point = { x: -120, y: 230 };
    const next = editStroke(stroke, { type: 'move', index: 1, point });
    const after = readFreehand(next)!.map((p) =>
      strokePosition(p, next.geometry),
    );
    for (const [index, expected] of [before[0], point, before[2]].entries()) {
      expect(after[index].x).toBeCloseTo(expected.x, 7);
      expect(after[index].y).toBeCloseTo(expected.y, 7);
    }
    expect(next.content).toEqual(stroke.content);
    expect(next.extensions['org.example.note']).toEqual({ value: 1 });
    expect(next.geometry).toMatchObject({
      rotation: 63,
      flipX: true,
      flipY: true,
    });
    expect(next.extensions[BRUSH_KEY]).toEqual(stroke.extensions[BRUSH_KEY]);
    expect(readFreehand(stroke)?.[1]?.x).toBe(0.4);
  });
  it('inserts and removes points atomically, enforces locks and never deletes the last point', () => {
    const project = draw('pressure'),
      doc = project.documents[0],
      p = page(project),
      stroke = p.nodes[0];
    const history = new StudioHistory();
    const next = history.execute(
      project,
      doc.id,
      p.id,
      {
        type: 'strokePoint',
        id: stroke.id,
        edit: { type: 'insert', index: 0, point: { x: 24, y: 15 } },
      },
      now,
    );
    expect(readFreehand(page(next).nodes[0])?.map((p) => p.width)).toEqual([
      0.2,
      expect.closeTo(0.452, 8),
      0.6,
      1,
    ]);
    const undone = history.travel(next, doc.id, p.id, 'undo', now);
    expect(page(undone).nodes).toEqual(p.nodes);
    const redone = history.travel(undone, doc.id, p.id, 'redo', now);
    expect(page(redone).nodes).toEqual(page(next).nodes);
    const remove = {
      type: 'strokePoint',
      id: stroke.id,
      edit: { type: 'remove', index: 0 },
    } as const;
    const dot = edit(edit(project, remove), remove);
    expect(readFreehand(page(dot).nodes[0])).toHaveLength(1);
    expect(() => edit(dot, remove)).toThrow();
    expect(() =>
      edit(project, { ...remove, edit: { type: 'remove', index: 0.5 } }),
    ).toThrow();
    p.layers[0].locked = true;
    expect(() => edit(project, remove)).toThrow();
  });
});

describe('handwriting and erasing', () => {
  function stroke() {
    const first = draw('tilt', [
      { x: 0, y: 0, width: 0.2 },
      { x: 120, y: 0, width: 1 },
    ]);
    const node = page(first).nodes[0];
    node.content.text = 'Notes';
    node.extensions['org.example.keep'] = { hello: 'world' };
    const project = edit(first, {
      type: 'appendStroke',
      id: node.id,
      points: [
        { x: 120, y: 80, width: 1 },
        { x: 0, y: 80, width: 0.4 },
      ],
    });
    return { project, node: page(project).nodes[0] };
  }
  it('keeps separate contours through export, import, point edits and duplication', async () => {
    const { project, node } = stroke();
    expect(page(project).nodes).toHaveLength(1);
    expect(project.manifest.requiredFeatures).toContain(PARTS_FEATURE);
    const points = readFreehand(node)!;
    expect(points[2].start).toBe(true);
    expect(freehandPath(points, node.geometry).match(/M/g)).toHaveLength(2);
    expect(brushPath(points, node.geometry, 20).match(/M/g)).toHaveLength(2);
    expect(
      freehandContains(points, node.geometry, { x: 120, y: 40 }, 1, 20),
    ).toBe(false);
    expect(() =>
      editStroke(node, { type: 'insert', index: 1, point: { x: 120, y: 40 } }),
    ).toThrow();
    const removed = editStroke(node, { type: 'remove', index: 2 });
    const next = readFreehand(removed)!;
    expect(next[2].start).toBe(true);
    expect(freehandPath(next, removed.geometry)).toContain('l 0.001 0');
    expect(brushPath(next, removed.geometry, 20)).toMatch(/Z.*M.*Z/);
    const copied = edit(project, {
      type: 'duplicate',
      ids: [node.id],
      idMap: { [node.id]: id() },
      offset: { x: 10, y: 15 },
    });
    expect(
      (await importProject(await exportProject(copied))).documents,
    ).toEqual(copied.documents);
  });
  it('rejects unknown, missing and malformed part boundaries', () => {
    const { project, node } = stroke();
    const feature = project.manifest.requiredFeatures;
    project.manifest.requiredFeatures = feature.filter(
      (key) => key !== PARTS_FEATURE,
    );
    expect(() => validateProject(project)).toThrow();
    project.manifest.requiredFeatures = feature;
    for (const starts of [[], [0], [4], [1.2], [1, 1], [2, 1], ['1']]) {
      node.extensions[PARTS_KEY] = { version: 1, starts };
      expect(() => validateProject(project)).toThrow();
      expect(readFreehand(node)).toBeUndefined();
    }
  });
  it('removes just the swept interval and interpolates widths in rotated and mirrored strokes', () => {
    const { project, node } = stroke();
    const g = (node.geometry = { ...node.geometry, rotation: 31, flipY: true });
    const samples = readFreehand(node)!;
    const at = (x: number, y: number) => strokePosition({ x, y }, g);
    const from = at(0.5, -1),
      to = at(0.5, 0.3);
    const trimmed = eraseInk(samples, g, from, to, 9, 20);
    expect(trimmed).toHaveLength(6);
    expect(trimmed[1].width).toBeCloseTo(0.2 + 0.8 * trimmed[1].x);
    expect(trimmed[2].width).toBeCloseTo(0.2 + 0.8 * trimmed[2].x);
    expect(trimmed[2].start).toBe(true);
    expect(trimmed[4].start).toBe(true);
    expect(eraseInk(trimmed, g, from, to, 9, 20)).toBe(trimmed);
    expect(freehandContains(trimmed, g, at(0.5, 0), 8.99, 20)).toBe(false);
    expect(freehandContains(trimmed, g, at(0.5, 1), 2, 20)).toBe(true);
    const change = {
      type: 'eraseInk',
      changes: [{ id: node.id, points: trimmed }],
    } as const;
    const history = new StudioHistory();
    const doc = project.documents[0],
      p = page(project);
    const result = history.execute(
      project,
      doc.id,
      p.id,
      { ...change, changes: [...change.changes] },
      now,
    );
    const next = page(result).nodes[0];
    expect(next.id).toBe(node.id);
    expect(next.content).toEqual(node.content);
    expect(next.extensions['org.example.keep']).toEqual({ hello: 'world' });
    const pos = strokePosition(readFreehand(next)![0], next.geometry);
    expect(pos.x).toBeCloseTo(at(0, 0).x);
    expect(pos.y).toBeCloseTo(at(0, 0).y);
    const undone = history.travel(result, doc.id, p.id, 'undo', now);
    expect(page(undone).nodes).toEqual(p.nodes);
    expect(
      page(history.travel(undone, doc.id, p.id, 'redo', now)).nodes,
    ).toEqual(page(result).nodes);
    p.layers[0].locked = true;
    expect(() =>
      edit(project, { type: 'eraseInk', changes: [...change.changes] }),
    ).toThrow();
  });
  it('handles single dots, repeated cuts, endpoints, misses and whole strokes independently', () => {
    const g = { x: 0, y: 0, width: 100, height: 100, rotation: 0 };
    const pen: StrokePoint[] = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 0.5, y: 1, start: true },
    ];
    const cut = (x: number, y: number, pts = pen, whole = false) =>
      eraseInk(pts, g, { x, y }, { x, y }, 9, 2, whole);
    expect(cut(70, 50)).toBe(pen);
    expect(cut(50, 100)).toEqual(pen.slice(0, 2));
    expect(cut(50, 0, pen, true)).toEqual([{ x: 0.5, y: 1 }]);
    expect(cut(0, 0)[0].x).toBeCloseTo(0.1);
    const one = cut(30, 0);
    expect(one.map((p) => p.x)).toEqual([
      0,
      expect.closeTo(0.2),
      expect.closeTo(0.4),
      1,
      0.5,
    ]);
    const two = cut(70, 0, one);
    expect(two.filter((p) => p.start)).toHaveLength(3);
    expect(cut(50, 100, [{ x: 0.5, y: 1 }])).toEqual([]);
  });
});

it('undo restores the original feature set after splitting an older pen stroke', () => {
  const project = draw(undefined, [
    { x: 0, y: 0 },
    { x: 120, y: 0 },
  ]);
  const doc = project.documents[0],
    p = page(project),
    node = p.nodes[0];
  const history = new StudioHistory();
  const at = { x: 60, y: 0 };
  const points = eraseInk(readFreehand(node)!, node.geometry, at, at, 10, 20);
  const next = history.execute(
    project,
    doc.id,
    p.id,
    { type: 'eraseInk', changes: [{ id: node.id, points }] },
    now,
  );
  expect(next.manifest.requiredFeatures).toContain(PARTS_FEATURE);
  const undone = history.travel(next, doc.id, p.id, 'undo', now);
  expect(undone.manifest.requiredFeatures).toEqual(
    project.manifest.requiredFeatures,
  );
  expect(
    history.travel(undone, doc.id, p.id, 'redo', now).manifest.requiredFeatures,
  ).toEqual(next.manifest.requiredFeatures);
  const remove: EditCommand = {
    type: 'eraseInk',
    changes: [{ id: node.id, points: [] }],
  };
  expect(page(edit(project, remove)).nodes).toHaveLength(0);
  node.content.text = 'Notes';
  expect(() => edit(project, remove)).toThrow();
});

it('does not marquee-select empty space between separate strokes', () => {
  const p = draw(undefined, [
    { x: 0, y: 0 },
    { x: 120, y: 0 },
  ]);
  const id = page(p).nodes[0].id;
  const joined = edit(p, {
    type: 'appendStroke',
    id,
    points: [
      { x: 120, y: 80 },
      { x: 0, y: 80 },
    ],
  });
  const scene = buildScene(page(joined));
  expect(
    marqueeSelection(scene, { x: 40, y: 20, width: 50, height: 25 }),
  ).toEqual([]);
  expect(
    marqueeSelection(scene, { x: 110, y: 30, width: 20, height: 20 }),
  ).toEqual([]);
  expect(
    marqueeSelection(scene, { x: 40, y: 1, width: 20, height: 10 }),
  ).toEqual([id]);
  expect(
    marqueeSelection(scene, { x: -20, y: 60, width: 200, height: 45 }),
  ).toEqual([id]);
});
