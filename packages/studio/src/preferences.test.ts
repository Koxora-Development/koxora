import { personalDefaults } from './interface-colors';
import { describe, expect, it } from 'vitest';
import {
  preferenceKey,
  interfacePalettes,
  guiScales,
  resolveGuiScale,
  readPreferences,
  savePreferenceChange,
  writePreferences,
} from './preferences';
describe('local guest preferences', () => {
  it('follows system language and appearance with missing, corrupt or blocked storage', () => {
    for (const raw of [
      null,
      '{',
      'null',
      '5',
      '[]',
      '{}',
      '{"locale":"__proto__","theme":"purple"}',
    ]) {
      expect(readPreferences({ getItem: () => raw })).toEqual({
        locale: 'system',
        theme: 'system',
        palette: 'classic' as const,
        guiScale: 100,
        accessibility: false,
        checkForUpdatesOnStartup: false,
      });
    }
    expect(
      readPreferences({
        getItem: () => {
          throw new Error('blocked');
        },
      }),
    ).toEqual({
      locale: 'system',
      theme: 'system',
      palette: 'classic' as const,
      guiScale: 100,
      accessibility: false,
      checkForUpdatesOnStartup: false,
    });
  });
  it('round-trips explicit preferences without touching document or unrelated data', () => {
    const storage = new Map([['project', 'User-authored content']]);
    const adapter = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
    };
    expect(
      writePreferences(adapter, {
        locale: 'de',
        theme: 'dark',
        palette: 'classic' as const,
        guiScale: 175,
        accessibility: true,
        checkForUpdatesOnStartup: false,
      }),
    ).toBe(true);
    expect(readPreferences(adapter)).toEqual({
      locale: 'de',
      theme: 'dark',
      palette: 'classic' as const,
      guiScale: 175,
      accessibility: true,
      checkForUpdatesOnStartup: false,
    });
    expect(storage.get('project')).toBe('User-authored content');
    expect(storage.size).toBe(2);
    expect(storage.has(preferenceKey)).toBe(true);
  });
  it('reports write failures for a localized session-only warning', () => {
    expect(
      writePreferences(
        {
          setItem: () => {
            throw new Error('quota');
          },
        },
        {
          locale: 'de',
          theme: 'dark',
          palette: 'classic' as const,
          guiScale: 175,
          accessibility: false,
          checkForUpdatesOnStartup: false,
        },
      ),
    ).toBe(false);
  });
});

describe('interface scale compatibility', () => {
  it('reads existing v1 preferences without rewriting them or losing locale/theme', () => {
    const original = JSON.stringify({ locale: 'de', theme: 'dark' });
    const keys: string[] = [];
    expect(
      readPreferences({
        getItem: (key) => {
          keys.push(key);
          return original;
        },
      }),
    ).toEqual({
      locale: 'de',
      theme: 'dark',
      palette: 'classic' as const,
      guiScale: 100,
      accessibility: false,
      checkForUpdatesOnStartup: false,
    });
    expect(keys).toEqual(['koxora.preferences.v1']);
  });
  it('preserves an explicitly saved light theme', () => {
    expect(readPreferences({ getItem: () => '{"theme":"light"}' }).theme).toBe(
      'light',
    );
  });
  it('rejects nonnumeric, fractional, nonfinite and out-of-range stored scales', () => {
    for (const value of [
      undefined,
      null,
      '150',
      '150%',
      true,
      [],
      {},
      0,
      -100,
      99,
      110,
      125.5,
      201,
      NaN,
      Infinity,
    ]) {
      expect(resolveGuiScale(value)).toBe(100);
      expect(
        readPreferences({
          getItem: () =>
            JSON.stringify({ locale: 'de', theme: 'dark', guiScale: value }),
        }),
      ).toEqual({
        locale: 'de',
        theme: 'dark',
        palette: 'classic' as const,
        guiScale: 100,
        accessibility: false,
        checkForUpdatesOnStartup: false,
      });
    }
  });
  it('restores each supported scale from local storage with no network or document changes', () => {
    const records = new Map([
      ['project', 'Keep document geometry and viewport unchanged'],
    ]);
    for (const guiScale of guiScales) {
      const explicit = {
        locale: 'de',
        theme: 'dark' as const,
        palette: 'classic' as const,
        guiScale,
        accessibility: false,
        checkForUpdatesOnStartup: false,
      };
      expect(
        writePreferences(
          { setItem: (key, value) => records.set(key, value) },
          explicit,
        ),
      ).toBe(true);
      // A fresh reader represents the next offline application launch.
      expect(
        readPreferences({ getItem: (key) => records.get(key) ?? null }),
      ).toEqual(explicit);
      expect(records.get('project')).toBe(
        'Keep document geometry and viewport unchanged',
      );
      expect([...records.keys()].sort()).toEqual(
        [preferenceKey, 'project'].sort(),
      );
    }
  });
});

it('preserves system preferences and negotiates registered languages in order', async () => {
  const { systemLocale } = await import('./preferences');
  expect(
    readPreferences({ getItem: () => '{"locale":"system","theme":"system"}' }),
  ).toEqual({
    locale: 'system',
    theme: 'system',
    palette: 'classic' as const,
    guiScale: 100,
    accessibility: false,
    checkForUpdatesOnStartup: false,
  });
  expect(systemLocale(['fr-FR', 'de-DE', 'en-US'])).toBe('fr');
  expect(systemLocale(['ja-JP', 'de-DE', 'en-US'])).toBe('de');
  expect(systemLocale(['en-GB', 'de-DE'])).toBe('en');
  expect(systemLocale(['ja-JP'])).toBe('en');
  expect(systemLocale([])).toBe('en');
  expect(systemLocale(['DE-AT'])).toBe('de');
  expect(readPreferences({ getItem: () => '{"locale":"en"}' }).locale).toBe(
    'en',
  );
  expect(readPreferences({ getItem: () => '{"theme":"light"}' }).locale).toBe(
    'system',
  );
});

describe('optional enhanced accessibility', () => {
  it('requires an explicit boolean opt-in and preserves existing preferences', () => {
    for (const accessibility of [
      undefined,
      null,
      false,
      'true',
      'false',
      1,
      0,
      [],
      {},
    ]) {
      expect(
        readPreferences({
          getItem: () =>
            JSON.stringify({
              locale: 'de',
              theme: 'dark',
              palette: 'classic' as const,
              guiScale: 200,
              accessibility,
            }),
        }),
      ).toEqual({
        locale: 'de',
        theme: 'dark',
        palette: 'classic' as const,
        guiScale: 200,
        accessibility: false,
        checkForUpdatesOnStartup: false,
      });
    }
  });

  it('remembers enabling and disabling across launches without changing project content', () => {
    const records = new Map([['project', 'Preserve diagram content']]);
    const storage = {
      getItem: (key: string) => records.get(key) ?? null,
      setItem: (key: string, value: string) => {
        records.set(key, value);
      },
    };
    for (const accessibility of [true, false]) {
      const preferences = {
        locale: 'system',
        theme: 'system' as const,
        palette: 'classic' as const,
        guiScale: 200 as const,
        accessibility,
        checkForUpdatesOnStartup: false,
      };
      expect(writePreferences(storage, preferences)).toBe(true);
      expect(readPreferences(storage)).toEqual(preferences);
      expect(records.get('project')).toBe('Preserve diagram content');
      expect(records.size).toBe(2);
    }
  });
});

it('checks for desktop updates at startup only after an explicit boolean opt-in', () => {
  for (const checkForUpdatesOnStartup of [
    undefined,
    'true',
    null,
    1,
    false,
    true,
  ]) {
    const raw = JSON.stringify({ locale: 'de', checkForUpdatesOnStartup });
    const preferences = readPreferences({ getItem: () => raw });
    expect(preferences.locale).toBe('de');
    expect(preferences.checkForUpdatesOnStartup).toBe(
      checkForUpdatesOnStartup === true,
    );
  }
});

describe('local interface palette', () => {
  it('round-trips the curated choices without affecting system preferences', () => {
    for (const palette of interfacePalettes) {
      let raw = '';
      const settings = {
        ...readPreferences({ getItem: () => null }),
        palette,
        ...(palette === 'custom' && { customPalette: personalDefaults }),
      };
      expect(
        writePreferences(
          {
            setItem: (_key, value) => {
              raw = value;
            },
          },
          settings,
        ),
      ).toBe(true);
      expect(readPreferences({ getItem: () => raw })).toEqual(settings);
    }
  });
  it('ignores unknown preset names and arbitrary styles without losing other settings', () => {
    for (const palette of [
      '__proto__',
      'constructor',
      'blue',
      'custom',
      'url(https://example.org)',
      null,
      ['amber'],
      { color: 'red' },
      4,
    ]) {
      const raw = JSON.stringify({
        locale: 'de',
        theme: 'dark',
        guiScale: 200,
        palette,
        accessibility: true,
      });
      expect(readPreferences({ getItem: () => raw })).toMatchObject({
        palette: 'classic',
        locale: 'de',
        theme: 'dark',
        guiScale: 200,
        accessibility: true,
      });
    }
  });
});

it('keeps new personal colours when another tab applies a Marketplace palette and refuses a stale change to the same fields', () => {
  const initial = readPreferences({ getItem: () => null });
  const other = {
    ...initial,
    customPalette: { ...personalDefaults, name: 'New' },
    theme: 'dark',
  };
  let raw = JSON.stringify(other);
  const storage = {
    getItem: () => raw,
    setItem: (_: string, value: string) => {
      raw = value;
    },
  };
  const change = {
    palette: 'marketplace' as const,
    marketplacePalette: { ...personalDefaults, name: 'Ice' },
  };
  expect(savePreferenceChange(storage, initial, change)).toBe(true);
  expect(JSON.parse(raw)).toEqual({ ...other, ...change });
  expect(savePreferenceChange(storage, initial, { palette: 'lagoon' })).toBe(
    false,
  );
  expect(JSON.parse(raw)).toEqual({ ...other, ...change });
});

it('recovers unreadable settings on the next explicit change without overwriting a repair from another tab', () => {
  let raw = '{';
  const storage = {
    getItem: () => raw,
    setItem: (_: string, value: string) => {
      raw = value;
    },
  };
  const previous = readPreferences(storage);
  expect(savePreferenceChange(storage, previous, { theme: 'dark' })).toBe(true);
  expect(readPreferences(storage).theme).toBe('dark');
  const saved = raw;
  let first = true;
  expect(
    savePreferenceChange(
      {
        ...storage,
        getItem: () => {
          if (first) {
            first = false;
            return '{';
          }
          return raw;
        },
      },
      previous,
      { theme: 'light' },
    ),
  ).toBe(false);
  expect(raw).toBe(saved);
});
