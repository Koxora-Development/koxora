import { expect, it } from 'vitest';
import { draftIndex } from './draft-order';

const ids = ['d', 'c', 'b', 'a'];

it('starts at the latest copy and selects adjacent keys in either direction', () => {
  expect(draftIndex(ids)).toBe(0);
  expect(draftIndex(ids, { id: 'b', direction: 'newer' })).toBe(1);
  expect(draftIndex(ids, { id: 'b', direction: 'older' })).toBe(3);
  expect(draftIndex(ids, { id: 'c', direction: 'current' })).toBe(1);
});

it('keeps the selected ID after an insertion or the removal of its neighbour', () => {
  expect(draftIndex(['e', ...ids], { id: 'b', direction: 'current' })).toBe(3);
  expect(draftIndex(['d', 'b'], { id: 'b', direction: 'older' })).toBe(1);
  expect(draftIndex(['b', 'a'], { id: 'b', direction: 'newer' })).toBe(0);
});

it('navigates from a vanished key and falls back to the latest on refresh', () => {
  const remaining = ['d', 'a'];
  expect(draftIndex(remaining, { id: 'b', direction: 'older' })).toBe(1);
  expect(draftIndex(remaining, { id: 'b', direction: 'newer' })).toBe(0);
  expect(draftIndex(remaining, { id: 'b', direction: 'current' })).toBe(0);
});
