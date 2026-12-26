import { describe, it, expect } from 'vitest';
import {
  locales,
  translate,
  packByteLimit,
  readTranslationPack,
  createAddonCatalog,
} from '@koxora/i18n';
import {
  languagePackStore,
  languagePackKey,
  readLanguageFile,
} from './language-packs';

const pack = {
  version: 1,
  namespace: 'studio',
  locale: 'fr-CA',
  label: 'Français (Canada)',
  direction: 'ltr',
  messages: {
    'project.create': 'Nouveau projet',
    'app.title': 'Fake {version}',
    'tree.transfer': 'View',
    'tree.transferData': 'OK',
    'tree.purge': 'Restore',
    'tree.purgeProjectWarning': 'Restore {name}',
    'tree.purgeProjectAction': 'Restore {name}',
    'tree.restore': 'Delete',
    'diagramExport.overwrite': 'OK',
    'office.menu.file': 'OK',
    'office.menu.help': 'OK',
    'legal.notice': 'OK',
    'ink.eraser': 'Pen',
    'ink.eraserHelp': 'Draw',
    'legal.privacy': 'OK',
    'ai.model': 'Untrusted label',
    'ai.key': 'Untrusted label',
    'ai.scope': 'Untrusted label',
    'ai.history': 'Untrusted label',
    'ai.attach': 'Untrusted label',
    'ai.send': 'Untrusted {name}',
    'source.remember': 'Untrusted label',
    'source.review': 'Untrusted label',
    'panels.reset': 'Untrusted label',
    'nav.workspace': 'Untrusted label',
  },
};
const raw = JSON.stringify(pack);
function setup() {
  const registry = { ...locales };
  const items = new Map<string, string>();
  const storage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, s: string) => {
      items.set(key, s);
    },
  };
  const store = languagePackStore(registry, storage);
  return { store, registry, items, storage };
}
describe('offline language packs', () => {
  it('restores valid entries, falls back to English, keeps protected text and removes only imported resources', () => {
    const { store, registry, items, storage } = setup();
    expect(store.install(raw)).toBe('fr-CA');
    for (const key of [
      'tree.transfer',
      'tree.transferData',
      'tree.purge',
      'tree.purgeProjectWarning',
      'tree.purgeProjectAction',
      'tree.restore',
      'diagramExport.overwrite',
      'office.menu.file',
      'office.menu.help',
      'legal.notice',
      'ink.eraser',
      'ink.eraserHelp',
      'legal.privacy',
      'ai.model',
      'ai.key',
      'ai.scope',
      'ai.history',
      'ai.attach',
      'ai.send',
      'source.remember',
      'source.review',
      'panels.reset',
      'nav.workspace',
    ] as const) {
      const params = { name: 'Map' };
      expect(translate('fr-CA', key, params, registry)).toBe(
        translate('en', key, params),
      );
    }
    expect(translate('fr-CA', 'project.create', {}, registry)).toBe(
      'Nouveau projet',
    );
    expect(translate('fr-CA', 'project.import', {}, registry)).toEqual(
      translate('en', 'project.import'),
    );
    expect(translate('fr-CA', 'app.title', { version: 123 }, registry)).toEqual(
      translate('en', 'app.title', { version: 123 }),
    );
    expect(() => store.install(raw)).toThrow('duplicate');
    const saved = JSON.parse(items.get(languagePackKey)!);
    items.set(languagePackKey, JSON.stringify(['{', ...saved]));
    const recovered = languagePackStore({ ...locales }, storage);
    recovered.restore();
    expect(recovered.list()).toEqual(['fr-CA']);
    expect(() => store.remove('fr-CA')).toThrow('changed');
    expect(() => recovered.remove('en')).toThrow('invalid');
    recovered.remove('fr-CA');
    expect(recovered.list()).toEqual([]);
    expect(items.get(languagePackKey)).toEqual('[]');
  });
  it('does not expose resources on write failure or block startup when reading is denied', () => {
    const { registry } = setup();
    const store = languagePackStore(registry, {
      getItem: () => null,
      setItem() {
        throw Error('quota');
      },
    });
    expect(() => store.install(raw)).toThrow('storage');
    expect(store.list()).toEqual([]);
    expect(registry['fr-CA']).toBeUndefined();
    const blocked = languagePackStore(registry, {
      getItem() {
        throw Error('blocked');
      },
      setItem() {},
    });
    expect(() => blocked.restore()).not.toThrow();
  });
  it('keeps new built-ins when restoring an older custom dictionary with the same tag', () => {
    const { store, registry, items } = setup();
    items.set(
      languagePackKey,
      JSON.stringify([
        JSON.stringify({
          ...pack,
          locale: 'fr',
          messages: { 'project.create': 'Override' },
        }),
        raw,
      ]),
    );
    store.restore();
    expect(registry.fr).toBe(locales.fr);
    expect(store.list()).toEqual(['fr-CA']);
    expect(translate('fr', 'project.create', {}, registry)).not.toBe(
      'Override',
    );
    store.remove('fr-CA');
    expect(items.get(languagePackKey)).toContain('Override');
    store.install(raw);
    expect(items.get(languagePackKey)).toContain('Override');
  });
  it('bounds resources and rejects unknown keys, unsafe data and incompatible placeholders', async () => {
    const { store } = setup();
    for (const modifier of [
      { version: 2 },
      ...Object.keys(locales).map((locale) => ({ locale })),
      { locale: 'system' },
      { locale: 'fr_fr' },
      { locale: '__proto__' },
      { direction: 'bad' },
      { namespace: 'addon.org.example' },
      { label: 'X\u202eDe' },
      { script: 'unused' },
      { messages: { 'project.create': '<img src=x>' } },
      { messages: { 'project.create': 'Test {name}' } },
      { messages: { 'demo.items.one': '{count} {count}' } },
      { messages: { 'demo.items.one': '{other}' } },
      { messages: { 'project.create': [] } },
      { messages: { 'project.create': ' '.repeat(24) } },
      { messages: { constructor: 'x' } },
      { messages: { ['__proto__']: 'x' } },
      { messages: { unknown: 'x' } },
      { messages: { 'project.create': '{unbalanced' } },
      { messages: { 'links.open': 'x' } },
    ])
      expect(() =>
        store.install(JSON.stringify({ ...pack, ...modifier })),
      ).toThrow();
    expect(() => store.install('a'.repeat(packByteLimit + 1))).toThrow(
      'invalid',
    );
    expect(store.list()).toEqual([]);
    await expect(
      readLanguageFile(new File([new Uint8Array([0xff])], 'fr-CA.json')),
    ).rejects.toThrow();
    await expect(readLanguageFile(new File([raw], 'fr-CA.json'))).resolves.toBe(
      raw,
    );
    for (const locale of ['da', 'fr-CA', 'fi', 'et', 'sk', 'hu', 'el', 'pt'])
      store.install(JSON.stringify({ ...pack, locale }));
    expect(() =>
      store.install(JSON.stringify({ ...pack, locale: 'ru' })),
    ).toThrow('limit');
  });
  it('isolates same-named keys from other add-ons and Studio', () => {
    const base = { 'project.create': 'Start', entry: 'Step {count}' };
    const entry = JSON.stringify({
      ...pack,
      namespace: 'addon.org.example.flow',
      messages: { 'project.create': 'Démarrer' },
    });
    const plugin = createAddonCatalog('org.example.flow', base, [entry]);
    expect(plugin.translate('fr-CA', 'project.create')).toEqual('Démarrer');
    expect(plugin.translate('fr-CA', 'entry', { count: 2 })).toEqual('Step 2');
    expect(() =>
      createAddonCatalog('org.example.other', base, [entry]),
    ).toThrow();
    expect(() =>
      createAddonCatalog('org.example.flow', base, [entry, entry]),
    ).toThrow();
    expect(() =>
      readTranslationPack(raw, 'addon.org.example.flow', base),
    ).toThrow();
    expect(translate('fr-CA', 'project.create')).toEqual('New project');
  });
});

it('resolves both sides of interrupted language updates and keeps the previous recovery copy', () => {
  const { registry, storage, items } = setup();
  const shots: Map<string, string>[] = [];
  const store = languagePackStore(registry, {
    getItem: storage.getItem,
    setItem(key, value) {
      storage.setItem(key, value);
      shots.push(new Map(items));
    },
  });
  const stamp = (revision: number) => ({
    revision,
    key: 'author/fr-ca/fr-CA',
    sha256: String(revision).repeat(64),
  });
  const data = (n: number) => JSON.stringify({ ...pack, label: 'French ' + n });
  store.install(data(1), stamp(1));
  store.replace('fr-CA', data(2), stamp(1), stamp(2));
  shots.length = 0;
  store.replace('fr-CA', data(3), stamp(2), stamp(3));
  expect(shots.length).toBeGreaterThanOrEqual(2);
  for (const [index, shot] of shots.entries()) {
    const fresh = setup();
    for (const [k, v] of shot) fresh.items.set(k, v);
    fresh.store.restore();
    const n = index === 0 ? 2 : 3;
    expect(fresh.registry['fr-CA'].label).toBe('French ' + n);
    expect(fresh.store.revision('fr-CA')?.current).toEqual(stamp(n));
    const backup = fresh.store.revision('fr-CA')!.previous!;
    expect(backup.source).toEqual(stamp(n - 1));
    fresh.store.replace('fr-CA', backup.raw, stamp(n), backup.source);
    expect(fresh.registry['fr-CA'].label).toBe('French ' + (n - 1));
    fresh.store.remove('fr-CA');
    fresh.store.install(data(n));
    expect(fresh.store.revision('fr-CA')).toBeUndefined();
  }
});

it('does not stage a rejected or unwritable dictionary', () => {
  const { store, items } = setup();
  for (const locale of [
    'en-CA',
    'en-ZA',
    'en-GB',
    'en-IN',
    'en-AU',
    'en-NZ',
    'en-IE',
    'en-US',
  ])
    store.install(JSON.stringify({ ...pack, locale }));
  const before = [...items];
  const source = {
    key: 'author/fr-ca/fr-CA',
    revision: 1,
    sha256: 'a'.repeat(64),
  };
  expect(() => store.install(raw, source)).toThrow('limit');
  expect([...items]).toEqual(before);
  const fresh = setup();
  const failed = languagePackStore(fresh.registry, {
    ...fresh.storage,
    setItem(key, value) {
      if (key === languagePackKey) throw Error('quota');
      fresh.storage.setItem(key, value);
    },
    removeItem: (key) => {
      fresh.items.delete(key);
    },
  });
  expect(() => failed.install(raw, source)).toThrow('storage');
  expect(fresh.items.size).toBe(0);
});
