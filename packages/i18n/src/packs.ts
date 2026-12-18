import { createCatalog, type CatalogLocale } from './catalog';

export const packByteLimit = 192 * 1024;
const invalid = () => {
  throw new Error('Invalid translation pack');
};
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const plain = (value: unknown, max: number): value is string =>
  typeof value === 'string' &&
  value.length <= max &&
  !!value.trim() &&
  !/[\p{Cc}\p{Cs}\p{Bidi_Control}]/u.test(value.replace(/\n/g, '')) &&
  !/<\/?[a-z][^>]*>/i.test(value);
const tokens = (text: string) =>
  (text.match(/\{\w+\}/g) ?? []).sort().join(' ');

export interface TranslationPack<
  Key extends string,
> extends CatalogLocale<Key> {
  version: 1;
  namespace: string;
  locale: string;
}

/** Only the host supplies the namespace and English contract. No code, URLs
 * or file paths are loaded from a dictionary. */
export function readTranslationPack<Key extends string>(
  raw: string,
  namespace: string,
  base: Record<Key, string>,
): TranslationPack<Key> {
  if (
    raw.length > packByteLimit ||
    new TextEncoder().encode(raw).length > packByteLimit
  )
    return invalid();
  const data: unknown = JSON.parse(raw);
  if (
    !object(data) ||
    data.version !== 1 ||
    data.namespace !== namespace ||
    Object.keys(data).length !== 6 ||
    typeof data.locale !== 'string' ||
    !/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(data.locale) ||
    data.locale.length > 35 ||
    new Intl.Locale(data.locale).baseName !== data.locale ||
    !plain(data.label, 60) ||
    /[\n\u2028\u2029]/.test(data.label) ||
    (data.direction !== 'ltr' && data.direction !== 'rtl') ||
    !object(data.messages)
  )
    return invalid();
  const entries = Object.entries(data.messages);
  if (!entries.length || entries.length > 2048) return invalid();
  const messages: Partial<Record<Key, string>> = {};
  for (const [key, value] of entries) {
    if (
      !Object.hasOwn(base, key) ||
      Object.hasOwn(Object.prototype, key) ||
      key === 'prototype' ||
      !plain(value, 2048) ||
      /[{}]/.test(value.replace(/\{\w+\}/g, '')) ||
      tokens(base[key as Key]) !== tokens(value)
    )
      return invalid();
    messages[key as Key] = value;
  }
  return {
    version: 1,
    namespace,
    locale: data.locale,
    label: data.label,
    direction: data.direction,
    messages,
  };
}

/** Add-ons have isolated keys and an English baseline. Never register them
 * globally, even when they use the same locale and key as Studio. */
export function createAddonCatalog<Key extends string>(
  id: string,
  english: Record<Key, string>,
  files: readonly string[],
) {
  if (
    !/^[a-z][a-z0-9-]{0,62}(?:\.[a-z][a-z0-9-]{0,62})+$/.test(id) ||
    id.length > 128 ||
    files.length > 64
  )
    return invalid();
  const registry: Record<string, CatalogLocale<Key>> = {
    en: { label: 'English', direction: 'ltr', messages: english },
  };
  for (const raw of files) {
    const pack = readTranslationPack(raw, 'addon.' + id, english);
    if (Object.hasOwn(registry, pack.locale)) return invalid();
    registry[pack.locale] = pack;
  }
  return createCatalog({
    defaultLocale: 'en',
    base: english,
    locales: registry,
  });
}
