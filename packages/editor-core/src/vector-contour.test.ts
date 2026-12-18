import { expect, it } from 'vitest';
import {
  type VectorPart,
  readArtwork,
  VECTOR_MEDIA_TYPE,
} from '@koxora/project';
import { anchorPoint, connectionPortsForNode } from './shapes';
import { vectorContour } from './vector-contour';

const geometry = { x: 0, y: 0, width: 100, height: 100, rotation: 0 };
function shape(parts: VectorPart[], viewBox = [0, 0, 100, 100]) {
  const bytes = new TextEncoder().encode(JSON.stringify({ viewBox, parts }));
  const artwork = readArtwork(VECTOR_MEDIA_TYPE, bytes);
  if (artwork.type !== 'vector') throw new Error('Expected vector artwork');
  return { kind: 'rectangle', geometry, artwork };
}
const path = (d: string, fill = '#abc'): VectorPart => ({
  tag: 'path',
  attributes: { d, fill, stroke: '#000' },
});
const east = { x: 200, y: 50 };
it('intersects transformed primitives and skips fully transparent geometry', () => {
  const node = shape(
    [
      {
        tag: 'ellipse',
        attributes: {
          cx: '20',
          cy: '10',
          rx: '12',
          ry: '8',
          transform: 'matrix(2 0 0 3 20 40)',
        },
      },
      {
        tag: 'rect',
        attributes: {
          x: '10',
          y: '20',
          width: '100',
          height: '100',
          opacity: '0',
        },
      },
      {
        tag: 'circle',
        attributes: { cx: '60', cy: '70', r: '48', fill: 'rgba(0,0,0,0)' },
      },
    ],
    [10, 20, 100, 100],
  );
  expect(anchorPoint(node, east).x).toBeCloseTo(74);
  const colored = { ...node, style: { fill: '#abcdef' } };
  expect(anchorPoint(colored, east).x).toBeCloseTo(98);
  expect(vectorContour(node.artwork, false)).toBe(
    vectorContour(node.artwork, false),
  );
});
it('traces relative and implicit commands, compact arc flags, holes and clipped geometry', () => {
  const circle = shape([
    path('m20 50a30 30 0 0160 0 30 30 0 01-60 0zM40 40h20v20H40Z'),
  ]);
  for (const { point } of connectionPortsForNode(circle)) {
    expect(Math.abs(Math.hypot(point.x - 50, point.y - 50) - 30)).toBeLessThan(
      0.06,
    );
  }
  const clipped = shape([path('M-50 30 140 30 140 70 -50 70')]);
  expect(anchorPoint(clipped, east).x).toBeCloseTo(100);
  expect(anchorPoint(clipped, east, 'north').y).toBeCloseTo(30);
  const triangle = shape([
    { tag: 'polygon', attributes: { points: '50,10 90,90 10,90' } },
  ]);
  expect(anchorPoint(triangle, east).x).toBeCloseTo(70);
});
it('resolves reflected Bézier controls and rounded corners in drawing space', () => {
  for (const [short, full] of [
    ['m10 50q20 -60 40 0t40 0', 'M10 50Q30 -10 50 50Q70 110 90 50'],
    [
      'M10 50C20 10 40 10 50 50s30 40 40 0',
      'M10 50C20 10 40 10 50 50C60 90 80 90 90 50',
    ],
  ]) {
    const ports = connectionPortsForNode(shape([path(short, 'none')]));
    expect(ports).toEqual(connectionPortsForNode(shape([path(full, 'none')])));
    const apex = anchorPoint(shape([path(short, 'none')]), { x: 70, y: 80 });
    expect(apex.y).toBeCloseTo(80, 0);
  }
  const round = shape([
    {
      tag: 'rect',
      attributes: { x: '10', y: '10', width: '80', height: '80', rx: '20' },
    },
  ]);
  const corner = anchorPoint(round, { x: 100, y: 100 });
  expect(corner.x).toBeCloseTo(70 + 20 / Math.sqrt(2), 1);
});
it('projects misses onto disconnected strokes without closing a polyline', () => {
  const node = shape([
    {
      tag: 'line',
      attributes: { x1: '-20', x2: '15', y1: '30', y2: '30', stroke: '#222' },
    },
    {
      tag: 'polyline',
      attributes: { points: '72 30 85 30 85 70', fill: 'none', stroke: '#333' },
    },
  ]);
  expect(anchorPoint(node, east).x).toBeCloseTo(85);
  for (const { point: p } of connectionPortsForNode(node)) {
    expect(Math.min(Math.abs(p.y - 30), Math.abs(p.x - 85))).toBeLessThan(1e-5);
    expect(p.x >= 0 && p.x <= 85.01).toBe(true);
  }
});
it('bounds curve work and falls back to the frame for a drawing without usable geometry', () => {
  const node = shape([path('M10 50' + 'C999999 0 0 999999 90 50'.repeat(160))]);
  expect(vectorContour(node.artwork, false)).toBeUndefined();
  expect(anchorPoint(node, east).x).toBeCloseTo(100);
  expect(anchorPoint(shape([path('M10 20L10 20')]), east).x).toBeCloseTo(100);
});

it('keeps ports out of gaps between clipped bars and even-odd cutouts', () => {
  for (const attributes of [
    { d: 'M20 20 H120 V80 H20 V70 H110 V30 H20 Z', 'fill-rule': 'nonzero' },
    { d: 'M20 20 H90 V80 H20 Z M20 30 H90 V70 H20 Z', 'fill-rule': 'evenodd' },
  ]) {
    const node = shape([{ tag: 'path', attributes }]);
    expect(Math.abs(anchorPoint(node, east).y - 50)).toBeCloseTo(20);
  }
});

it('subdivides a shallow arc after non-uniform scaling', () => {
  const node = shape([
    {
      tag: 'path',
      attributes: {
        d: 'M0 0 A2000 2000 0 0 1 100 0',
        fill: 'none',
        stroke: '#111',
        'stroke-width': '0.02',
        transform: 'matrix(1 0 0 100 0 80)',
      },
    },
  ]);
  expect(anchorPoint(node, east, 'north').y).toBeCloseTo(
    80 - 100 * (2000 - Math.sqrt(2000 ** 2 - 50 ** 2)),
    2,
  );
});

it('rejects malformed coordinates before deriving a contour', () => {
  expect(() =>
    shape([
      { tag: 'rect', attributes: { x: '0x1e', width: '40', height: '100' } },
    ]),
  ).toThrow();
  expect(() =>
    shape([{ tag: 'polygon', attributes: { points: '0,0,,100,0,100,100' } }]),
  ).toThrow();
});
