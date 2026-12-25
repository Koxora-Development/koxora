import { afterEach, expect, it, vi } from 'vitest';
import {
  moveProjects,
  observeProjectOrder,
  orderedProjects,
  readProjectOrder,
} from './project-order';

const storageKey = 'koxora.project-order.v1';
function profile(raw: string | null = null) {
  const storage = {
    getItem: vi.fn((key: string) => (key === storageKey ? raw : null)),
    setItem: vi.fn((key: string, value: string) => {
      if (key === storageKey) raw = value;
    }),
  };
  vi.stubGlobal('localStorage', storage);
  return storage;
}

afterEach(() => vi.unstubAllGlobals());

it('preserves the default order until a manual move and keeps new and recovery entries accessible', () => {
  const storage = profile();
  const items = Object.freeze([
    { id: 'a', title: 'Same' },
    { id: 'new', title: 'New' },
    { id: 'b', title: 'Same' },
    { id: 'unreadable', title: null },
  ]);
  expect(orderedProjects(items, readProjectOrder())).toEqual(items);
  const sorted = orderedProjects(items, ['deleted', 'b', 'a', 'b']);
  expect(sorted).toEqual([items[1], items[3], items[2], items[0]]);
  expect(sorted[2]).toBe(items[2]);
  expect(storage.setItem).not.toHaveBeenCalled();
});

it('moves a selection in display order at the requested gap and persists only IDs', () => {
  const storage = profile();
  const all = Object.freeze(['a', 'b', 'c', 'd', 'e']);
  expect(moveProjects(all, ['d', 'a'], 2)).toEqual(['b', 'c', 'a', 'd', 'e']);
  expect(storage.setItem).toHaveBeenCalledExactlyOnceWith(
    storageKey,
    '["b","c","a","d","e"]',
  );
  const saved = readProjectOrder();
  expect(saved).toEqual(['b', 'c', 'a', 'd', 'e']);
  expect(moveProjects(saved, ['d', 'e'], 0)).toEqual(['d', 'e', 'b', 'c', 'a']);
  expect(moveProjects(saved, ['c', 'b'], 3)).toEqual(['a', 'd', 'e', 'b', 'c']);
});

it('does not pin the default order on unchanged, stale or invalid drops', () => {
  const storage = profile();
  const all = ['a', 'b', 'c'];
  expect(moveProjects(all, [], 0)).toBeUndefined();
  expect(moveProjects(all, ['b'], 1)).toBeUndefined();
  expect(moveProjects(all, ['c', 'b'], 1)).toBeUndefined();
  expect(moveProjects(all, ['removed', 'b'], 0)).toBeUndefined();
  for (const index of [-1, 0.5, 3, NaN])
    expect(moveProjects(all, ['a'], index)).toBeUndefined();
  expect(storage.setItem).not.toHaveBeenCalled();
});

it('ignores malformed preferences and still allows changes in memory if storage is blocked', () => {
  for (const raw of ['{', '{}', '["a",null]', '[""]']) {
    profile(raw);
    expect(readProjectOrder()).toEqual([]);
  }
  const storage = profile('["a","b","a"]');
  expect(readProjectOrder()).toEqual(['a', 'b']);
  storage.getItem.mockImplementation(() => {
    throw new DOMException('Denied', 'SecurityError');
  });
  storage.setItem.mockImplementation(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  expect(readProjectOrder()).toEqual([]);
  expect(moveProjects(['a', 'b'], ['b'], 0)).toEqual(['b', 'a']);
});

it('follows changes and resets from other tabs without writing back, and stops on unmount', () => {
  const storage = profile('["b","a"]');
  vi.stubGlobal('window', new EventTarget());
  const update = vi.fn();
  const stop = observeProjectOrder(update);
  const change = (key: string | null) =>
    window.dispatchEvent(Object.assign(new Event('storage'), { key }));
  change('koxora.preferences.v1');
  expect(update).not.toHaveBeenCalled();
  change(storageKey);
  expect(update).toHaveBeenLastCalledWith(['b', 'a']);
  storage.getItem.mockReturnValue(null);
  change(null);
  expect(update).toHaveBeenLastCalledWith([]);
  stop();
  change(storageKey);
  expect(update).toHaveBeenCalledTimes(2);
  expect(storage.setItem).not.toHaveBeenCalled();
});
