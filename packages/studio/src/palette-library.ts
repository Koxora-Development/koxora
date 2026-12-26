import { readReceipt, type Receipt } from './marketplace-revisions';
import {
  readPersonalPalette,
  presetDefaults,
  type PersonalPalette,
} from './interface-colors';
import type { InterfacePalette, PaletteChoice } from './preferences';

export type Preset = Exclude<InterfacePalette, 'marketplace' | 'custom'>;
export type PresetEdits = Partial<Record<Preset, PersonalPalette>>;
export type InstalledTheme = {
  source?: Receipt;
  original: PersonalPalette;
  current: PersonalPalette;
};

export function samePalette(a?: PersonalPalette, b?: PersonalPalette) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function readPresetEdits(
  input: unknown,
  keys: readonly InterfacePalette[],
) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return;
  const edits: PresetEdits = {};
  for (const key of keys) {
    if (key === 'custom' || key === 'marketplace') continue;
    const value = readPersonalPalette((input as Record<string, unknown>)[key]);
    if (value) edits[key] = value;
  }
  return Object.keys(edits).length ? edits : undefined;
}

export function readInstalledThemes(input: unknown) {
  if (!Array.isArray(input)) return;
  const themes: InstalledTheme[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    const original = readPersonalPalette(item?.original);
    const current = readPersonalPalette(item?.current);
    if (!original?.name || !current || original.name !== current.name) continue;
    const key = JSON.stringify(original);
    if (seen.has(key)) continue;
    seen.add(key);
    const source = readReceipt(item.source);
    themes.push({
      original,
      current,
      ...(source?.key.endsWith('/und') && { source }),
    });
  }
  return themes.length ? themes : undefined;
}

// A 0.4.0 profile has only the last applied download. Keep it selectable
// and use it as its own reset point until another theme is installed.
export function installedThemes(saved: PaletteChoice): InstalledTheme[] {
  const list = saved.installedThemes ?? [];
  const legacy = saved.marketplacePalette;
  if (legacy && !list.some((item) => samePalette(item.current, legacy)))
    return [...list, { original: legacy, current: legacy }];
  return list;
}

// Equal names or edited colors cannot identify a downloaded version.
export function selectedTheme(saved: PaletteChoice) {
  const list = installedThemes(saved);
  return (
    list.find(
      (item) =>
        samePalette(item.original, saved.marketplaceSource) &&
        samePalette(item.current, saved.marketplacePalette),
    ) ??
    list.find((item) => samePalette(item.current, saved.marketplacePalette))
  );
}

export function themeName(list: InstalledTheme[], theme: InstalledTheme) {
  const name = theme.original.name;
  const matches = list.filter((item) => item.original.name === name);
  if (matches.length < 2) return name;
  return (
    name +
    ' · ' +
    (matches.findIndex((item) => samePalette(item.original, theme.original)) +
      1)
  );
}

export function installTheme(
  saved: PaletteChoice,
  original: PersonalPalette,
  source?: Receipt,
): PaletteChoice {
  const list = installedThemes(saved);
  const known = list.find((item) => samePalette(item.original, original));
  const current = known?.current ?? original;
  return {
    palette: 'marketplace',
    marketplacePalette: current,
    marketplaceSource: original,
    installedThemes: known
      ? list
      : [...list, { original, current, ...(source && { source }) }],
  };
}

export function removeTheme(
  saved: PaletteChoice,
  theme: InstalledTheme,
): PaletteChoice {
  const kept = installedThemes(saved).filter(
    (item) => !samePalette(item.original, theme.original),
  );
  const removingSelected = samePalette(
    selectedTheme(saved)?.original,
    theme.original,
  );
  return {
    palette:
      removingSelected && saved.palette === 'marketplace'
        ? 'classic'
        : saved.palette,
    marketplaceSource: removingSelected
      ? kept[0]?.original
      : saved.marketplaceSource,
    marketplacePalette: removingSelected
      ? kept[0]?.current
      : saved.marketplacePalette,
    installedThemes: kept.length ? kept : undefined,
  };
}

export function effectivePalette(choice: PaletteChoice) {
  const { palette } = choice;
  if (palette === 'custom') return choice.customPalette;
  if (palette === 'marketplace') return choice.marketplacePalette;
  return choice.presetEdits?.[palette];
}

export function tunePreset(
  saved: PaletteChoice,
  palette: Preset,
  value: PersonalPalette,
): PaletteChoice {
  const edits = { ...saved.presetEdits };
  if (samePalette(value, presetDefaults(palette))) delete edits[palette];
  else edits[palette] = value;
  return {
    palette,
    presetEdits: Object.keys(edits).length ? edits : undefined,
  };
}
