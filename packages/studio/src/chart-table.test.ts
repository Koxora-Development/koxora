import { expect, it } from 'vitest';
import { pieShares } from './data-chart-svg';

it('distinguishes tiny pie slices from zero and a full disk in legends and tables', () => {
  expect(pieShares([{ share: 1 - 1e-8 }, { share: 1e-8 }], 'en')).toEqual([
    '> 99.9%',
    '< 0.1%',
  ]);
  expect(pieShares([{ share: 1 }], 'en')).toEqual(['100%']);
});
