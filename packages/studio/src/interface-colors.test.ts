import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  interfaceColors,
  personalDefaults,
  readPersonalPalette,
} from './interface-colors';
import { readPreferences } from './preferences';

describe('personal appearance', () => {
  it('only accepts local, bounded values and falls back without losing unrelated preferences', () => {
    for (const invalid of [
      { version: 2 },
      { name: 'a'.repeat(41) },
      { accent: 'url(https://invalid.test)' },
      { surface: 'var(--ink)' },
      { accent: '#ffeeddff' },
      { brightness: 1.5 },
      { brightness: 101 },
      { contrast: -1 },
      { contrast: '60' },
    ]) {
      const customPalette = { ...personalDefaults, ...invalid };
      expect(readPersonalPalette(customPalette)).toBeUndefined();
      const raw = JSON.stringify({
        locale: 'de',
        theme: 'dark',
        palette: 'custom',
        customPalette,
      });
      const result = readPreferences({ getItem: () => raw });
      expect(result).toMatchObject({
        locale: 'de',
        theme: 'dark',
        palette: 'classic',
      });
      expect(result.customPalette).toBeUndefined();
    }
    expect(
      readPersonalPalette({
        ...personalDefaults,
        name: '  Andes ',
        css: 'color:red',
      }),
    ).toEqual({ ...personalDefaults, name: 'Andes' });
  });
  it('keeps visible text and focus legible at the extremes of both sliders', () => {
    const samples = [
      '#000000',
      '#ffffff',
      '#ffff00',
      '#00ff00',
      '#ff0000',
      '#0000ff',
      '#888888',
    ];
    for (const dark of [false, true])
      for (const brightness of [0, 100])
        for (const contrast of [0, 100])
          for (const accent of samples)
            for (const surface of samples) {
              const colors = interfaceColors(
                { ...personalDefaults, accent, surface, brightness, contrast },
                dark,
              );
              for (const fg of [
                colors.ink,
                colors.muted,
                colors.accent,
                colors.cyan,
              ])
                for (const bg of [
                  colors.surface,
                  colors['surface-muted'],
                  colors['accent-soft'],
                ])
                  expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
              expect(
                contrastRatio(colors.primary, colors['primary-ink']),
              ).toBeGreaterThanOrEqual(4.5);
            }
  });
});
