import { readReceipt, type Receipt } from './marketplace-revisions';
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
  storage: PreferenceStorage & { removeItem?: (key: string) => void },
) {
  const files = new Map<string, string>();
  // Keep old custom dictionaries that a newly bundled language shadows.
  const inactive = new Set<string>();
  let snapshot: string | null = null;
  let generation = 0;
  type RecordEntry = {
    current: Receipt;
    previous?: { source: Receipt; raw: string };
  };
  const keyFor = (tag: string) => 'koxora.languages.release.v1.' + tag;
  function revision(tag: string): RecordEntry | undefined {
    try {
      const raw = storage.getItem(keyFor(tag));
      const active = files.get(tag);
      if (!active || !raw || raw.length > packByteLimit * 8 + 4096) return;
      const records = JSON.parse(raw);
      if (!Array.isArray(records) || records.length > 2) return;
      const data = records.find((entry) => entry?.active === active)?.record;
      const current = readReceipt(data?.current);
      if (!current || !current.key.endsWith('/' + tag)) return;
      const source = readReceipt(data?.previous?.source);
      if (
        source &&
        current.key === source.key &&
        typeof data.previous.raw === 'string' &&
        data.previous.raw.length <= packByteLimit
      )
        return { current, previous: { source, raw: data.previous.raw } };
      return { current };
    } catch {
      return;
    }
  }
  function commit(
    tag: string,
    next: string[],
    record?: RecordEntry,
    entry?: string,
  ) {
    const key = keyFor(tag);
    const collection = serialize(next);
    try {
      if (storage.getItem(languagePackKey) !== snapshot)
        throw new PackError('changed');
      const old = storage.getItem(key);
      const prior = revision(tag);
      const saved = record ? [{ active: entry, record }] : [];
      // Both records survive interruption on either side of the collection
      // write. On open, only the byte-identical active dictionary can match.
      const staged = prior
        ? [...saved, { active: files.get(tag), record: prior }]
        : saved;
      const data = JSON.stringify(staged);
      if (record || old) storage.setItem(key, data);
      try {
        if (storage.getItem(languagePackKey) !== snapshot)
          throw new PackError('changed');
        storage.setItem(languagePackKey, collection);
        snapshot = collection;
      } catch (error) {
        if (
          storage.getItem(languagePackKey) === snapshot &&
          storage.getItem(key) === data
        ) {
          if (old === null && storage.removeItem) storage.removeItem(key);
          else storage.setItem(key, old ?? '');
        }
        throw error;
      }
      if (prior || old) {
        try {
          if (
            storage.getItem(key) === data &&
            storage.getItem(languagePackKey) === snapshot
          ) {
            if (!record && storage.removeItem) storage.removeItem(key);
            else storage.setItem(key, record ? JSON.stringify(saved) : '');
          }
        } catch {
          /* The staged record remains usable. */
        }
      }
    } catch (error) {
      if (error instanceof PackError) throw error;
      throw new PackError('storage');
    }
    generation++;
  }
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
  function serialize(next: string[]) {
    const data = JSON.stringify([...inactive, ...next]);
    if (
      next.length + inactive.size > countLimit ||
      new TextEncoder().encode(data).length > storageLimit
    )
      throw new PackError('limit');
    return data;
  }
  function install(raw: string, source?: Receipt) {
    const pack = parseLanguagePack(raw);
    if (Object.hasOwn(registry, pack.locale)) throw new PackError('duplicate');
    const entry = JSON.stringify(pack);
    commit(
      pack.locale,
      [...files.values(), entry],
      source ? { current: source } : undefined,
      entry,
    );
    files.set(pack.locale, entry);
    registry[pack.locale] = pack;
    return pack.locale;
  }
  function replace(tag: string, raw: string, expected: Receipt, next: Receipt) {
    const prior = files.get(tag);
    const current = revision(tag)?.current;
    const pack = parseLanguagePack(raw);
    if (
      !prior ||
      !current ||
      current.key !== expected.key ||
      current.sha256 !== expected.sha256 ||
      current.revision !== expected.revision ||
      next.key !== current.key ||
      next.sha256 === current.sha256 ||
      pack.locale !== tag
    )
      throw new PackError('changed');
    const entry = JSON.stringify(pack);
    commit(
      tag,
      [...files].map(([key, value]) => (key === tag ? entry : value)),
      { current: next, previous: { source: current, raw: prior } },
      entry,
    );
    files.set(tag, entry);
    registry[tag] = pack;
  }
  function remove(tag: string) {
    if (!files.has(tag)) throw new PackError('invalid');
    commit(
      tag,
      [...files].filter(([key]) => key !== tag).map(([, value]) => value),
    );
    files.delete(tag);
    delete registry[tag];
  }
  return {
    restore,
    install,
    remove,
    replace,
    revision,
    generation: () => generation,
    list: () => [...files.keys()],
  };
}
export const languagePacks = languagePackStore(locales, {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: (key) => localStorage.removeItem(key),
});
export async function readLanguageFile(file: File) {
  if (file.size > packByteLimit || !/\.json$/i.test(file.name))
    throw new PackError('invalid');
  return new TextDecoder('utf-8', { fatal: true }).decode(
    await file.arrayBuffer(),
  );
}
