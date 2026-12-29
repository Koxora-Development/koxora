import { deflateSync } from 'node:zlib';
import { expect, it, vi } from 'vitest';
import {
  createProject,
  crc32,
  MAX_VECTOR_BYTES,
  VECTOR_MEDIA_TYPE,
} from '@koxora/project';
import { DrawioImages, type DrawioArtworkDecoder } from './drawio-artwork';
import { DrawioBudget, drawioImageStyleLimit } from './drawio-source';
import { DrawioStyle } from './drawio-style';

const id = () => crypto.randomUUID();
const style = (value: string) =>
  new DrawioStyle('shape=image;image=' + value + ';');
function chunk(type: string, data = Buffer.alloc(0)) {
  const bytes = Buffer.alloc(data.length + 12);
  bytes.writeUInt32BE(data.length);
  bytes.write(type, 4);
  data.copy(bytes, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
  return bytes;
}
function png(width = 1, height = 1, extra: Buffer[] = [], filter = 0) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  const rows = Buffer.alloc(height * (width + 1));
  rows[0] = filter;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    ...extra,
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND'),
  ]);
}
const raster = (data: Buffer) => 'data:image/png,' + data.toString('base64');
const vector = (data: string) => 'data:image/svg+xml,' + btoa(data);
function setup(
  decode: DrawioArtworkDecoder = async (bytes) => ({
    bytes,
    mediaType: 'image/png',
  }),
) {
  const project = createProject('Test', id, '2026-12-01T00:00:00.000Z');
  const controller = new AbortController();
  const normalize = vi.fn(decode);
  const images = new DrawioImages(
    new DrawioBudget(controller.signal),
    normalize,
    project,
    id,
  );
  return { images, project, controller, normalize };
}

it('drops ancillary metadata before decoding pixels, keeps transparency and caches both spellings', async () => {
  const { images, project, normalize } = setup();
  const transparency = chunk('tRNS', Buffer.alloc(2));
  const clean = png(2, 1, [transparency]);
  const data = raster(
    png(2, 1, [transparency, chunk('tEXt', Buffer.from('mxfile\0private'))]),
  );
  const first = await images.read(style(data));
  expect(first?.ratio).toBe(2);
  expect(Buffer.from(normalize.mock.calls[0][0])).toEqual(clean);
  expect(await images.read(style(data.replace(',', ';base64,')))).toBe(first);
  expect(normalize).toHaveBeenCalledTimes(1);
  expect((await images.read(style(raster(clean))))?.asset).toBe(first?.asset);
  expect(project.assets).toHaveLength(1);
  expect(Object.keys(project.files)).toEqual([first?.asset.path]);
});

it('keeps malformed, ambiguous, remote and unsupported input out of the decoder', async () => {
  const { images, project, normalize } = setup();
  const valid = raster(png());
  const damaged = png();
  damaged[30] ^= 1;
  for (const raw of [
    'https://remote.invalid/file.png',
    'file:///example.png',
    'data:image/png,A===',
    'data:image/png,AB==',
    'data:image/gif;base64,AAAA',
    'data:image/gif,' + 'A'.repeat(90000),
    'data:image/jpeg;base64,' + 'A'.repeat(90000),
    'data:image/png,AAAA',
    raster(damaged),
    raster(png(1, 1, [], 5)),
    valid + ';image=' + valid,
    valid + ';shape=image',
  ]) {
    const item = style(raw);
    expect(await images.read(item)).toBeNull();
    expect(item.finish()).toContain('image');
  }
  expect(normalize).not.toHaveBeenCalled();
  expect(project.assets).toHaveLength(0);
});

it('counts distinct candidate sources across pages, including broken images', async () => {
  const { images } = setup();
  for (let i = 0; i < 64; i++)
    expect(await images.read(style(raster(Buffer.from([i]))))).toBeNull();
  expect(await images.read(style(raster(Buffer.from([1]))))).toBeNull();
  await expect(images.read(style(raster(png())))).rejects.toThrow('imageLimit');
});

it('caps cumulative decoded pixels before another bitmap is created', async () => {
  const { images, normalize } = setup();
  const large = style(raster(png(4096, 2048)));
  expect(await images.read(large)).toBeTruthy();
  expect(await images.read(large)).toBeTruthy();
  await expect(images.read(style(raster(png())))).rejects.toThrow('imageLimit');
  expect(normalize).toHaveBeenCalledTimes(1);
});

it('bounds repeated placements even if a single asset fits the input limits', async () => {
  const { images, normalize } = setup();
  const item = style(raster(png()));
  for (let i = 0; i < 256; i++) await images.read(item);
  await expect(images.read(item)).rejects.toThrow('imageLimit');
  expect(normalize).toHaveBeenCalledTimes(1);
});

it('counts placed vector parts and bounds SVG bytes separately from ordinary style fields', async () => {
  const { images, normalize } = setup(async () => ({
    mediaType: VECTOR_MEDIA_TYPE,
    bytes: new TextEncoder().encode(
      JSON.stringify({
        viewBox: [0, 0, 20, 20],
        parts: Array.from({ length: 256 }, () => ({
          tag: 'circle',
          attributes: { r: '1' },
        })),
      }),
    ),
  }));
  const item = style(vector('<svg/>'));
  for (let i = 0; i < 32; i++) await images.read(item);
  await expect(images.read(item)).rejects.toThrow('imageLimit');
  await expect(
    images.read(style(vector('x'.repeat(MAX_VECTOR_BYTES + 1)))),
  ).rejects.toThrow('imageLimit');
  expect(normalize).toHaveBeenCalledTimes(1);
  expect(() =>
    style('data:image/png,' + 'A'.repeat(drawioImageStyleLimit)),
  ).toThrow('limit');
  expect(() =>
    style(vector('x'.repeat(65000)) + ';custom=' + 'b'.repeat(65536)),
  ).toThrow('limit');
  expect(() => style('x'.repeat(65536))).toThrow('limit');
});

it('propagates cancellation during normalization without staging files', async () => {
  const { images, project, controller } = setup(async (bytes) => {
    controller.abort();
    return { mediaType: 'image/png', bytes };
  });
  await expect(images.read(style(raster(png())))).rejects.toMatchObject({
    name: 'AbortError',
  });
  expect(project.assets).toHaveLength(0);
  expect(project.files).toEqual({});
});
