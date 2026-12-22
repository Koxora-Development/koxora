import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  editorRoles,
  editorColors,
  paletteVariables,
  personalDefaults,
  presetDefaults,
  readPersonalPalette,
} from './interface-colors';
import {
  effectivePalette,
  installTheme,
  installedThemes,
  removeTheme,
  tunePreset,
  selectedTheme,
  themeName,
} from './palette-library';
import {
  interfacePalettes,
  readPreferences,
  type PaletteChoice,
} from './preferences';

const lake = { ...personalDefaults, name: 'Lake' };
const pine = { ...personalDefaults, name: 'Pine' };
const legacy: PaletteChoice = {
  palette: 'marketplace',
  marketplacePalette: lake,
};
function roundTrip(record: unknown) {
  return readPreferences({ getItem: () => JSON.stringify(record) });
}

describe('local themes', () => {
  it('keeps older downloads, local changes and the personal palette independent', () => {
    const personal = { ...pine, name: 'Personal' };
    const saved = roundTrip({
      ...installTheme(legacy, pine),
      customPalette: personal,
    });
    const [first, second] = installedThemes(saved);
    expect(first.current).toEqual(lake);
    expect(second.current).toEqual(pine);
    const changed = { ...pine, radius: 8 };
    const edited = roundTrip({
      ...saved,
      marketplacePalette: changed,
      installedThemes: [first, { ...second, current: changed }],
    });
    expect(installTheme(edited, pine).marketplacePalette).toEqual(changed);
    const active = roundTrip({ ...edited, ...removeTheme(edited, first) });
    expect(installedThemes(active)).toHaveLength(1);
    expect(effectivePalette(active)).toEqual(changed);
    const empty = roundTrip({
      ...active,
      ...removeTheme(active, installedThemes(active)[0]),
    });
    expect(installedThemes(empty)).toEqual([]);
    expect(empty.palette).toBe('classic');
    expect(empty.customPalette).toEqual(personal);
    expect(
      roundTrip({
        installedThemes: [{}, null, { original: lake, current: pine }],
      }).installedThemes,
    ).toBeUndefined();
  });

  it('edits each built-in palette independently, including its code colors', () => {
    for (const key of interfacePalettes) {
      if (key === 'custom') continue;
      const base = presetDefaults(key);
      const value = { ...base, dark: { editorKeyword: '#f4d293' }, radius: 8 };
      const tuned = roundTrip(tunePreset(legacy, key, value));
      expect(effectivePalette(tuned)).toEqual(value);
      expect(
        paletteVariables(key, effectivePalette(tuned), true)[
          '--design-editorKeyword'
        ],
      ).toBe('#f4d293');
      expect(
        paletteVariables(key, effectivePalette(tuned), false)[
          '--design-editorKeyword'
        ],
      ).toBeUndefined();
      expect(tunePreset(tuned, key, base).presetEdits).toBeUndefined();
    }
  });

  it('keeps all syntax readable and the canvas unchanged when only code colors change', () => {
    for (const dark of [true, false]) {
      const chosen = Object.fromEntries(
        editorRoles.map((role) => [role, '#777777']),
      );
      const value = { ...personalDefaults, [dark ? 'dark' : 'light']: chosen };
      const colors = editorColors(value, dark);
      for (const role of editorRoles) {
        if (role !== 'editorBackground')
          expect(
            contrastRatio(colors[role], colors.editorBackground),
          ).toBeGreaterThanOrEqual(4.5);
      }
      const vars = paletteVariables('custom', value, dark);
      for (const role of editorRoles) delete vars['--design-' + role];
      expect(vars).toEqual(paletteVariables('custom', personalDefaults, dark));
    }
    expect(
      readPersonalPalette({ ...lake, light: { editorText: 'url(test)' } }),
    ).toBeUndefined();
  });
});

it('keeps same-named downloads distinct after their local edits converge', () => {
  const revised = { ...lake, radius: 8 };
  const both = installTheme(legacy, revised);
  const [first, second] = installedThemes(both);
  const state = roundTrip({
    ...both,
    marketplacePalette: lake,
    installedThemes: [first, { ...second, current: lake }],
  });
  expect(selectedTheme(state)?.original).toEqual(revised);
  const all = installedThemes(state);
  expect(all.map((item) => themeName(all, item))).toEqual([
    'Lake · 1',
    'Lake · 2',
  ]);
  const removed = removeTheme(state, all[0]);
  expect(removed.palette).toBe('marketplace');
  expect(selectedTheme(removed)?.original).toEqual(revised);
});
