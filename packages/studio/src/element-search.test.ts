import { describe, expect, it } from 'vitest';
import {
  externalLibraries,
  externalIconNames,
  shapeKinds,
} from '@koxora/editor-core';
import { searchElements, type ElementFilter } from './element-search';

import type { LibraryCategory } from './library-preferences';

const searchAll = (
  locale: string,
  query: string,
  filter: ElementFilter,
  quick?: LibraryCategory[],
) => searchElements(locale, query, filter, externalLibraries, quick);

describe('shared element search', () => {
  it('does not disclose disabled providers through global, direct or toolbar filters', () => {
    for (const filter of ['all', 'feather'] as const) {
      expect(searchElements('en', 'Feather heart', filter, [])).toEqual([]);
      expect(
        searchElements('en', 'heart', filter, ['iconoir-regular'], []),
      ).not.toContain('icon-feather-heart');
      expect(searchElements('en', 'heart', filter, ['feather'], [])).toContain(
        'icon-feather-heart',
      );
    }
    expect(searchElements('en', '', 'all', [], [])).toEqual([]);
    expect(searchElements('en', '', 'all', ['feather'], [])).toContain(
      'icon-feather-heart',
    );
  });
  it('lists every graphic once, including all providers but no connection tools', () => {
    const matches = searchAll('en', '', 'all');
    const elements = shapeKinds.filter(
      (kind) => !['arrow', 'line', 'junction'].includes(kind),
    );
    const expected = new Set([
      ...elements,
      'freehand',
      ...externalIconNames.keys(),
    ]);
    expect(matches.length).toBe(expected.size);
    expect(matches.every((kind) => expected.delete(kind))).toBe(true);
    expect(expected.size).toBe(0);
  });

  it('limits only the idle strip to the enabled categories', () => {
    expect(searchElements('en', '  ', 'all', [], [])).toEqual([]);
    const query = '  KÁMERA ';
    const results = searchAll('de', query, 'all', ['basic']);
    expect(results).toEqual(searchAll('de', query, 'all'));
    expect(results).toContain('camera');
    expect(results).toContain('icon-feather-camera');
    expect(searchAll('de', 'camera', 'all', [])).toContain(
      'icon-feather-camera',
    );
    expect(searchAll('de', 'Kamera', 'basic')).toEqual([]);
    expect(searchAll('de', 'Kamera', 'feather')).toEqual([
      'icon-feather-camera',
    ]);
  });

  it('accepts English and translated labels even when an icon slug differs', () => {
    for (const word of ['Padlock', 'Vorhängeschloss']) {
      const results = searchAll('de', word, 'all');
      expect(results).toContain('lock');
      expect(results).toContain('icon-feather-lock');
    }
  });

  it('checks repeated words in pasted searches only once per icon', () => {
    expect(searchAll('en', 'heart '.repeat(2000), 'feather')).toEqual(
      searchAll('en', 'heart', 'feather'),
    );
  });

  it('finds exact variants before related icons and accepts library names in either order', () => {
    const results = searchAll('en', 'HEART   Iconoir', 'all');
    expect(results).toEqual(searchAll('en', 'iconoir heart', 'all', []));
    expect(results.slice(0, 2)).toEqual([
      'icon-iconoir-regular-heart',
      'icon-iconoir-solid-heart',
    ]);
    expect(results.every((kind) => kind.startsWith('icon-iconoir-'))).toBe(
      true,
    );
    expect(searchAll('en', 'heart', 'all')).toContain('icon-feather-heart');
    expect(searchAll('en', 'heart', 'iconoir-solid')).not.toContain(
      'icon-iconoir-regular-heart',
    );
    expect(searchAll('en', 'Bootstrap Icons heart', 'all')[0]).toBe(
      'icon-bi-heart',
    );
    expect(searchAll('en', 'icon-feather-heart', 'all')).toContain(
      'icon-feather-heart',
    );
  });
});
