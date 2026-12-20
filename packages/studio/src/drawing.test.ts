import { describe, expect, it } from 'vitest';
import { createProject } from '@koxora/project';
import { applyEdit, buildScene, clippedSegment } from '@koxora/editor-core';
import { eraseSweep, sampleInk, strokeHit, pointCommand } from './drawing';
const point = { x: 1, y: 2 };
const pen = {
  pointerType: 'pen',
  pressure: 0.2,
  tiltX: 0,
  tiltY: 0,
  type: 'pointermove',
};
describe('drawing input', () => {
  it('clips captured erase paths to the visible portion of the canvas', () => {
    const bounds = { x: -100, y: -80, width: 200, height: 160 };
    expect(clippedSegment({ x: 0, y: 0 }, { x: 200, y: 40 }, bounds)).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 20 },
    ]);
    expect(clippedSegment({ x: -200, y: 0 }, { x: 200, y: 0 }, bounds)).toEqual(
      [
        { x: -100, y: 0 },
        { x: 100, y: 0 },
      ],
    );
    expect(
      clippedSegment({ x: 120, y: 0 }, { x: 120, y: 40 }, bounds),
    ).toBeNull();
  });
  it('responds to pressure and tilt independently and keeps the last width at pen-up', () => {
    const thin = sampleInk('pressure', point, pen);
    expect(
      sampleInk('pressure', point, { ...pen, pressure: 1 }).width,
    ).toBeGreaterThan(thin.width!);
    expect(sampleInk('pressure', point, { ...pen, tiltX: 60 })).toEqual(thin);
    expect(
      sampleInk('tilt', point, { ...pen, tiltY: -60 }).width,
    ).toBeGreaterThan(sampleInk('tilt', point, pen).width!);
    expect(
      sampleInk(
        'pressure',
        point,
        { ...pen, type: 'pointerup', pressure: 0 },
        thin,
      ),
    ).toEqual(thin);
    expect(sampleInk('pen', point, pen)).toEqual(point);
    for (const pointerType of ['touch', 'mouse'])
      expect(sampleInk('pressure', point, { ...pen, pointerType })).toEqual({
        ...point,
        width: 1,
      });
  });
  it('only picks editable strokes and sweeps across strokes, never shapes, labels or locked layers', () => {
    const now = '2026-12-19T13:00:00.000Z',
      id = () => crypto.randomUUID();
    let project = createProject('Ink', id, now);
    const doc = project.documents[0],
      p = doc.pages[0],
      layerId = p.layers[0].id;
    const locked = id();
    p.layers.push({ ...p.layers[0], id: locked });
    const ids = [id(), id(), id()];
    for (const [i, key] of ids.entries())
      project = applyEdit(
        project,
        doc.id,
        p.id,
        {
          type: 'freehand',
          layerId: i === 2 ? locked : layerId,
          id: key,
          points: [
            { x: 0, y: i * 50 },
            { x: 100, y: i * 50 },
          ],
          stroke: '#ffffff',
          strokeWidth: 2,
        },
        now,
      );
    project = applyEdit(
      project,
      doc.id,
      p.id,
      {
        type: 'insert',
        kind: 'rectangle',
        layerId,
        id: id(),
        position: { x: 50, y: 0 },
      },
      now,
    );
    const page = project.documents[0].pages[0];
    page.layers[1].locked = true;
    const scene = buildScene(page);
    const removed = new Map();
    eraseSweep(
      scene,
      { x: 50, y: -30 },
      { x: 50, y: 130 },
      1,
      removed,
      18,
      true,
    );
    expect([...removed.keys()]).toEqual(ids.slice(0, 2));
    expect(strokeHit(scene, { x: 50, y: 100 }, 1)).toBeUndefined();
    expect(strokeHit(scene, { x: 50, y: 0 }, 1, ids[0])?.edit).toMatchObject({
      type: 'insert',
      index: 0,
    });
    expect(strokeHit(scene, { x: 1, y: 0 }, 1, ids[0])?.index).toBe(0);
    const line = scene.nodes.find((n) => n.id === ids[0])!;
    const crossover = {
      ...scene,
      nodes: [
        line,
        {
          ...line,
          id: 'crossing',
          geometry: { ...line.geometry, x: -50, rotation: 90 },
        },
      ],
    };
    expect(strokeHit(crossover, { x: 0, y: 0 }, 1)?.id).toBe('crossing');
    expect(strokeHit(crossover, { x: 0, y: 0 }, 1, line.id)).toMatchObject({
      id: line.id,
      index: 0,
    });
    expect(pointCommand(line, 1, 'insert')).toEqual({
      type: 'insert',
      index: 0,
      point: { x: 50, y: 0 },
    });
  });
});

it('differentiates speed and stroke direction on mouse and touch without recording timing', () => {
  for (const pointerType of ['touch', 'mouse']) {
    const source = { ...pen, pointerType };
    const origin = { x: 0, y: 0, width: 1 };
    const east = { x: 50, y: 0 },
      south = { x: 0, y: 50 };
    const fast = sampleInk('pressure', east, source, origin, 12);
    expect(fast.width).toBeLessThan(
      sampleInk('pressure', east, source, origin, 150).width!,
    );
    expect(sampleInk('pressure', south, source, origin, 12).width).toBe(
      fast.width,
    );
    expect(sampleInk('tilt', south, source, origin, 12).width).toBeGreaterThan(
      sampleInk('tilt', east, source, origin, 12).width!,
    );
    expect(Object.keys(fast)).toEqual(['x', 'y', 'width']);
    expect(sampleInk('pen', east, source, origin, 12)).toEqual(east);
  }
});
