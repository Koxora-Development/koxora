import { expect, it } from 'vitest';
import { searchText } from './search-text';

it('matches dotted and dotless Turkish I in the chosen locale', () => {
  expect(searchText('tr', 'İstanbul')).toBe('istanbul');
  expect(searchText('tr', 'İşlemci')).toBe('islemci');
  expect(searchText('tr', 'IŞIK')).toBe('ısık');
  expect(searchText('fr', 'Élément')).toBe('element');
  expect(searchText('en', 'INPUT')).toBe('input');
});
