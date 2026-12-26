import { expect, it } from 'vitest';
import { alignmentGuides } from './alignment-guides';
it('matches group edges and centers within three screen pixels without moving any shape', () => {
  const nodes = [
    { id: 'one', bounds: { x: 10, y: 15, width: 40, height: 30 } },
    { id: 'two', bounds: { x: 50, y: 15, width: 30, height: 30 } },
    { id: 'reference', bounds: { x: 28, y: 120, width: 30, height: 30 } },
  ];
  const before = structuredClone(nodes);
  const moving = new Set(['one', 'two']);
  expect(alignmentGuides(nodes, moving, 1)).toEqual([
    { x1: 43, x2: 43, y1: 15, y2: 150 },
  ]);
  expect(alignmentGuides(nodes, moving, 2)).toEqual([]);
  expect(alignmentGuides(nodes.slice(0, 2), moving, 1)).toEqual([]);
  expect(alignmentGuides(nodes.slice(1), moving, 1, nodes)).toEqual(
    alignmentGuides(nodes, moving, 1),
  );
  expect(nodes).toEqual(before);
});
