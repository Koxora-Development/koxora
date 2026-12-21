import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { importProject } from '@koxora/project';
import {
  downloadOffer,
  fetchCatalog,
  parseAppearance,
  parseCatalog,
  previewImage,
  sameLanguage,
} from './marketplace';
import snapshot from '../../../tests/assets/marketplace/catalog.json';

afterEach(() => vi.unstubAllGlobals());

it('opens an updated catalog without sending credentials, paths or referrers', async () => {
  const item = {
    ...snapshot.items[0],
    id: 'extra',
    title: 'New project template',
  };
  const fetch = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        schema: 1,
        publishers: snapshot.publishers,
        items: [item],
      }),
    ),
  );
  vi.stubGlobal('fetch', fetch);
  const data = await fetchCatalog(new AbortController().signal);
  expect(data).toEqual({
    items: [{ ...item, publisher: snapshot.publishers[0] }],
  });
  expect(fetch).toHaveBeenCalledWith(
    'https://koxora.app/marketplace/studio-0.4.json',
    expect.objectContaining({
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      mode: 'cors',
    }),
  );
});
it('allows localized template variants within the catalog limit', () => {
  const items = Array.from({ length: 192 }, (_, index) => ({
    ...snapshot.items[0],
    id: 'template-' + Math.floor(index / 2),
    locale: index % 2 ? 'ro' : 'uk',
  }));
  expect(parseCatalog({ ...snapshot, items })).toHaveLength(192);
  expect(() =>
    parseCatalog({
      ...snapshot,
      items: [...items, { ...items[0], id: 'another-template' }],
    }),
  ).toThrow('Invalid Marketplace data');
});
it('rejects unknown catalogs, duplicate keys, URL paths, and incorrect file formats', () => {
  const first = snapshot.items[0];

  for (const items of [
    [first, first],
    [{ ...first, kind: 'plugin' }],
    [{ ...first, file: '../test.template.koxora' }],
    [{ ...first, file: 'x.json' }],
    [
      {
        ...first,
        preview: { ...first.preview, file: 'https://example.org/a.png' },
      },
    ],
    [{ ...first, sha256: 'bad' }],
    [{ ...first, bytes: 999999999 }],
    [{ ...first, locale: '_' }],
  ]) {
    expect(() =>
      parseCatalog({ schema: 1, publishers: snapshot.publishers, items }),
    ).toThrow();
  }
  expect(() => parseCatalog({ ...snapshot, schema: 2 })).toThrow();
});
it('fails closed on unavailable, modified or oversized downloads', async () => {
  const project = parseCatalog(snapshot)[0];
  for (const response of [
    new Response(null, { status: 404 }),
    new Response(new Uint8Array(project.bytes)),
    new Response(new Uint8Array(project.bytes + 1), {
      headers: { 'Content-Length': '2' },
    }),
  ]) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
    await expect(downloadOffer(project)).rejects.toThrow();
  }
});
for (const item of parseCatalog(snapshot)) {
  it('checks the image and the workbook for ' + item.file, async () => {
    const fetch = vi
      .fn()
      .mockImplementation(
        async (url: string) =>
          new Response(
            readFileSync(
              'tests/assets/marketplace/' +
                new URL(url).pathname.split('/').pop(),
            ),
          ),
      );
    vi.stubGlobal('fetch', fetch);
    const file = await downloadOffer(item);
    if (item.kind !== 'project' || file.kind !== 'project')
      throw new Error('Expected a project');
    const project = await importProject(file.bytes);
    const page = project.documents[0].pages[0];
    expect(page.nodes).toHaveLength(5);
    expect(page.connections).toHaveLength(4);
    expect(project.datasets).toHaveLength(0);
    expect(project.assets).toHaveLength(0);
    expect(
      await previewImage(item.preview, new AbortController().signal),
    ).toMatch(/^data:image\/png;base64,/);
  });
}
it('accepts only a bounded palette and rejects downloaded colors that differ from the preview', async () => {
  const preview = {
    version: 1,
    name: 'Ice',
    accent: '#006acc',
    surface: '#76d2fc',
    brightness: 50,
    contrast: 60,
  };
  for (const value of [
    { css: 'background:black' },
    { contrast: -1 },
    { accent: 'url(bad)' },
    { name: '\u202e' },
  ])
    expect(() => parseAppearance({ ...preview, ...value })).toThrow();
  const body = JSON.stringify({ ...preview, accent: '#111111' });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body)));
  const offer = parseCatalog({
    schema: 1,
    publishers: snapshot.publishers,
    items: [
      {
        kind: 'appearance',
        id: 'ice',
        publisher: 'koxora',
        file: 'ice.appearance.json',
        preview,
        bytes: body.length,
        sha256: createHash('sha256').update(body).digest('hex'),
      },
    ],
  })[0];
  await expect(downloadOffer(offer)).rejects.toThrow();
});
it('matches a language pack to its exact catalog locale and message count', async () => {
  const body = readFileSync('docs/examples/language-pack.fr-CA.json');
  const item = {
    kind: 'language',
    id: 'fr-ca',
    publisher: 'koxora',
    file: 'fr-CA.json',
    locale: 'fr-CA',
    preview: 'Nouveau projet',
    count: 6,
    bytes: body.length,
    sha256: createHash('sha256').update(body).digest('hex'),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(() => new Response(body)),
  );
  const get = (patch: object) =>
    downloadOffer(
      parseCatalog({
        schema: 1,
        publishers: snapshot.publishers,
        items: [{ ...item, ...patch }],
      })[0],
    );
  await expect(get({})).resolves.toMatchObject({
    kind: 'language',
    pack: { locale: 'fr-CA' },
  });
  const offer = parseCatalog({
    schema: 1,
    publishers: snapshot.publishers,
    items: [item],
  })[0];
  if (offer.kind !== 'language') throw new Error('Expected language');
  const dictionary = JSON.parse(body.toString('utf8'));
  expect(await sameLanguage(offer, dictionary)).toBe(true);
  dictionary.messages['project.create'] = 'Autre projet';
  expect(await sameLanguage(offer, dictionary)).toBe(false);
  for (const patch of [{ locale: 'nl-BE' }, { count: 4 }, { preview: 'other' }])
    await expect(get(patch)).rejects.toThrow();
});

it('reserves the official mark for Koxora and accepts only catalog-assigned identities', () => {
  const first = snapshot.items[0];
  const author = { id: 'independent', name: 'Example', status: 'verified' };
  const item = { ...first, publisher: author.id };
  for (const [publishers, items] of [
    [[author], [first]],
    [[author, author], [item]],
    [[{ ...author, status: 'official' }], [item]],
    [[{ ...author, name: 'Koxora' }], [item]],
    [[{ ...author, status: 'anything' }], [item]],
    [[author], [{ ...item, official: true }]],
    [[author], [{ ...item, verified: true }]],
    [[author], [{ ...item, badge: 'official' }]],
  ]) {
    expect(() => parseCatalog({ schema: 1, publishers, items })).toThrow();
  }
  for (const status of ['community', 'verified']) {
    expect(
      parseCatalog({
        schema: 1,
        publishers: [{ ...author, status }],
        items: [item],
      })[0].publisher.status,
    ).toBe(status);
  }
});
