import {
  locales,
  readTranslationPack,
  packByteLimit,
  type LocaleDefinition,
  type MessageKey,
} from '@koxora/i18n';
import type { PreferenceStorage } from './preferences';

export const languagePackKey = 'koxora.languages.v1';
const countLimit = 8;
const storageLimit = 1024 * 1024;
const base = locales.en.messages as Record<MessageKey, string>;
const builtIn = new Set(Object.keys(locales));
// Keep identity, external actions, recovery and the path back to Settings
// under the control of Studio even for a community-supplied language.
const destructive =
  /erase|purge|transfer|restore|trash|delete|overwrite|discard|replace|confirm|remove/i;
const reserved =
  /^(?:ai|source|panels|marketplace|packs|app|storage|updates|legal|license|opening|integration|confirmation|links|export|import)\.|^office\.(?:menu\.(?:file|help)$|settings|version|testVersion|windowTitle)|^nav\.workspace$|^preferences\.language$|^project\.(?:error|discard|recover|confirm|cancel)/;
export type PackFailure =
  'invalid' | 'duplicate' | 'storage' | 'limit' | 'changed';
export class PackError extends Error {
  constructor(public reason: PackFailure) {
    super(reason);
  }
}

export function parseLanguagePack(raw: string) {
  try {
    const pack = readTranslationPack(raw, 'studio', base);
    if (builtIn.has(pack.locale)) throw new PackError('duplicate');
    for (const key of Object.keys(pack.messages) as MessageKey[])
      if (reserved.test(key) || destructive.test(key))
        delete pack.messages[key];
    if (!Object.keys(pack.messages).length) throw new PackError('invalid');
    return pack;
  } catch (error) {
    if (error instanceof PackError) throw error;
    throw new PackError('invalid');
  }
}

/** Persist the whole validated collection before exposing any changed labels.
 * A stale tab must never overwrite an import or removal from a newer one. */
export function languagePackStore(
  registry: Record<string, LocaleDefinition>,
  storage: PreferenceStorage,
) {
  const files = new Map<string, string>();
  // Keep old custom dictionaries that a newly bundled language shadows.
  const inactive = new Set<string>();
  let snapshot: string | null = null;
  function restore() {
    try {
      snapshot = storage.getItem(languagePackKey);
      if (!snapshot || snapshot.length > storageLimit) return;
      const data: unknown = JSON.parse(snapshot);
      if (!Array.isArray(data) || data.length > countLimit) return;
      for (const entry of data) {
        if (typeof entry !== 'string') continue;
        try {
          const pack = parseLanguagePack(entry);
          if (Object.hasOwn(registry, pack.locale)) continue;
          registry[pack.locale] = pack;
          files.set(pack.locale, entry);
        } catch (error) {
          if (error instanceof PackError && error.reason === 'duplicate')
            inactive.add(entry);
        }
      }
    } catch {
      /* Local storage may be unavailable in private sessions. */
    }
  }
  function persist(next: string[]) {
    const data = JSON.stringify([...inactive, ...next]);
    if (
      next.length + inactive.size > countLimit ||
      new TextEncoder().encode(data).length > storageLimit
    )
      throw new PackError('limit');
    try {
      if (storage.getItem(languagePackKey) !== snapshot)
        throw new PackError('changed');
      storage.setItem(languagePackKey, data);
      snapshot = data;
    } catch (error) {
      if (error instanceof PackError) throw error;
      throw new PackError('storage');
    }
  }
  function install(raw: string) {
    const pack = parseLanguagePack(raw);
    if (Object.hasOwn(registry, pack.locale)) throw new PackError('duplicate');
    const entry = JSON.stringify(pack);
    persist([...files.values(), entry]);
    files.set(pack.locale, entry);
    registry[pack.locale] = pack;
    return pack.locale;
  }
  function remove(tag: string) {
    if (!files.has(tag)) throw new PackError('invalid');
    persist(
      [...files].filter(([key]) => key !== tag).map(([, value]) => value),
    );
    files.delete(tag);
    delete registry[tag];
  }
  return { restore, install, remove, list: () => [...files.keys()] };
}
export const languagePacks = languagePackStore(locales, {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
});
export async function readLanguageFile(file: File) {
  if (file.size > packByteLimit || !/\.json$/i.test(file.name))
    throw new PackError('invalid');
  return new TextDecoder('utf-8', { fatal: true }).decode(
    await file.arrayBuffer(),
  );
}
