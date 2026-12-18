import { describe, expect, it } from 'vitest';
import { externalIconNames, shapeKinds } from '@koxora/editor-core';
import { searchElements } from './element-search';

describe('shared element search', () => {
  it('lists every graphic once, including all providers but no connection tools', () => {
    const matches = searchElements('en', '', 'all');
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
    expect(searchElements('en', '  ', 'all', [])).toEqual([]);
    const query = '  KÁMERA ';
    const results = searchElements('de', query, 'all', ['basic']);
    expect(results).toEqual(searchElements('de', query, 'all'));
    expect(results).toContain('camera');
    expect(results).toContain('icon-feather-camera');
    expect(searchElements('de', 'camera', 'all', [])).toContain(
      'icon-feather-camera',
    );
    expect(searchElements('de', 'Kamera', 'basic')).toEqual([]);
    expect(searchElements('de', 'Kamera', 'feather')).toEqual([
      'icon-feather-camera',
    ]);
  });

  it('accepts English and translated labels even when an icon slug differs', () => {
    for (const word of ['Padlock', 'Vorhängeschloss']) {
      const results = searchElements('de', word, 'all');
      expect(results).toContain('lock');
      expect(results).toContain('icon-feather-lock');
    }
  });

  it('checks repeated words in pasted searches only once per icon', () => {
    expect(searchElements('en', 'heart '.repeat(2000), 'feather')).toEqual(
      searchElements('en', 'heart', 'feather'),
    );
  });

  it('finds exact variants before related icons and accepts library names in either order', () => {
    const results = searchElements('en', 'HEART   Iconoir', 'all');
    expect(results).toEqual(searchElements('en', 'iconoir heart', 'all', []));
    expect(results.slice(0, 2)).toEqual([
      'icon-iconoir-regular-heart',
      'icon-iconoir-solid-heart',
    ]);
    expect(results.every((kind) => kind.startsWith('icon-iconoir-'))).toBe(
      true,
    );
    expect(searchElements('en', 'heart', 'all')).toContain(
      'icon-feather-heart',
    );
    expect(searchElements('en', 'heart', 'iconoir-solid')).not.toContain(
      'icon-iconoir-regular-heart',
    );
    expect(searchElements('en', 'Bootstrap Icons heart', 'all')[0]).toBe(
      'icon-bi-heart',
    );
    expect(searchElements('en', 'icon-feather-heart', 'all')).toContain(
      'icon-feather-heart',
    );
  });
});
