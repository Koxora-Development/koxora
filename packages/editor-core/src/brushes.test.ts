import { describe, expect, it } from 'vitest';
import {
  createProject,
  exportProject,
  importProject,
  validateProject,
  BRUSH_KEY,
  BRUSH_FEATURE,
  type Project,
  type Brush,
} from '@koxora/project';
import {
  applyEdit,
  buildScene,
  brushPath,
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
