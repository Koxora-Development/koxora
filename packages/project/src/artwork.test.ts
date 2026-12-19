import { deflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import {
  ARTWORK_FEATURE,
  ARTWORK_KEY,
  createProject,
  DEFAULT_LIMITS,
  exportProject,
  importProject,
  readArtwork,
  sha256,
  synchronizeIndexes,
  validatePngPixels,
  VECTOR_MEDIA_TYPE,
} from './index';
import { crc32, readZip, writeZip } from './zip';

const encoder = new TextEncoder();
const path = (d: string) =>
  readArtwork(
    VECTOR_MEDIA_TYPE,
    encoder.encode(
      JSON.stringify({
        viewBox: [0, 0, 20, 20],
        parts: [{ tag: 'path', attributes: { d } }],
      }),
    ),
  );

it.each([
  'M0 0 L1',
  'M0 0 L1 5 c2',
  'M0 0 1 1 2',
  'M0 0L1 2 3Z',
  'M0 0 L1 2 V',
  'M0 0 C0 1 2 3 4z',
  'M0 0 T1',
  'M0 0 s1 2 3',
  'M0 0 A1 1 45 2 0 1 1',
  'M0 0 A1 1 45 1 0 2',
  'M0 0, L1 2',
  'M0 0 L1,,2',
  'M0 0 H10 Z2',
])('rejects malformed or incomplete SVG path %s', (d) => {
  expect(() => path(d)).toThrow(/attribute/);
});

it.each([
  'M0 0H10V5z',
  'm1.5.5 2-3 4,5Z',
  'M0,0 a1 2 45 012 -2',
  'M1 1 c2 3 4 5 6 7 S1 2 3 4 Q3 2 1 2 T2 4z',
])('accepts complete SVG path %s', (d) => {
  expect(path(d).type).toBe('vector');
});

function chunk(type: string, data = new Uint8Array()) {
  const bytes = new Uint8Array(12 + data.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  bytes.set(encoder.encode(type), 4);
  bytes.set(data, 8);
  view.setUint32(bytes.length - 4, crc32(bytes.subarray(4, -4)));
  return bytes;
}
const signature = [137, 80, 78, 71, 13, 10, 26, 10];
const header = chunk(
  'IHDR',
  Uint8Array.of(0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0),
);
const end = chunk('IEND');
const pixels = new Uint8Array(deflateSync(Uint8Array.of(0, 24, 178, 200)));
const middle = chunk('IDAT', pixels);
const png = (...chunks: Uint8Array[]) =>
  new Uint8Array([...signature, ...header, ...chunks.flatMap((c) => [...c])]);

it('checks every PNG chunk CRC, including ancillary data and the end marker', () => {
  const metadata = chunk('tEXt', Uint8Array.of(65, 0, 66));
  const parts = [metadata, middle, end];
  expect(readArtwork('image/png', png(...parts)).type).toBe('png');
  for (const part of parts) {
    part[part.length - 1] ^= 1;
    expect(() => readArtwork('image/png', png(...parts))).toThrow(/pngChunk/);
    part[part.length - 1] ^= 1;
  }
});

it('requires a complete contiguous PNG data stream and a final empty IEND', async () => {
  const first = chunk('IDAT', pixels.slice(0, 1));
  const second = chunk('IDAT', pixels.slice(1));
  await validatePngPixels(png(first, second, end));
  for (const invalid of [
    png(end),
    png(middle),
    png(chunk('IDAT'), end),
    png(first, end),
    png(chunk('IDAT', new Uint8Array(16)), end),
    png(first, chunk('tEXt'), second, end),
    png(middle, chunk('IEND', Uint8Array.of(1))),
    png(middle, end, end),
    png(middle, end).slice(0, -1),
    png(header, middle, end),
  ])
    expect(() => readArtwork('image/png', invalid)).toThrow(/png/);
});

it('rejects invalid filters, truncated scanlines and expansion beyond the declared image', async () => {
  for (const row of [[7, 0, 1, 2], [0, 1], new Array(65536).fill(0)]) {
    const data = chunk(
      'IDAT',
      new Uint8Array(deflateSync(Uint8Array.from(row))),
    );
    await expect(validatePngPixels(png(data, end))).rejects.toThrow(
      /pngScanline/,
    );
  }
});

it('guards PNG decode failures even with correct CRCs and archive hashes, while retaining opaque files', async () => {
  const bad = pixels.slice();
  bad[bad.length - 1] ^= 1;
  const bytes = png(chunk('IDAT', bad), end);
  const hash = await sha256(bytes);
  const id = () => crypto.randomUUID();
  const project = createProject('Example', id, '2026-12-10T00:00:00.000Z');
  const asset = {
    id: id(),
    mediaType: 'image/png',
    path: 'assets/' + hash,
    size: bytes.length,
    sha256: hash,
    extensions: {},
  };
  project.assets.push(asset);
  project.files[asset.path] = bytes;
  project.manifest.requiredFeatures.push(ARTWORK_FEATURE);
  const doc = project.documents[0];
  const page = doc.pages[0];
  page.nodes.push({
    id: id(),
    kind: 'rectangle',
    layerId: page.layers[0].id,
    geometry: { x: 1, y: 1, width: 10, height: 10, rotation: 0 },
    content: {},
    metadata: {},
    assetIds: [asset.id],
    dataBindings: [],
    extensions: {},
  });
  const indexed = synchronizeIndexes(project);
  const archive = await exportProject(indexed);
  expect((await importProject(archive)).files[asset.path]).toEqual(bytes);

  page.nodes[0].extensions[ARTWORK_KEY] = { version: 1 };
  await expect(exportProject(indexed)).rejects.toThrow(/pngData/);

  const files = await readZip(archive, DEFAULT_LIMITS);
  const docPath = 'documents/' + doc.id + '.json';
  files[docPath] = encoder.encode(JSON.stringify(doc));
  const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json']));
  manifest.resources[docPath].sha256 = await sha256(files[docPath]);
  manifest.resources[docPath].size = files[docPath].length;
  files['manifest.json'] = encoder.encode(JSON.stringify(manifest));
  await expect(importProject(writeZip(files, DEFAULT_LIMITS))).rejects.toThrow(
    /pngData/,
  );
});
