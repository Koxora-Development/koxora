import {
  check,
  DEFAULT_LIMITS,
  parseJson,
  record,
  ProjectError,
} from './validation';
import { crc32 } from './zip';

export const ARTWORK_FEATURE = 'local-artwork-v1';
export const ARTWORK_KEY = 'org.koxora.artwork';
/** On assets created by Studio only. Existing files reused by an import keep their original ownership. */
export const MANAGED_ARTWORK_KEY = 'org.koxora.managed-artwork';
export const VECTOR_MEDIA_TYPE = 'application/vnd.koxora.vector+json';
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_VECTOR_BYTES = 128 * 1024;

export interface VectorPart {
  tag: string;
  attributes: Record<string, string>;
}
export interface VectorArtwork {
  type: 'vector';
  viewBox: number[];
  parts: VectorPart[];
}
export type Artwork =
  VectorArtwork | { type: 'png'; width: number; height: number };

export function checkImageSize(width: number, height: number) {
  check(
    Number.isInteger(width) &&
      Number.isInteger(height) &&
      width > 0 &&
      height > 0 &&
      width <= 4096 &&
      height <= 4096 &&
      width * height <= 8_388_608,
    'artwork',
    'dimensions',
    'tooLarge',
  );
}

const pngDepths = new Map([
  [0, [1, 2, 4, 8, 16]],
  [2, [8, 16]],
  [3, [1, 2, 4, 8]],
  [4, [8, 16]],
  [6, [8, 16]],
]);

function png(bytes: Uint8Array, compressed?: Uint8Array[]) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  check(
    bytes.length >= 45 &&
      view.getUint32(0) === 0x89504e47 &&
      view.getUint32(4) === 0x0d0a1a0a &&
      view.getUint32(8) === 13 &&
      view.getUint32(12) === 0x49484452,
    'artwork',
    'pngHeader',
  );
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const depth = bytes[24];
  const color = bytes[25];
  checkImageSize(width, height);
  check(
    crc32(bytes.subarray(12, 29)) === view.getUint32(29) &&
      pngDepths.get(color)?.includes(depth) &&
      bytes[26] === 0 &&
      bytes[27] === 0 &&
      bytes[28] <= 1,
    'artwork',
    'pngHeader',
  );
  let palette = false;
  let dataStarted = false;
  let dataEnded = false;
  let dataBytes = 0;
  let zlib = 0;
  let count = 0;
  for (let at = 33; at + 12 <= bytes.length;) {
    const length = view.getUint32(at);
    const type = view.getUint32(at + 4);
    const start = at + 8;
    at += length + 12;
    // Only static PNGs, with one header and no hidden trailing data.
    check(
      ++count <= 4096 &&
        at <= bytes.length &&
        crc32(bytes.subarray(start - 4, at - 4)) === view.getUint32(at - 4) &&
        type !== 0x6163544c &&
        type !== 0x6663544c &&
        type !== 0x66644154,
      'artwork',
      'pngChunk',
    );
    if (type === 0x49444154) {
      check(!dataEnded && (color !== 3 || palette), 'artwork', 'pngData');
      dataStarted = true;
      for (let i = 0; i < length && dataBytes + i < 2; i++)
        zlib = (zlib << 8) | bytes[start + i];
      dataBytes += length;
      if (length) compressed?.push(bytes.subarray(start, start + length));
      continue;
    }
    if (dataStarted) dataEnded = true;
    if (type === 0x49454e44) {
      check(!length && at === bytes.length, 'artwork', 'pngEnd');
      // The concatenated IDAT stream uses zlib-wrapped deflate, without a dictionary.
      check(
        dataBytes >= 8 && (zlib & 0x8f20) === 0x0800 && zlib % 31 === 0,
        'artwork',
        'pngData',
      );
      return { type: 'png' as const, width, height };
    }
    if (type === 0x504c5445) {
      check(
        !palette &&
          !dataStarted &&
          color !== 0 &&
          color !== 4 &&
          length > 0 &&
          length % 3 === 0 &&
          length <= 768 &&
          (color !== 3 || length <= 3 * 2 ** depth),
        'artwork',
        'pngPalette',
      );
      palette = true;
    } else {
      // Any other critical chunk, including a second IHDR, is unsupported.
      check(type & 0x20000000, 'artwork', 'pngChunk');
    }
  }
  throw new ProjectError('invalid', 'artwork', 'pngEnd');
}

/** Check deflate and PNG scanlines at archive boundaries, without allocating
 * a full bitmap or invoking an image renderer on an untrusted file. */
export async function validatePngPixels(bytes: Uint8Array) {
  const chunks: Uint8Array[] = [];
  const { width, height } = png(bytes, chunks);
  const bits = bytes[24] * [1, 0, 3, 1, 2, 0, 4][bytes[25]];
  const rows: number[] = [];
  // Adam7 interlacing uses seven subimages with independent row filters.
  const passes = bytes[28]
    ? [
        [0, 0, 8, 8],
        [4, 0, 8, 8],
        [0, 4, 4, 8],
        [2, 0, 4, 4],
        [0, 2, 2, 4],
        [1, 0, 2, 2],
        [0, 1, 1, 2],
      ]
    : [[0, 0, 1, 1]];
  for (const [x, y, dx, dy] of passes) {
    if (x >= width) continue;
    const size = 1 + Math.ceil((Math.ceil((width - x) / dx) * bits) / 8);
    for (let i = y; i < height; i += dy) rows.push(size);
  }
  if (typeof DecompressionStream === 'undefined')
    throw new ProjectError('unsupported', 'artwork', 'compressionApi');
  const reader = new Blob(chunks.map((chunk) => new Uint8Array(chunk)))
    .stream()
    .pipeThrough(new DecompressionStream('deflate'))
    .getReader();
  let row = 0,
    offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      for (let i = 0; i < value.length;) {
        check(
          row < rows.length && (offset || value[i] <= 4),
          'artwork',
          'pngScanline',
        );
        const n = Math.min(rows[row] - offset, value.length - i);
        i += n;
        offset += n;
        if (offset === rows[row]) {
          row++;
          offset = 0;
        }
      }
    }
    check(row === rows.length, 'artwork', 'pngScanline');
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (error instanceof ProjectError) throw error;
    throw new ProjectError('invalid', 'artwork', 'pngData');
  }
}

const geometry = new Map([
  ['path', ['d']],
  ['rect', ['x', 'y', 'width', 'height', 'rx', 'ry']],
  ['circle', ['cx', 'cy', 'r']],
  ['ellipse', ['cx', 'cy', 'rx', 'ry']],
  ['line', ['x1', 'y1', 'x2', 'y2']],
  ['polygon', ['points']],
  ['polyline', ['points']],
]);

const numberPattern = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/g;
export function vectorCoordinates(value: string) {
  return (value.match(numberPattern) ?? []).map(Number);
}
const scalarPattern = new RegExp('^' + numberPattern.source + '$');
const scalar = (value: string) =>
  scalarPattern.test(value.trim()) && bounded(Number(value));
const bounded = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e6;

const arities = new Map([
  ['m', 2],
  ['l', 2],
  ['h', 1],
  ['v', 1],
  ['c', 6],
  ['s', 4],
  ['q', 4],
  ['t', 2],
  ['a', 7],
  ['z', 0],
]);
const pathNumber = new RegExp(numberPattern.source, 'y');

/** SVG permits omitted commands, adjacent signed numbers and compact arc flags.
 * Reject incomplete groups instead of letting a browser paint a partial path. */
export function visitVectorPath(
  value: string,
  visit?: (command: string, args: readonly number[]) => void,
) {
  const args: number[] = [];
  if (!/^[Mm]/.test(value)) return false;
  let command = '';
  let arity = 0;
  let count = 0;
  let total = 0;
  const complete = () => arity === 0 || (count > 0 && count % arity === 0);
  for (let at = 0; at < value.length;) {
    if (/[\t\n\r ]/.test(value[at])) {
      at++;
      continue;
    }
    const next = value[at].toLowerCase();
    if (arities.has(next)) {
      if (!complete()) return false;
      command = value[at];
      arity = arities.get(next)!;
      if (!arity) visit?.(command, []);
      count = 0;
      at++;
      continue;
    }
    if (!arity || ++total > 8192) return false;
    if (value[at] === ',') {
      if (!count) return false;
      at++;
      while (at < value.length && /[\t\n\r ]/.test(value[at])) at++;
    }
    const arg = count++ % arity;
    const arc = command === 'a' || command === 'A';
    if (arc && (arg === 3 || arg === 4)) {
      if (value[at] !== '0' && value[at] !== '1') return false;
      if (visit) args.push(Number(value[at]));
      at++;
      continue;
    }
    pathNumber.lastIndex = at;
    const number = pathNumber.exec(value);
    if (!number || !bounded(Number(number[0]))) return false;
    if (arc && arg < 2 && Number(number[0]) < 0) return false;
    if (visit) {
      args.push(Number(number[0]));
      if (args.length === arity) {
        visit(command, args.splice(0));
        // Subsequent coordinate pairs after moveto are implicit lineto.
        if (command === 'M') command = 'L';
        if (command === 'm') command = 'l';
      }
    }
    at = pathNumber.lastIndex;
  }
  return total >= 3 && complete();
}

function validAttribute(tag: string, key: string, value: string): boolean {
  if (key === 'fill' || key === 'stroke')
    return /^(?:none|transparent|#[a-f\d]{3,4}|#[a-f\d]{6}|#[a-f\d]{8}|rgba?\([\d.,% /+-]{1,80}\))$/i.test(
      value,
    );
  if (key === 'fill-rule') return ['nonzero', 'evenodd'].includes(value);
  if (key === 'stroke-linecap')
    return ['butt', 'round', 'square'].includes(value);
  if (key === 'stroke-linejoin')
    return ['miter', 'round', 'bevel'].includes(value);
  if (key === 'transform') {
    // The importer flattens transforms into a single affine matrix.
    if (!/^matrix\([-+\d.eE ,]{1,180}\)$/.test(value)) return false;
    const entries = value.slice(7, -1).split(' ');
    return entries.length === 6 && entries.every(scalar);
  }
  if (key === 'opacity' || key === 'fill-opacity' || key === 'stroke-opacity')
    return scalar(value) && Number(value) >= 0 && Number(value) <= 1;
  if (key === 'stroke-width')
    return scalar(value) && Number(value) >= 0 && Number(value) <= 1024;
  if (!geometry.get(tag)?.includes(key)) return false;
  if (key === 'd') return visitVectorPath(value);
  if (key === 'points') {
    if (/^\s*,|,\s*$|,\s*,/.test(value)) return false;
    const numbers = vectorCoordinates(value);
    const commands = value.replace(numberPattern, '');
    return (
      numbers.length >= (tag === 'polygon' ? 6 : 4) &&
      numbers.length <= 8192 &&
      numbers.every(bounded) &&
      /^[,\s]*$/.test(commands) &&
      numbers.length % 2 === 0
    );
  }
  if (['r', 'rx', 'ry', 'width', 'height'].includes(key) && Number(value) < 0)
    return false;
  return scalar(value);
}

const requiredDimensions = new Map([
  ['rect', ['width', 'height']],
  ['ellipse', ['rx', 'ry']],
  ['circle', ['r']],
]);

/** Read the same closed, inert format for new imports and untrusted archives. */
export function readArtwork(mediaType: string, bytes: Uint8Array): Artwork {
  check(bytes.length <= MAX_IMAGE_BYTES, 'artwork', 'imageBytes', 'tooLarge');
  if (mediaType === 'image/png') return png(bytes);
  check(mediaType === VECTOR_MEDIA_TYPE, 'artwork', 'mediaType');
  const data = parseJson(bytes, 'artwork', {
    ...DEFAULT_LIMITS,
    jsonBytes: MAX_VECTOR_BYTES,
    depth: 6,
    values: 8192,
  });
  record(data, 'artwork');
  const { viewBox, parts } = data;
  check(
    Array.isArray(viewBox) &&
      viewBox.length === 4 &&
      viewBox.every(bounded) &&
      viewBox[2] >= 0.001 &&
      viewBox[3] >= 0.001 &&
      Array.isArray(parts) &&
      parts.length > 0 &&
      parts.length <= 256,
    'artwork',
    'vector',
  );
  const checked = parts.map((part): VectorPart => {
    record(part, 'artwork');
    const { tag, attributes } = part;
    check(typeof tag === 'string' && geometry.has(tag), 'artwork', 'primitive');
    record(attributes, 'artwork');
    for (const [key, value] of Object.entries(attributes))
      check(
        typeof value === 'string' && validAttribute(tag, key, value),
        'artwork',
        'attribute',
      );
    if (tag === 'path') check(!!attributes.d, 'artwork', 'path');
    if (tag === 'polygon' || tag === 'polyline')
      check(!!attributes.points, 'artwork', 'points');
    for (const key of requiredDimensions.get(tag) ?? [])
      check(Number(attributes[key]) > 0, 'artwork', 'dimension');
    return { tag, attributes: attributes as Record<string, string> };
  });
  return { type: 'vector', viewBox, parts: checked };
}
