import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  interfaceColors,
  overrideRoles,
  paletteVariables,
  type PersonalPalette,
  personalDefaults,
  readPersonalPalette,
  resolvedPalette,
} from './interface-colors';
import { htmlViewerColors } from './html-viewer-colors';
import { parseAppearance } from './marketplace';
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
      { radius: -1 },
      { radius: 13 },
      { radius: 2.5 },
      { radius: '5px' },
      { radius: null },
      { light: [] },
      { dark: null },
      { dark: '#331122' },
      { light: { grid: '#fff' } },
      { dark: { surface: 'transparent' } },
      { light: { panel: 'url(https://invalid.test)' } },
      { dark: { primary: '#12345678' } },
      { light: { canvas: 'var(--ink)' } },
      { dark: { ink: '#123456; color:red' } },
      { dark: { line: 42 } },
      { light: { '--design-ink': '#123456' } },
      { light: JSON.parse('{"__proto__":"#123456"}') },
    ]) {
      const customPalette = { ...personalDefaults, ...invalid };
      expect(readPersonalPalette(customPalette)).toBeUndefined();
      expect(
        paletteVariables('custom', customPalette as PersonalPalette, true),
      ).toEqual(paletteVariables('custom', personalDefaults, true));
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

describe('per-mode appearance colors', () => {
  const design = {
    ...personalDefaults,
    name: 'Arctic',
    light: {
      surface: '#FCFBFF',
      panel: '#F0F5F9',
      ink: '#18202B',
      muted: '#3B4756',
      line: '#596877',
      accent: '#714296',
      primary: '#275CAC',
      canvas: '#FAFAFC',
      grid: '#62758A',
    },
    dark: {
      surface: '#111820',
      panel: '#19212B',
      ink: '#F1F4F7',
      muted: '#A2B0C7',
      line: '#8793A2',
      accent: '#8FC3FF',
      primary: '#64D6C1',
      canvas: '#0D1117',
      grid: '#71839A',
    },
  };
  it('keeps six-field files, marketplace validation and the original CSS fallbacks', () => {
    const legacy = { ...personalDefaults, name: 'Arctic' };
    expect(readPersonalPalette(legacy)).toEqual(legacy);
    expect(parseAppearance(legacy)).toEqual(legacy);
    expect(parseAppearance(design)).toEqual(design);
    expect(parseAppearance({ ...legacy, radius: 0 })).toEqual({
      ...legacy,
      radius: 0,
    });
    const light = {
      '--design-surface': '#edeff3',
      '--design-surface-muted': '#e0e2e6',
      '--design-ink': '#0c0d10',
      '--design-muted': '#434959',
      '--design-line': '#848587',
      '--design-accent': '#4f3f9f',
      '--design-accent-soft': '#ddddee',
      '--design-cyan': '#505080',
      '--design-primary': '#4f3f9f',
      '--design-primary-ink': '#ffffff',
    };
    expect(paletteVariables('custom', legacy, false)).toEqual(light);
    expect(
      paletteVariables(
        'custom',
        { ...legacy, light: {}, dark: design.dark },
        false,
      ),
    ).toEqual(light);
    expect(paletteVariables('marketplace', legacy, false)).toEqual(light);
    expect(paletteVariables('contrast', undefined, true)).toMatchObject({
      '--design-surface': '#000000',
      '--design-ink': '#ffffff',
      '--design-accent': '#ffed62',
    });
    expect(paletteVariables('contrast', design, true)).toMatchObject({
      '--design-canvas': design.dark.canvas,
      '--design-grid': design.dark.grid,
    });
    expect(resolvedPalette(legacy, true)).toMatchObject({
      surface: '#14161b',
      panel: '#212328',
      canvas: '#1c1e23',
      grid: '#575373',
    });
  });

  it('preserves readable values in both modes and exposes only selected CSS variables', () => {
    for (const radius of [0, 5, 12]) {
      const palette = { ...design, radius };
      expect(readPersonalPalette(palette)).toEqual(palette);
      for (const dark of [false, true]) {
        const selected = dark ? design.dark : design.light;
        const vars = paletteVariables('custom', palette, dark);
        expect(paletteVariables('marketplace', palette, dark)).toEqual(vars);
        expect(resolvedPalette(palette, dark)).toEqual(selected);
        for (const role of overrideRoles)
          expect(
            vars['--design-' + (role === 'panel' ? 'surface-muted' : role)],
          ).toBe(selected[role]);
        expect(vars['--design-radius']).toBe(radius + 'px');
      }
    }
    const partial = { ...personalDefaults, dark: { grid: '#B3BAFF' } };
    expect(paletteVariables('custom', partial, true)).toEqual({
      ...paletteVariables('custom', personalDefaults, true),
      '--design-grid': '#B3BAFF',
    });
    expect(paletteVariables('custom', partial, false)).toEqual(
      paletteVariables('custom', personalDefaults, false),
    );
  });

  it('only uses custom viewer colors when the HTML design is chosen explicitly', () => {
    expect(
      htmlViewerColors({
        palette: 'marketplace',
        dark: true,
        personal: design,
      }),
    ).toEqual(
      htmlViewerColors({ palette: 'custom', dark: true, personal: design }),
    );
    expect(
      htmlViewerColors({ palette: 'classic', dark: false, personal: design }),
    ).toEqual(htmlViewerColors());
    expect(
      htmlViewerColors({ palette: 'custom', dark: true, personal: design }),
    ).toEqual({
      background: design.dark.panel,
      surface: design.dark.surface,
      ink: design.dark.ink,
      muted: design.dark.muted,
      line: design.dark.line,
      accent: design.dark.accent,
    });
  });

  it('repairs unreadable combinations without changing the saved values', () => {
    for (const dark of [true, false])
      for (const contrast of [0, 50, 100])
        for (const seed of [
          '#FFFFFF',
          '#000000',
          '#787878',
          '#FE003A',
          '#2FF4C0',
        ]) {
          const chosen = Object.fromEntries(
            overrideRoles.map((key) => [key, seed]),
          );
          const palette = {
            ...personalDefaults,
            contrast,
            light: chosen,
            dark: chosen,
          };
          const colors = interfaceColors(palette, dark);
          const resolved = resolvedPalette(palette, dark);
          const minimum = contrast === 100 ? 7 : 4.5;
          for (const background of [
            colors.surface,
            colors['surface-muted'],
            colors['accent-soft'],
            resolved.canvas,
          ]) {
            for (const foreground of [
              colors.ink,
              colors.muted,
              colors.accent,
              colors.cyan,
              colors.primary,
            ])
              expect(
                contrastRatio(foreground, background),
              ).toBeGreaterThanOrEqual(minimum);
            expect(
              contrastRatio(colors.line, background),
            ).toBeGreaterThanOrEqual(3);
          }
          expect(
            contrastRatio(colors.primary, colors['primary-ink']),
          ).toBeGreaterThanOrEqual(minimum);
          expect(
            contrastRatio(resolved.grid, resolved.canvas),
          ).toBeGreaterThanOrEqual(3);
          for (const key of overrideRoles) expect(chosen[key]).toBe(seed);
        }
  });
});
