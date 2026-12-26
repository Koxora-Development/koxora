import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { importProject } from '@koxora/project';
import {
  downloadOffer,
  fetchCatalog,
  parseAppearance,
  parseAppearanceFile,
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
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValue(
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

const basic = {
  version: 1,
  name: 'Frost',
  accent: '#006acc',
  surface: '#76d2fc',
  brightness: 50,
  contrast: 60,
};
const detailed = {
  ...basic,
  radius: 0,
  light: { grid: '#3a5772', canvas: '#f5f8fc' },
  dark: { canvas: '#161d35', panel: '#202738' },
};
function appearance(file: string, preview: object, content = preview) {
  const data = JSON.stringify(content);
  return {
    file,
    preview,
    bytes: Buffer.byteLength(data),
    sha256: createHash('sha256').update(data).digest('hex'),
  };
}
const original = {
  ...appearance('frost-1.appearance.json', basic),
  kind: 'appearance',
  publisher: 'koxora',
  id: 'frost',
};
const enhanced = appearance('frost-2.appearance.json', detailed);
const paletteOffer = (row: object) =>
  parseCatalog({ ...snapshot, items: [row] })[0];

it('keeps strict appearance JSON consistent across local files, verified downloads and catalog previews', async () => {
  const valid = { ...detailed, name: 'Frost "2.0" {1E2}', radius: 2 };
  const raw = JSON.stringify(valid);
  expect(parseAppearanceFile(raw)).toEqual(valid);
  for (const malformed of [
    raw.replace('"radius":2', '"radius":0,"radius":2'),
    raw.replace('"grid":', '"grid":"#ffffff", "\\u0067rid" :'),
    ...['2.0', '2e0', '2E+0', '2.0000000000000001'].map((token) =>
      raw.replace('"radius":2', '"radius":' + token),
    ),
    JSON.stringify({ ...valid, dark: {} }),
    JSON.stringify({ ...valid, light: {} }),
    raw.padEnd(2049),
  ]) {
    expect(() => parseAppearanceFile(malformed)).toThrow(
      'Invalid Marketplace data',
    );
  }

  const duplicate = JSON.stringify(detailed).replace(
    '"radius":0',
    '"radius":10,"radius":0',
  );
  const extension = {
    ...enhanced,
    bytes: Buffer.byteLength(duplicate),
    sha256: createHash('sha256').update(duplicate).digest('hex'),
  };
  const row = { ...original, enhanced: extension };
  const catalog = JSON.stringify({ ...snapshot, items: [row] });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(duplicate))
    .mockResolvedValueOnce(
      new Response(catalog.replace('"radius":0', '"radius":0.0')),
    )
    .mockResolvedValueOnce(
      new Response(catalog.replace('"radius":0', '"radius":2,"radius":0')),
    );
  vi.stubGlobal('fetch', fetch);
  await expect(downloadOffer(paletteOffer(row))).rejects.toThrow(
    'Invalid Marketplace data',
  );
  for (let i = 0; i < 2; i++)
    await expect(fetchCatalog(new AbortController().signal)).rejects.toThrow(
      'Invalid Marketplace data',
    );
});

it('keeps the original appearance available and only fetches the preferred verified file', async () => {
  const legacy = paletteOffer(original);
  const reordered = {
    ...detailed,
    light: { canvas: detailed.light.canvas, grid: detailed.light.grid },
  };
  const extension = appearance(enhanced.file, detailed, reordered);
  const updated = paletteOffer({ ...original, enhanced: extension });
  expect(legacy).toMatchObject({ file: original.file, preview: basic });
  expect(updated).toMatchObject({
    file: enhanced.file,
    preview: detailed,
    publisher: legacy.publisher,
    id: legacy.id,
  });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify(reordered)));
  vi.stubGlobal('fetch', fetch);
  await expect(downloadOffer(updated)).resolves.toEqual({
    kind: 'appearance',
    appearance: detailed,
  });
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    'https://koxora.app/marketplace/' + enhanced.file,
    expect.anything(),
  );
  fetch.mockResolvedValueOnce(new Response(JSON.stringify(basic)));
  await expect(downloadOffer(legacy)).resolves.toEqual({
    kind: 'appearance',
    appearance: basic,
  });
});

it('rejects invalid appearance upgrades and does not fall back after a failed download', async () => {
  for (const patch of [
    { preview: detailed },
    { file: '../legacy.appearance.json' },
    { enhanced: null },
    { enhanced: { ...enhanced, publisher: 'koxora' } },
    { enhanced: { ...enhanced, file: original.file } },
    { enhanced: { ...enhanced, file: '../x.appearance.json' } },
    { enhanced: { ...enhanced, sha256: 'unverified' } },
    { enhanced: { ...enhanced, bytes: 2049 } },
    ...[
      { version: 2 },
      { name: 'Changed' },
      { surface: '#0099ab' },
      { accent: '#ff00ee' },
      { brightness: 49 },
      { contrast: 1 },
      { dark: { ink: 'url(file)' } },
      { light: { unknown: '#123456' } },
      { radius: 13 },
      { css: 'background:red' },
    ].map((changes) => ({
      enhanced: { ...enhanced, preview: { ...detailed, ...changes } },
    })),
  ]) {
    expect(() => paletteOffer({ ...original, enhanced, ...patch })).toThrow(
      'Invalid Marketplace data',
    );
  }
  const modified = { ...detailed, radius: 1 };
  const fetch = vi
    .fn()
    .mockImplementation(async () => new Response(JSON.stringify(modified)));
  vi.stubGlobal('fetch', fetch);
  for (const upgrade of [
    enhanced,
    appearance(enhanced.file, detailed, modified),
  ]) {
    const offer = paletteOffer({ ...original, enhanced: upgrade });
    await expect(downloadOffer(offer)).rejects.toThrow(
      'Invalid Marketplace data',
    );
  }
  expect(fetch).toHaveBeenCalledTimes(2);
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
  await expect(
    get({ label: JSON.parse(body.toString('utf8')).label }),
  ).resolves.toMatchObject({ kind: 'language' });
  for (const patch of [
    { label: 'Mismatch' },
    { locale: 'nl-BE' },
    { count: 4 },
    { preview: 'other' },
  ])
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

const revision = {
  revision: 1,
  minimumStudio: '0.5.0',
  changes: 'Added a switch',
  license: 'NOASSERTION',
  credits: 'Koxora',
};
function nextCatalog(count: number) {
  return {
    schema: 2,
    sourceRevision: 'f'.repeat(40),
    publishers: snapshot.publishers,
    items: Array.from({ length: count }, (_, index) => ({
      ...snapshot.items[0],
      id: 'campus-' + index,
      release: revision,
    })),
  };
}

it('opens larger feeds with a fixed source, item count and independent decoded byte limits', async () => {
  for (const n of [181, 192, 193, 194, 384, 385]) {
    const json = JSON.stringify(nextCatalog(n));
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(json.padEnd(512 * 1024, ' ')));
    vi.stubGlobal('fetch', fetch);
    const result = fetchCatalog(new AbortController().signal);
    if (n === 385) await expect(result).rejects.toThrow();
    else {
      const { items } = await result;
      expect(items).toHaveLength(n);
      expect(items[n - 1].release).toEqual({
        ...revision,
        sourceRevision: 'f'.repeat(40),
      });
    }
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe(
      'https://koxora.app/marketplace/studio-0.5.json',
    );
  }
  for (const size of [96 * 1024, 96 * 1024 + 1]) {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 410 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify(snapshot).padEnd(size, ' ')),
      );
    vi.stubGlobal('fetch', fetch);
    const result = fetchCatalog(new AbortController().signal);
    if (size === 96 * 1024) await expect(result).resolves.toBeDefined();
    else await expect(result).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(2);
  }
});
it('rejects invalid or incomplete feeds without downgrading the request', async () => {
  const feed = nextCatalog(1);
  const row = feed.items[0];
  for (const response of [
    new Response(JSON.stringify(feed).padEnd(512 * 1024 + 1, ' ')),
    new Response('', { status: 500 }),
    new Response(JSON.stringify(feed), { status: 206 }),
    ...[
      { ...feed, sourceRevision: 'main' },
      { ...feed, items: [row, row] },
      {
        ...feed,
        items: [{ ...row, file: 'https://example.org/a.template.koxora' }],
      },
      ...[
        { revision: 0 },
        { revision: 1.5 },
        { revision: 1000000 },
        { changes: '\u202edownload' },
        { license: 'https://example.net' },
        { minimumStudio: '0.6.0' },
        { credits: 'a'.repeat(241) },
        { sourceRevision: 'head' },
      ].map((patch) => ({
        ...feed,
        items: [{ ...row, release: { ...revision, ...patch } }],
      })),
    ].map((data) => new Response(JSON.stringify(data))),
  ]) {
    const fetch = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetch);
    await expect(fetchCatalog(new AbortController().signal)).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  }
});
