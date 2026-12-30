import { expect, it } from 'vitest';
import { draftBatch, draftIndex } from './draft-order';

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

const keys = (...ids: string[]) =>
  ids.sort().map((id) => ['draft-v1', 'project', 'page', id]);
const damaged = Array.from('bcdefghi');

it.each(['newer', 'older'] as const)(
  'keeps the %s search anchored across a fresh snapshot',
  (direction) => {
    const id = direction === 'newer' ? 'a' : 'z';
    const batch = draftBatch(keys('a', ...damaged, 'z'), { id, direction });
    for (let i = 0; i < 8; i++) {
      const candidate = batch.next();
      if (candidate.kind !== 'preview') throw new Error(candidate.kind);
      expect(damaged).toContain(candidate.cursor.id);
      batch.skip(candidate.position);
    }
    const stop = batch.next();
    if (stop.kind !== 'paused') throw new Error(stop.kind);
    expect(stop.cursor).toMatchObject({ id, direction });
    // Another tab replaced one damaged entry and added a newer draft.
    const next = draftBatch(
      keys('a', ...damaged.slice(1), 'j', 'z', 'zz'),
      stop.cursor,
    ).next();
    expect(next).toMatchObject({
      kind: 'preview',
      count: 4,
      position: 3,
      skipped: true,
      cursor: { id: 'j', direction: 'current', unreadable: damaged.slice(1) },
    });
  },
);

it('distinguishes exhaustion from a pause, even with malformed keys', () => {
  const batch = draftBatch([
    ...keys(...damaged),
    ['draft-v1'],
    ['draft-v1', 'project', 'page', 1],
  ]);
  for (let i = 0; i < 8; i++) batch.skip(1);
  expect(batch.next()).toEqual({ kind: 'unreadable' });
});

it('retains one eligible key only within the UTF-8 review budget', () => {
  const batch = draftBatch(keys(...ids), undefined, 4);
  for (const value of [42, 'ééé', 'éé', '{']) batch.skip(1, value);
  expect(batch.next()).toEqual({
    kind: 'unreadable',
    rawId: 'b',
  });
  const disabled = draftBatch(keys('x'));
  disabled.skip(1, '{');
  expect(disabled.next()).toEqual({ kind: 'unreadable' });
});

it('carries a candidate across a pause only while the key still exists', () => {
  const batch = draftBatch(keys('a', ...damaged), undefined, 4);
  for (const id of damaged) batch.skip(1, id);
  const stop = batch.next();
  if (stop.kind !== 'paused') throw new Error(stop.kind);
  const continued = draftBatch(keys('a', ...damaged), stop.cursor, 4);
  continued.skip(1, '{');
  expect(continued.next()).toEqual({
    kind: 'unreadable',
    rawId: 'i',
  });
  const changed = draftBatch(
    keys('a', ...damaged.slice(0, -1)),
    stop.cursor,
    4,
  );
  changed.skip(1, '{');
  expect(changed.next()).toEqual({
    kind: 'unreadable',
    rawId: 'a',
  });
});

it('allows raw review only for the requested key after checking the current value', () => {
  const review = { id: 'b', direction: 'review' } as const;
  const same = draftBatch(keys('a', 'b'), review, 4);
  expect(same.skip(1, 'text')).toBe(true);
  const changed = draftBatch(keys('a', 'b'), review, 4);
  expect(changed.skip(1, 'too large')).toBe(false);
  expect(changed.skip(1, 'text')).toBe(false);
  const removed = draftBatch(keys('a'), review, 4);
  expect(removed.skip(1, 'text')).toBe(false);
});
