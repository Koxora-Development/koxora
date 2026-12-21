import { describe, expect, it } from 'vitest';
import en from './locales/en.json';
import {
  defaultLocale,
  formatDate,
  locales,
  plural,
  preferredLocale,
  resolveLocale,
  translate,
  type MessageKey,
} from './index';
describe('translation contract', () => {
  it('uses English by default and rejects invalid locale identifiers', () => {
    expect(defaultLocale).toBe('en');
    for (const value of [null, 'ja', '__proto__', 'constructor', 42])
      expect(resolveLocale(value)).toBe('en');
  });
  it('requires complete, nonempty translations and matching interpolation parameters', () => {
    for (const locale of Object.values(locales)) {
      const extra = Object.keys(locale.messages).filter(
        (key) => !Object.hasOwn(en, key),
      );
      for (const key of extra) {
        expect(key).toMatch(/^demo\.items\.(zero|two|few|many)$/);
        expect(locale.messages[key as MessageKey]).toContain('{count}');
      }
      for (const key of Object.keys(en) as MessageKey[]) {
        expect(locale.messages[key]?.trim().length).toBeGreaterThan(0);
        expect(locale.messages[key]?.match(/\{\w+\}/g)?.sort() ?? []).toEqual(
          en[key].match(/\{\w+\}/g)?.sort() ?? [],
        );
      }
    }
  });
  it('falls back to English and detects absent English keys', () => {
    const registry = { ...locales, de: { ...locales.de, messages: {} } };
    expect(translate('de', 'hero.title', {}, registry)).toBe(en['hero.title']);
    expect(() => translate('en', 'nonexistent' as MessageKey)).toThrow(
      'Missing English',
    );
  });
  it('adds a locale through resource and registry metadata alone, including direction', () => {
    const registry = {
      ...locales,
      ar: {
        label: 'العربية',
        direction: 'rtl' as const,
        messages: { 'nav.workspace': 'مساحة العمل' },
      },
    };
    expect(resolveLocale('ar', registry)).toBe('ar');
    expect(translate('ar', 'nav.workspace', {}, registry)).toBe('مساحة العمل');
    expect(translate('ar', 'app.name', {}, registry)).toBe('Koxora');
    expect(registry.ar.direction).toBe('rtl');
  });
  it('matches variants, script tags and extensions without losing the language order', () => {
    const registry = {
      ...locales,
      'pt-BR': locales.en,
      pt: locales.en,
      'zh-Hant': locales.en,
    };
    expect(preferredLocale(['PT-br-u-nu-latn', 'de'], registry)).toBe('pt-BR');
    expect(preferredLocale(['pt-PT', 'de'], registry)).toBe('pt');
    expect(preferredLocale(['zh-Hant-HK'], registry)).toBe('zh-Hant');
    expect(preferredLocale(['invalid_tag', 'zh-Hans', 'de-AT'], registry)).toBe(
      'de',
    );
    expect(preferredLocale(['__proto__', 'constructor', 'ja'], registry)).toBe(
      'en',
    );
  });
  it('matches built-in regional variants in system preference order', () => {
    for (const [language, expected] of [
      ['es-MX', 'es'],
      ['fr-CA', 'fr'],
      ['it-IT', 'it'],
      ['pt-BR', 'pt-BR'],
      ['nl-BE', 'nl'],
      ['pl-PL', 'pl'],
      ['tr-TR', 'tr'],
      ['sv-SE', 'sv'],
      ['cs-CZ', 'cs'],
      ['ro-RO', 'ro'],
      ['ro-MD', 'ro'],
      ['uk-UA', 'uk'],
      ['uk-Cyrl-UA', 'uk'],
    ])
      expect(preferredLocale([language, 'de'])).toBe(expected);
    expect(preferredLocale(['pt-PT', 'de'])).toBe('de');
  });
  it('handles Czech and Swedish quantities', () => {
    expect(plural('cs', 'demo.items', 1)).toBe('1 položka');
    expect(plural('cs', 'demo.items', 2)).toBe('2 položky');
    expect(plural('cs', 'demo.items', 5)).toBe('5 položek');
    expect(plural('sv', 'demo.items', 2)).toBe('2 objekt');
  });
  it('handles Romanian quantities with and without the preposition', () => {
    expect(plural('ro', 'demo.items', 0)).toBe('0 elemente');
    expect(plural('ro', 'demo.items', 1)).toBe('1 element');
    expect(plural('ro', 'demo.items', 2)).toBe('2 elemente');
    expect(plural('ro', 'demo.items', 20)).toBe('20 de elemente');
    expect(plural('ro', 'demo.items', 101)).toBe('101 elemente');
  });
  it('uses all four Ukrainian plural categories', () => {
    expect(plural('uk', 'demo.items', 1)).toBe('1 елемент');
    expect(plural('uk', 'demo.items', 2)).toBe('2 елементи');
    expect(plural('uk', 'demo.items', 11)).toBe('11 елементів');
    expect(plural('uk', 'demo.items', 21)).toBe('21 елемент');
    expect(plural('uk', 'demo.items', 1.5)).toBe('1,5 елемента');
  });
  it('uses the Polish quantity forms in the shipped catalog', () => {
    expect(plural('pl', 'demo.items', 1)).toBe('1 element');
    expect(plural('pl', 'demo.items', 2)).toBe('2 elementy');
    expect(plural('pl', 'demo.items', 5)).toBe('5 elementów');
    expect(plural('pl', 'demo.items', 12)).toBe('12 elementów');
    expect(plural('pl', 'demo.items', 22)).toBe('22 elementy');
    expect(plural('pl', 'demo.items', 1.5)).toBe('1,5 elementu');
  });
  it('formats plurals, interpolation, numbers and dates through locale rules', () => {
    expect(plural('en', 'demo.items', 1)).toBe('1 item');
    expect(plural('de', 'demo.items', 2)).toBe('2 Einträge');
    expect(plural('de', 'demo.items', 1000)).toBe('1.000 Einträge');
    expect(formatDate('en', new Date('2026-01-02T00:00:00Z'))).toBe(
      'Jan 2, 2026',
    );
    expect(formatDate('de', new Date('2026-01-02T00:00:00Z'))).toBe(
      '02.01.2026',
    );
    expect(() => translate('en', 'demo.items.one')).toThrow(
      'Missing interpolation',
    );
  });
});
