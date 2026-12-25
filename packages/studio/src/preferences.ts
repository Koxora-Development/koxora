import {
  readInstalledThemes,
  readPresetEdits,
  type PresetEdits,
  type InstalledTheme,
} from './palette-library';
import { readPersonalPalette, type PersonalPalette } from './interface-colors';
import { locales, preferredLocale } from '@koxora/i18n';
export const interfacePalettes = [
  'classic',
  'lagoon',
  'amber',
  'forest',
  'rose',
  'slate',
  'custom',
  'contrast',
] as const;
export type InterfacePalette =
  (typeof interfacePalettes)[number] | 'marketplace';
export function resolvePalette(value: unknown): InterfacePalette {
  return interfacePalettes.find((palette) => palette === value) ?? 'classic';
}
export type Theme = 'light' | 'dark' | 'system';
// Only an explicit choice activates a locally imported translation.
const bundledLocales = { ...locales };
export function systemLocale(languages: readonly string[]) {
  return preferredLocale(languages, bundledLocales);
}
export const guiScales = [100, 125, 150, 175, 200] as const;
export type GuiScale = (typeof guiScales)[number];
export function resolveGuiScale(value: unknown): GuiScale {
  return typeof value === 'number' && guiScales.some((scale) => scale === value)
    ? (value as GuiScale)
    : 100;
}
export interface PaletteChoice {
  palette: InterfacePalette;
  customPalette?: PersonalPalette;
  marketplacePalette?: PersonalPalette;
  marketplaceSource?: PersonalPalette;
  installedThemes?: InstalledTheme[];
  presetEdits?: PresetEdits;
}
export interface Preferences extends PaletteChoice {
  locale: string;
  theme: Theme;
  guiScale: GuiScale;
  accessibility: boolean;
  checkForUpdatesOnStartup: boolean;
}
export const preferenceKey = 'koxora.preferences.v1';
export interface PreferenceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export function readPreferences(
  storage: Pick<PreferenceStorage, 'getItem'>,
): Preferences {
  try {
    const value: unknown = JSON.parse(storage.getItem(preferenceKey) ?? 'null');
    if (typeof value === 'object' && value !== null) {
      const data = value as Record<string, unknown>;
      const customPalette = readPersonalPalette(data.customPalette);
      const marketplaceSource = readPersonalPalette(data.marketplaceSource);
      const marketplacePalette = readPersonalPalette(data.marketplacePalette);
      const installedThemes = readInstalledThemes(data.installedThemes);
      const presetEdits = readPresetEdits(data.presetEdits, interfacePalettes);
      const palette =
        data.palette === 'marketplace' && marketplacePalette
          ? 'marketplace'
          : resolvePalette(data.palette);
      return {
        locale:
          typeof data.locale === 'string' && Object.hasOwn(locales, data.locale)
            ? data.locale
            : 'system',
        theme:
          data.theme === 'light' || data.theme === 'dark'
            ? data.theme
            : 'system',
        palette: palette === 'custom' && !customPalette ? 'classic' : palette,
        ...(customPalette && { customPalette }),
        ...(marketplacePalette && { marketplacePalette }),
        ...(marketplaceSource && { marketplaceSource }),
        ...(installedThemes && { installedThemes }),
        ...(presetEdits && { presetEdits }),
        guiScale: resolveGuiScale(data.guiScale),
        accessibility: data.accessibility === true,
        checkForUpdatesOnStartup: data.checkForUpdatesOnStartup === true,
      };
    }
  } catch {
    /* Unavailable or corrupt storage must not prevent guest startup. */
  }
  return {
    locale: 'system',
    theme: 'system',
    palette: 'classic',
    guiScale: 100,
    accessibility: false,
    checkForUpdatesOnStartup: false,
  };
}
export function writePreferences(
  storage: Pick<PreferenceStorage, 'setItem'>,
  preferences: Preferences,
): boolean {
  try {
    storage.setItem(preferenceKey, JSON.stringify(preferences));
    return true;
  } catch {
    return false;
  }
}

/** Merge just the changed fields into the most recent stored preferences.
 * Another window may have saved a personal palette during a download.
 * Conflicting edits stay in this session, like other failed writes. */
export function savePreferenceChange(
  storage: PreferenceStorage,
  previous: Preferences,
  change: Partial<Preferences>,
): boolean {
  try {
    const raw = storage.getItem(preferenceKey);
    const latest = readPreferences({ getItem: () => raw });
    if (raw !== null) {
      let current: unknown;
      try {
        current = JSON.parse(raw);
      } catch {
        /* Recover an unreadable record on the next explicit change. */
      }
      if (!current || typeof current !== 'object' || Array.isArray(current))
        return (
          storage.getItem(preferenceKey) === raw &&
          writePreferences(storage, { ...previous, ...change })
        );
      for (const field of Object.keys(change) as (keyof Preferences)[]) {
        const value =
          field === 'locale' && 'locale' in current
            ? current.locale
            : latest[field];
        if (
          JSON.stringify(previous[field]) !== JSON.stringify(value) &&
          JSON.stringify(change[field]) !== JSON.stringify(value)
        )
          return false;
      }
      // A language installed by another tab may be unknown to this one.
      if ('locale' in current && typeof current.locale === 'string')
        latest.locale = current.locale;
    }
    return writePreferences(storage, { ...latest, ...change });
  } catch {
    return false;
  }
}
