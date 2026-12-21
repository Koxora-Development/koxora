import { expect, it } from 'vitest';
import { contrastRatio, personalDefaults } from './interface-colors';
import { htmlViewerColors } from './html-viewer-colors';
import { interfacePalettes } from './preferences';

it('keeps every HTML preset readable on panels, the page and table headers', () => {
  for (const palette of [...interfacePalettes, 'marketplace'] as const) {
    for (const dark of [false, true]) {
      for (const accent of ['#000000', '#ffffff', '#38cd6a']) {
        const personal = {
          ...personalDefaults,
          name: 'Private palette',
          accent,
          surface: accent,
          contrast: 0,
        };
        const colors = htmlViewerColors({ palette, dark, personal });
        for (const color of Object.values(colors))
          expect(color).toMatch(/^#[a-f0-9]{6}$/i);
        for (const background of [colors.surface, colors.background]) {
          for (const ink of [colors.ink, colors.muted, colors.accent]) {
            expect(
              contrastRatio(ink, background),
              palette + ' ' + ink + ' on ' + background,
            ).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    }
  }
});

it('keeps invalid palette data and names out of exported CSS', () => {
  for (const palette of ['custom', 'marketplace'] as const) {
    const personal = {
      ...personalDefaults,
      name: '</style>',
      surface: 'url(https://example.org)',
    };
    expect(htmlViewerColors({ palette, dark: false, personal })).toEqual(
      htmlViewerColors(),
    );
  }
});
